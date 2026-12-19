import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Search, Plus, Trash2, ChevronDown, Loader2, AlertCircle, RefreshCw, X, Package } from 'lucide-react';
import { StockSplitRecord, SplitSkuOption } from '../types';
import { getStoredSkus } from '@/features/inventory/data/mockInventory';
import { computeLiveRealtimeSkus } from '@/features/inventory/utils/liveInventory';
import { fetchRealtimeInventory, getCachedRealtimeInventory, executeStockSplit, type ApiRealtimeSku } from '@/lib/api/apiService';
import { getIstDateString } from '@/lib/utilities/istTime';
import { useAuthStore } from '@/stores/auth.store';
import { getInvoiceTemplateConfig } from '@/features/orders/utils/invoiceTemplateConfig';
import { toast } from 'sonner';

interface Props {
  onBack: () => void;
  onSuccess: (record: StockSplitRecord) => void;
}

interface SplitItemRow {
  uid: string;
  childId: string;
  sellingPrice: string;
  inQty: string;
}

// Legacy AISB v5 NXSZ unit pattern to extract base family name (e.g. "Fried Gram Fine 30Kg Bag" -> "fried gram fine")
const NXSZ_REGEX = /\(?\b\d+(?:[.\/]\d+)?\s*(?:kgs?|kilo(?:gram)?s?|gms?|grams?|g|gr|ltrs?|litres?|liters?|l|ml|pcs?|pkts?|nos?)\b\)?|\(?\b(?:half|quarter)\s*kg\b\)?/gi;
const CONTAINER_REGEX = /\b(?:boxes|box|bags?|packets?|pkts?|pouches|pouch|tins?|bottles?|cans?|drums?|cartons?|cases?|tubs?|jars?)\b/gi;
const PRICE_REGEX = /\b\d+(?:\.\d+)?\s*(?:rs|inr|rupees?)\b/gi;

export function getProductBaseFamily(name: string): string {
  if (!name) return '';
  return String(name)
    .toLowerCase()
    .replace(NXSZ_REGEX, ' ')
    .replace(CONTAINER_REGEX, ' ')
    .replace(PRICE_REGEX, ' ')
    .replace(/\b(?:x|\*)\s*\d+\b/g, ' ')
    .replace(/\bbellet\b/g, 'bullet')
    .replace(/[^a-z0-9\u0C80-\u0CFF\u0900-\u097F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Checks whether a candidate SKU shares the primary brand / leading first words with the parent.
 * e.g. "BUMTUM BABY DIAPER 12RS..." matches "BUMTUM BABY DIAPER 10 RS...", "14 RS...", etc.
 * e.g. "Bullet Rice 26Kg Bag" matches "Bullet Rice 10Kg Bag", "Bullet Rice 5Kg Bag"
 * Never matches completely different brands or cross-category items!
 */
export function isBrandPrefixMatch(parentName: string, candidateName: string): boolean {
  if (!parentName || !candidateName) return false;

  const cleanTokens = (str: string): string[] => {
    return str
      .replace(/[\(\)\[\]\{\}\-\/,:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
      .split(' ')
      .filter((w) => {
        if (!w) return false;
        if (/^\d+(?:[.\/]\d+)?$/.test(w)) return false;
        if (/^\d+(?:rs|inr|kg|kgs|gm|gms|g|l|ltr|ltrs|ml|pcs|pc|pkt|pkts|nos)$/i.test(w)) return false;
        if (/^(?:rs|inr|kg|kgs|gm|gms|g|l|ltr|ltrs|ml|pcs|pc|pkt|pkts|nos)$/i.test(w)) return false;
        return true;
      });
  };

  const pTokens = cleanTokens(parentName);
  const cTokens = cleanTokens(candidateName);

  if (pTokens.length === 0 || cTokens.length === 0) return false;
  // First word / brand must match
  if (pTokens[0] !== cTokens[0]) return false;

  let matchCount = 0;
  const maxCheck = Math.min(pTokens.length, cTokens.length, 3);
  for (let i = 0; i < maxCheck; i++) {
    if (pTokens[i] === cTokens[i]) {
      matchCount++;
    } else {
      break;
    }
  }

  // If parent has 2+ descriptive tokens, match first 2 or single distinctive brand name (>=5 chars)
  const firstP = pTokens[0] || '';
  const firstC = cTokens[0] || '';
  if (pTokens.length >= 2) {
    return matchCount >= 2 || (matchCount >= 1 && firstP === firstC && firstP.length >= 5);
  }
  return matchCount >= 1;
}

let _memSplitLinks: Record<string, string[]> = {};

export function getStoredSplitLinks(): Record<string, string[]> {
  return _memSplitLinks;
}

export function saveStoredSplitLinks(links: Record<string, string[]>) {
  _memSplitLinks = links || {};
}

export function getMatchingChildVariations(
  parent: SplitSkuOption,
  allSkus: SplitSkuOption[]
): SplitSkuOption[] {
  const parentBaseFamily = getProductBaseFamily(parent.name);
  return allSkus.filter((s) => {
    if (String(s.id) === String(parent.id)) return false;
    if (parentBaseFamily && getProductBaseFamily(s.name) === parentBaseFamily) {
      return true;
    }
    return isBrandPrefixMatch(parent.name, s.name);
  });
}

/**
 * Filter converted items strictly to:
 * 1. Explicitly linked items via "+ Add split item" (Admin manual link)
 * 2. Sister pack variations sharing the exact same product family or leading brand words (e.g. Bumtum Baby Diaper variations)
 * NEVER dumps unrelated random products!
 */
export function getRelatedChildOptions(
  parent: SplitSkuOption,
  allSkus: SplitSkuOption[],
  linkedChildIds: string[] = []
): { selectableChildOptions: SplitSkuOption[]; suggestedChildIds: Set<string> } {
  const parentIdStr = String(parent.id);
  const parentBaseFamily = getProductBaseFamily(parent.name);

  const candidates = allSkus.filter((s) => String(s.id) !== parentIdStr);

  // 1. Explicitly linked items via "+ Add split item" (AISB v4.55 D.spLink[skuId])
  const linkedSet = new Set((linkedChildIds || []).map(String));
  const linkedItems = candidates.filter((s) => linkedSet.has(String(s.id)));

  // 2. Sister pack variations sharing the exact same product family OR leading brand words
  // (e.g. "BUMTUM BABY DIAPER 12RS..." -> auto-matches "BUMTUM BABY DIAPER 10 RS", "14 RS", etc.)
  // (e.g. "Bullet Rice 26Kg Bag" -> auto-matches "Bullet Rice 10Kg Bag", "Bullet Rice 5Kg Bag")
  const brandAndFamilyVariations = candidates.filter((s) => {
    if (parentBaseFamily && getProductBaseFamily(s.name) === parentBaseFamily) {
      return true;
    }
    return isBrandPrefixMatch(parent.name, s.name);
  });
  const familyIds = new Set(brandAndFamilyVariations.map((s) => String(s.id)));

  const allMatching = [...linkedItems, ...brandAndFamilyVariations];

  // Deduplicate items while preserving priority order
  const seenIds = new Set<string>();
  const selectable: SplitSkuOption[] = [];
  for (const item of allMatching) {
    const idStr = String(item.id);
    if (!seenIds.has(idStr)) {
      seenIds.add(idStr);
      selectable.push(item);
    }
  }

  return {
    selectableChildOptions: selectable,
    suggestedChildIds: new Set([...familyIds, ...linkedSet]),
  };
}

interface SearchableItemDropdownProps {
  options: SplitSkuOption[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  suggestedIds?: Set<string>;
  onOpenAddSplitItem?: () => void;
}

const SearchableItemDropdown: React.FC<SearchableItemDropdownProps> = ({
  options,
  value,
  onChange,
  placeholder,
  suggestedIds,
  onOpenAddSplitItem,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const selected = options.find((s) => String(s.id) === String(value));
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 100);
    return options
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.skuNo.toLowerCase().includes(q) ||
          (s.category || '').toLowerCase().includes(q)
      )
      .slice(0, 100);
  }, [options, query]);

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <span className={`truncate ${selected ? 'text-slate-900 font-semibold' : 'text-slate-500'}`}>
          {selected ? `${selected.name} (${selected.skuNo})` : placeholder}
        </span>
        <ChevronDown className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute left-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-2xl z-50 overflow-hidden w-[140%] min-w-[340px] max-w-[520px]">
          <div className="p-2 border-b border-slate-100 bg-slate-50/70 space-y-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                placeholder="Search SKU by name, code or category..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 placeholder-slate-400"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] px-1 text-slate-500 font-medium">
              <span>Matching Items ({options.length})</span>
              {onOpenAddSplitItem && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenAddSplitItem();
                  }}
                  className="text-blue-600 hover:text-blue-800 font-bold hover:underline cursor-pointer"
                >
                  + Add split item
                </button>
              )}
            </div>
          </div>
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <div className="p-4 text-center space-y-2">
                <div className="text-xs text-slate-400">No matching items found</div>
                {onOpenAddSplitItem && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenAddSplitItem();
                    }}
                    className="px-3 py-1 bg-[#0d1b4c] text-white text-xs font-semibold rounded hover:bg-[#1a2d6d] transition cursor-pointer"
                  >
                    ＋ Link New Split Item
                  </button>
                )}
              </div>
            ) : (
              filtered.map((s) => {
                const isSelected = String(s.id) === String(value);
                const isSuggested = suggestedIds?.has(String(s.id));
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      onChange(String(s.id));
                      setOpen(false);
                      setQuery('');
                    }}
                    className={`w-full text-left px-3 py-2.5 text-xs font-medium transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                      isSelected ? 'bg-blue-600 text-white font-semibold' : 'text-slate-800 hover:bg-blue-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold leading-snug break-words">{s.name}</span>
                        {isSuggested && (
                          <span
                            className={`text-[9px] px-1.5 py-0.2 rounded font-bold shrink-0 ${
                              isSelected ? 'bg-blue-800 text-white' : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            Suggested Variation
                          </span>
                        )}
                      </div>
                      <div className={`text-[11px] leading-tight ${isSelected ? 'text-blue-100' : 'text-slate-500'}`}>
                        {s.skuNo} · {s.category} · Stock: <b>{s.stock}</b>
                      </div>
                    </div>
                    <div className={`text-right text-xs font-mono font-semibold shrink-0 pt-0.5 ${isSelected ? 'text-white' : 'text-slate-700'}`}>
                      ₹{s.price}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

interface AddSplitItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  parentSku: SplitSkuOption;
  allSkus: SplitSkuOption[];
  linkedIds: string[];
  onLink: (skuId: string) => void;
  onUnlink: (skuId: string) => void;
}

const AddSplitItemModal: React.FC<AddSplitItemModalProps> = ({
  isOpen,
  onClose,
  parentSku,
  allSkus,
  linkedIds,
  onLink,
  onUnlink,
}) => {
  const [query, setQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setTimeout(() => searchInputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  const parentBaseFamily = useMemo(
    () => getProductBaseFamily(parentSku.name),
    [parentSku]
  );

  const linkedSkus = useMemo(() => {
    const set = new Set((linkedIds || []).map(String));
    return allSkus.filter((s) => set.has(String(s.id)));
  }, [allSkus, linkedIds]);

  const candidates = useMemo(() => {
    const parentIdStr = String(parentSku.id);
    const linkedSet = new Set((linkedIds || []).map(String));
    const q = query.trim().toLowerCase();
    const parentCategory = (parentSku.category || '').toLowerCase().trim();

    const filtered = allSkus.filter((s) => {
      if (String(s.id) === parentIdStr) return false;
      if (linkedSet.has(String(s.id))) return false;
      if (!q) {
        // When opening without typing a search query:
        // Show only matching brand/variations of this product (e.g. 10Kg, 5Kg, 50Kg of Gajaraj Kesar Sooji).
        // Other unrelated items in the same category (like Atta) are hidden unless explicitly searched.
        const sBase = getProductBaseFamily(s.name);
        const isFamilyMatch = sBase === parentBaseFamily;
        const isBrandMatch = isBrandPrefixMatch(parentSku.name, s.name);
        return isFamilyMatch || isBrandMatch;
      }
      return (
        s.name.toLowerCase().includes(q) ||
        s.skuNo.toLowerCase().includes(q) ||
        (s.category || '').toLowerCase().includes(q)
      );
    });

    // Relevance scoring: exact base family variations first, then same category, then name
    return filtered
      .sort((a, b) => {
        const aBase = getProductBaseFamily(a.name);
        const bBase = getProductBaseFamily(b.name);

        const aExact = aBase === parentBaseFamily ? 1 : 0;
        const bExact = bBase === parentBaseFamily ? 1 : 0;
        if (aExact !== bExact) return bExact - aExact;

        const aCat = parentCategory && (a.category || '').toLowerCase().trim() === parentCategory ? 1 : 0;
        const bCat = parentCategory && (b.category || '').toLowerCase().trim() === parentCategory ? 1 : 0;
        if (aCat !== bCat) return bCat - aCat;

        return a.name.localeCompare(b.name);
      })
      .slice(0, 60);
  }, [allSkus, parentSku, linkedIds, query, parentBaseFamily]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full flex flex-col max-h-[85vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header matching AISB v4.55 */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <Package className="w-5 h-5 text-blue-600 shrink-0" />
            <p className="text-sm text-slate-700 font-medium">
              Items that <b className="text-slate-900">{parentSku.name}</b> can be split into.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 overflow-y-auto space-y-4 max-h-[60vh]">
          {/* Linked now card */}
          {linkedSkus.length > 0 && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
              <div className="text-xs font-bold text-slate-800 flex items-center justify-between">
                <span>Linked now ({linkedSkus.length})</span>
                <span className="text-[11px] font-normal text-slate-500">Available in Converted Item dropdown</span>
              </div>
              <div className="divide-y divide-slate-200/70">
                {linkedSkus.map((sku) => (
                  <div key={sku.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-900 truncate">{sku.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {sku.skuNo} · {sku.category} · Stock: <b>{sku.stock}</b>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUnlink(String(sku.id))}
                      className="px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 border border-rose-200 rounded-lg cursor-pointer transition shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Search Bar */}
          <div className="space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Search item name…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                autoFocus
              />
            </div>

            {/* Candidate list to link */}
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-64 overflow-y-auto">
              {candidates.length === 0 ? (
                <div className="py-8 px-4 text-center space-y-1">
                  <div className="text-xs font-semibold text-slate-700">No matching pack sizes found in catalog</div>
                  <div className="text-[11px] text-slate-400">Type in the search bar above to find and link any SKU from the catalog.</div>
                </div>
              ) : (
                candidates.map((sku) => {
                  const skuBase = getProductBaseFamily(sku.name);
                  const isMatchingFamily = skuBase === parentBaseFamily;
                  return (
                    <div
                      key={sku.id}
                      className={`p-2.5 hover:bg-blue-50/50 flex items-center justify-between gap-2 text-xs transition ${
                        isMatchingFamily ? 'bg-emerald-50/40 border-l-2 border-emerald-500' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-slate-900">{sku.name}</span>
                          {isMatchingFamily && (
                            <span className="text-[10px] px-1.5 py-0.5 bg-emerald-100 text-emerald-800 font-bold rounded">
                              Matching Size
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {sku.skuNo} · {sku.category || 'Commodity'} · stock: <b>{sku.stock || 0}</b>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onLink(String(sku.id))}
                        className="inline-flex items-center gap-1 px-3 py-1 bg-[#0d1b4c] hover:bg-[#1a2d6d] text-white text-xs font-semibold rounded-lg shadow-2xs cursor-pointer transition shrink-0"
                      >
                        ＋ Link
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-1.5 text-xs font-bold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-full shadow-sm cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

function createSplitRow(idx: number): SplitItemRow {
  return {
    uid: `split-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    childId: '',
    sellingPrice: '',
    inQty: '',
  };
}

export const parsePackSize = (name: string): { baseQty: number; unit: string } => {
  const s = (name || '').toLowerCase();
  const kgMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:kg|kgs|kilo|kilogram)\b/);
  if (kgMatch?.[1]) return { baseQty: parseFloat(kgMatch[1]), unit: 'kg' };
  const gmMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:g|gm|gms|gram|grams)\b/);
  if (gmMatch?.[1]) return { baseQty: parseFloat(gmMatch[1]) / 1000, unit: 'kg' };
  const ltrMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:l|ltr|ltrs|liter|litre|liters|litres)\b/);
  if (ltrMatch?.[1]) return { baseQty: parseFloat(ltrMatch[1]), unit: 'L' };
  const mlMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:ml|milliliter)\b/);
  if (mlMatch?.[1]) return { baseQty: parseFloat(mlMatch[1]) / 1000, unit: 'L' };
  const pcsMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:pcs|pc|pkt|pkts|pack|packs|nos|unit|units|tin|tins|bottle|bottles)\b/);
  if (pcsMatch?.[1]) return { baseQty: parseFloat(pcsMatch[1]), unit: 'pcs' };
  return { baseQty: 1, unit: 'unit' };
};

export const WholesaleAddStockSplitView: React.FC<Props> = ({ onBack, onSuccess }) => {
  const [searchParams] = useSearchParams();
  const urlSkuId = searchParams.get('skuId') || searchParams.get('id') || searchParams.get('parent');

  const user = useAuthStore((s) => s.user);
  const dcName = user?.organizationName || getInvoiceTemplateConfig().companyName || 'SIDDESHWAR ENTERPRISES';
  const operatorName = user?.fullName || 'Authorized Staff';
  const todayIso = getIstDateString();

  const [leftSearch, setLeftSearch] = useState('');
  const [selectedParentId, setSelectedParentId] = useState<string>('');
  const [outQtyInput, setOutQtyInput] = useState<string>('');
  const [splitRows, setSplitRows] = useState<SplitItemRow[]>(() => [createSplitRow(0)]);
  const [splitLinks, setSplitLinks] = useState<Record<string, string[]>>(() => getStoredSplitLinks());
  const [linkModalOpen, setLinkModalOpen] = useState(false);

  const [shrinkageItemId, setShrinkageItemId] = useState<string>('');
  const [shrinkagePrice, setShrinkagePrice] = useState<string>('');
  const [shrinkageQtyInput, setShrinkageQtyInput] = useState<string>('');

  const [liveApiSkus, setLiveApiSkus] = useState<ApiRealtimeSku[] | null>(() => getCachedRealtimeInventory());
  const [inventoryLoading, setInventoryLoading] = useState<boolean>(() => !getCachedRealtimeInventory());
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const idemKeyRef = useRef<string>('');

  const loadInventory = useCallback(async () => {
    setInventoryLoading(true);
    setInventoryError(null);
    try {
      const rows = await fetchRealtimeInventory();
      if (rows.length > 0) {
        setLiveApiSkus(rows);
      }
    } catch (err: any) {
      if (!err?.response && (err?.code === "ERR_CANCELED" || err?.code === "ECONNABORTED" || /aborted|canceled/i.test(String(err?.message || "")))) return;
      if (!getCachedRealtimeInventory()) {
        setInventoryError(err?.message || 'Failed to load inventory. Please try again.');
      }
    } finally {
      setInventoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  const skuOptions: SplitSkuOption[] = useMemo(() => {
    const fallbackList = computeLiveRealtimeSkus(getStoredSkus(), todayIso).map((s) => ({
      id: s.id,
      skuNo: s.code || String(s.id),
      name: s.name,
      category: s.category || 'General',
      stock: s.available ?? s.closing,
      cost: s.cost,
      price: s.price,
      uom: 'Unit',
    }));

    if (!liveApiSkus || liveApiSkus.length === 0) {
      return fallbackList;
    }

    const liveList: SplitSkuOption[] = liveApiSkus.map((s) => ({
      id: s.variantId || s.id,
      skuNo: s.code || String(s.id),
      name: s.name,
      category: s.category || 'General',
      stock: s.available ?? s.closing,
      cost: s.cost,
      price: s.price,
      uom: 'Unit',
    }));

    // Merge in any catalog SKUs from fallbackList (such as Daawat Rice 10Kg/5Kg/1Kg, Bullet Rice 10Kg/5Kg/1Kg)
    // that do not yet exist in liveApiSkus so that standard pack variations are always available for split conversion
    const liveNames = new Set(liveList.map((s) => s.name.trim().toLowerCase()));
    const missingVariations = fallbackList.filter(
      (s) => !liveNames.has(s.name.trim().toLowerCase())
    );

    return [...liveList, ...missingVariations];
  }, [liveApiSkus, todayIso]);

  const leftFilteredSkus = useMemo(() => {
    const q = leftSearch.trim().toLowerCase();
    return skuOptions.filter((s) => {
      if ((Number(s.stock) || 0) <= 0) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.skuNo.toLowerCase().includes(q)
      );
    });
  }, [skuOptions, leftSearch]);

  const parentSku = useMemo(
    () => skuOptions.find((s) => String(s.id) === String(selectedParentId)),
    [skuOptions, selectedParentId]
  );

  const linkedForParent = useMemo(
    () => (parentSku ? splitLinks[String(parentSku.id)] || [] : []),
    [splitLinks, parentSku]
  );

  const { selectableChildOptions, suggestedChildIds } = useMemo(() => {
    if (!parentSku) return { selectableChildOptions: [], suggestedChildIds: new Set<string>() };
    return getRelatedChildOptions(parentSku, skuOptions, linkedForParent);
  }, [parentSku, skuOptions, linkedForParent]);

  const outQtyNum = Math.max(0, Number(outQtyInput) || 0);
  const totalInQty = splitRows.reduce((sum, r) => sum + Math.max(0, Number(r.inQty) || 0), 0);
  const shrinkageQtyNum = Math.max(0, Number(shrinkageQtyInput) || 0);

  const parentPack = useMemo(
    () => (parentSku ? parsePackSize(parentSku.name) : { baseQty: 1, unit: 'unit' }),
    [parentSku]
  );
  const totalOutBase = Math.round(outQtyNum * parentPack.baseQty * 1000) / 1000;

  const { totalInBase, allUnitsComparable } = useMemo(() => {
    let sumBase = 0;
    let comparable = parentPack.unit !== 'unit';
    for (const r of splitRows) {
      const qty = Math.max(0, Number(r.inQty) || 0);
      if (!r.childId || qty <= 0) continue;
      const child = skuOptions.find((s) => String(s.id) === String(r.childId));
      if (!child) continue;
      const cPack = parsePackSize(child.name);
      if (cPack.unit !== parentPack.unit) {
        comparable = false;
      } else {
        sumBase += qty * cPack.baseQty;
      }
    }
    return {
      totalInBase: Math.round(sumBase * 1000) / 1000,
      allUnitsComparable: comparable,
    };
  }, [splitRows, skuOptions, parentPack]);

  const shrinkageBase = useMemo(() => {
    if (shrinkageQtyNum <= 0) return 0;
    if (shrinkageItemId) {
      const sItem = skuOptions.find((s) => String(s.id) === String(shrinkageItemId));
      if (sItem) {
        const sPack = parsePackSize(sItem.name);
        if (sPack.unit === parentPack.unit) return Math.round(shrinkageQtyNum * sPack.baseQty * 1000) / 1000;
      }
    }
    return shrinkageQtyNum;
  }, [shrinkageQtyNum, shrinkageItemId, skuOptions, parentPack.unit]);

  const diffBase = Math.round((totalOutBase - totalInBase - shrinkageBase) * 1000) / 1000;
  const isBalanced = outQtyNum > 0 && totalInQty > 0 && (!allUnitsComparable || Math.abs(diffBase) < 0.001);

  const handleSelectParent = (sku: SplitSkuOption) => {
    if ((Number(sku.stock) || 0) <= 0) {
      toast.error('Cannot split an item with 0 available stock.');
      return;
    }
    setSelectedParentId(String(sku.id));
    setOutQtyInput('1');
    setShrinkageItemId('');
    setShrinkagePrice('');
    setShrinkageQtyInput('');

    // Pre-calculate strictly matching sister variations
    const pPack = parsePackSize(sku.name);
    const variations = getMatchingChildVariations(sku, skuOptions);

    const initialRow = createSplitRow(0);
    // Auto-select child if variations exist
    const firstChild = variations[0];
    if (firstChild) {
      initialRow.childId = String(firstChild.id);
      initialRow.sellingPrice = firstChild.price > 0 ? String(firstChild.price) : '';
      const cPack = parsePackSize(firstChild.name);
      if (cPack.unit === pPack.unit && cPack.baseQty > 0) {
        const calc = Math.round((pPack.baseQty / cPack.baseQty) * 1000) / 1000;
        if (calc > 0) initialRow.inQty = String(calc);
      }
    }
    setSplitRows([initialRow]);
  };

  useEffect(() => {
    if (urlSkuId && skuOptions.length > 0 && !selectedParentId) {
      const target = skuOptions.find(
        (s) => String(s.id) === String(urlSkuId) || s.skuNo === String(urlSkuId)
      );
      if (target) {
        handleSelectParent(target);
      }
    }
  }, [urlSkuId, skuOptions, selectedParentId]);

  const handleRowChange = (uid: string, patch: Partial<SplitItemRow>) => {
    setSplitRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
  };

  const handleLinkItem = (childId: string) => {
    if (!parentSku) return;
    const parentIdStr = String(parentSku.id);
    const current = splitLinks[parentIdStr] || [];
    if (!current.includes(childId)) {
      const updated = { ...splitLinks, [parentIdStr]: [...current, childId] };
      setSplitLinks(updated);
      saveStoredSplitLinks(updated);
      const child = skuOptions.find((s) => String(s.id) === childId);
      toast.success(`Split item linked: ${parentSku.name} → ${child?.name || childId}`);

      // Auto-populate into the first split row if it is currently unselected
      const firstRow = splitRows[0];
      if (firstRow && !firstRow.childId && child) {
        handleRowChange(firstRow.uid, {
          childId: String(child.id),
          sellingPrice: child.price > 0 ? String(child.price) : firstRow.sellingPrice,
        });
      }
    }
  };

  const handleUnlinkItem = (childId: string) => {
    if (!parentSku) return;
    const parentIdStr = String(parentSku.id);
    const current = splitLinks[parentIdStr] || [];
    const updated = { ...splitLinks, [parentIdStr]: current.filter((id) => id !== childId) };
    setSplitLinks(updated);
    saveStoredSplitLinks(updated);
    toast.info('Split item link removed');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || isSubmitting) return;
    if (!parentSku) {
      toast.error('Please select an item to split from the left list');
      return;
    }
    if ((Number(parentSku.stock) || 0) <= 0) {
      toast.error('Selected source item has 0 available stock.');
      return;
    }
    if (outQtyNum <= 0) {
      toast.error('Please enter Out Qty greater than 0');
      return;
    }
    if (outQtyNum > parentSku.stock) {
      toast.error(`Insufficient stock. Available: ${parentSku.stock}, Requested Out Qty: ${outQtyNum}.`);
      return;
    }

    const validRows = splitRows.filter((r) => r.childId && (Number(r.inQty) || 0) > 0);
    if (validRows.length === 0) {
      toast.error('Please select a Converted Item and enter In Qty');
      return;
    }

    const mappedItems: Array<{
      childSku: SplitSkuOption;
      inQty: number;
      sellingPrice: number;
    }> = [];
    for (const row of validRows) {
      const childSku = skuOptions.find((s) => String(s.id) === String(row.childId));
      if (!childSku) continue;
      if (String(childSku.id) === String(parentSku.id)) {
        toast.error('Converted item must be different from the main item');
        return;
      }
      mappedItems.push({
        childSku,
        inQty: Number(row.inQty) || 0,
        sellingPrice: Number(row.sellingPrice) || 0,
      });
    }

    if (mappedItems.length === 0) return;

    if (allUnitsComparable && Math.abs(diffBase) >= 0.001) {
      const statusText =
        diffBase > 0
          ? `${diffBase} ${parentPack.unit} short`
          : `${Math.abs(diffBase)} ${parentPack.unit} excess`;
      toast.error(
        `Stock mismatch: ${totalOutBase} ${parentPack.unit} Out vs ${totalInBase} ${parentPack.unit} In (${statusText}). Update In Qty or Shrinkage.`
      );
      return;
    }

    let voucherId = `SP${Date.now().toString(36).toUpperCase()}`;
    if (!idemKeyRef.current) {
      idemKeyRef.current = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    }
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const res = await executeStockSplit({
        parent_variant_id: typeof parentSku.id === 'string' ? parentSku.id : undefined,
        parent_sku_name: parentSku.name,
        out_qty: outQtyNum,
        items: mappedItems.map((m) => ({
          child_variant_id: typeof m.childSku.id === 'string' ? m.childSku.id : undefined,
          child_sku_name: m.childSku.name,
          in_qty: m.inQty,
          selling_price: m.sellingPrice > 0 ? m.sellingPrice : undefined,
        })),
        shrinkage_qty: shrinkageQtyNum,
        notes: `Standard stock split ${parentSku.name} → ${mappedItems.map((m) => `${m.inQty}x ${m.childSku.name}`).join(', ')}`,
        idempotency_key: idemKeyRef.current,
      });
      if (res?.voucher_id) voucherId = res.voucher_id;
    } catch (err: any) {
      submittingRef.current = false;
      setIsSubmitting(false);
      toast.error(err?.response?.data?.detail || 'Failed to save stock split to Railway database');
      return;
    }
    idemKeyRef.current = '';
    submittingRef.current = false;
    setIsSubmitting(false);

    const totalCost = outQtyNum * parentSku.cost;
    const totalConverted = mappedItems.reduce((s, m) => s + m.inQty, 0);
    const allocatedUnitCost = totalConverted > 0 ? totalCost / totalConverted : 0;
    const firstChild = mappedItems[0]?.childSku;
    if (!firstChild) return;

    const newRecord: StockSplitRecord = {
      id: voucherId,
      date: todayIso,
      dcName,
      parentSkuId: parentSku.id,
      parentSkuNo: parentSku.skuNo,
      parentItemName: parentSku.name,
      parentCategory: parentSku.category,
      parentGrnPrice: parentSku.cost,
      splitQty: outQtyNum,
      childSkuId: firstChild.id,
      childSkuNo: firstChild.skuNo,
      childItemName:
        mappedItems.length > 1
          ? mappedItems.map((m) => `${m.inQty}x ${m.childSku.name}`).join(', ')
          : firstChild.name,
      childCategory: firstChild.category,
      convertedQty: totalConverted,
      splitGrnPrice: Math.round(allocatedUnitCost * 100) / 100,
      shrinkageQty: shrinkageQtyNum,
      operatorName,
      notes: `Standard stock split ${parentSku.name} → ${mappedItems.map((m) => `${m.inQty}x ${m.childSku.name}`).join(', ')}`,
      createdAt: new Date().toISOString(),
    };
    window.dispatchEvent(new Event('inventory_updated'));
    onSuccess(newRecord);
    toast.success('Stock split saved to Railway DB & Inventory updated!');
    onBack();
  };

  return (
    <div className="space-y-4 max-w-6xl mx-auto pb-16">
      {/* Top Back Button & Breadcrumb matching reference */}
      <div className="space-y-1.5">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0d1b4c] hover:bg-[#1a2d6d] text-white text-xs font-bold shadow-sm cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back
        </button>
        <div className="text-xs text-slate-500">
          <button type="button" onClick={onBack} className="text-blue-600 hover:underline cursor-pointer">
            Stock-Split
          </button>{' '}
          / <span className="text-slate-700 font-medium">Add Stock Split</span>
        </div>
        <h1 className="text-xl font-bold text-[#0f2d59]">Add Stock Split</h1>
      </div>

      {/* Two-Panel Layout matching reference */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Panel: Search items + Show all items + Scrollable SKU list */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search items"
              value={leftSearch}
              onChange={(e) => setLeftSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="text-[11px] font-semibold text-slate-500">
            Showing in-stock items only ({leftFilteredSkus.length})
          </div>

          <div className="max-h-[460px] overflow-y-auto space-y-2 pr-1">
            {inventoryLoading && !liveApiSkus ? (
              <div className="py-12 flex flex-col items-center justify-center text-slate-400 gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                <span className="text-xs font-medium">Loading live inventory...</span>
              </div>
            ) : inventoryError && !liveApiSkus ? (
              <div className="py-8 px-4 text-center space-y-2.5">
                <div className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-rose-50 text-rose-500">
                  <AlertCircle className="w-4 h-4" />
                </div>
                <div className="text-xs font-medium text-rose-700">{inventoryError}</div>
                <button
                  type="button"
                  onClick={() => void loadInventory()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Retry
                </button>
              </div>
            ) : leftFilteredSkus.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">No in-stock items found</div>
            ) : (
              leftFilteredSkus.map((s) => {
                const isSelected = String(s.id) === String(selectedParentId);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => handleSelectParent(s)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/80 border-blue-400 shadow-2xs'
                        : 'bg-white border-slate-200 hover:border-blue-300 hover:bg-slate-50/60'
                    }`}
                  >
                    <div className="text-xs font-semibold text-blue-700">{s.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {s.category} STOCK : {s.stock}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Panel: Prompt or Split Form */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 shadow-sm p-5">
          {!parentSku ? (
            <p className="text-xs text-slate-600 py-2">Search and select the item to split.</p>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Item Header */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-900">Item : {parentSku.name}</span>
                    <span className="text-[11px] font-semibold bg-amber-100 text-amber-800 px-2 py-0.5 rounded">
                      Box → split in Pkt / Pcs
                    </span>
                  </div>
                </div>
                <div className="text-xs text-slate-600">
                  Stock: <b>{parentSku.stock}</b> · GRN price <b>{parentSku.cost}</b>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setLinkModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-full cursor-pointer shadow-xs transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" /> + Add split item
                  </button>
                </div>
              </div>

              {/* Out Qty */}
              <div className="max-w-xs">
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  Out Qty <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  placeholder="Enter qty"
                  value={outQtyInput}
                  onChange={(e) => {
                    const nextOutStr = e.target.value;
                    setOutQtyInput(nextOutStr);
                    const nextOut = Math.max(0, Number(nextOutStr) || 0);
                    const firstRow = splitRows[0];
                    if (nextOut > 0 && splitRows.length === 1 && firstRow?.childId) {
                      const picked = skuOptions.find((s) => String(s.id) === String(firstRow.childId));
                      if (picked) {
                        const cPack = parsePackSize(picked.name);
                        if (cPack.unit === parentPack.unit && cPack.baseQty > 0) {
                          const calcIn = Math.round(((nextOut * parentPack.baseQty) / cPack.baseQty) * 1000) / 1000;
                          if (calcIn > 0) {
                            handleRowChange(firstRow.uid, { inQty: String(calcIn) });
                          }
                        }
                      }
                    }
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>

              {/* Split Item Cards */}
              <div className="space-y-3">
                {splitRows.map((row) => {
                  const autoGrn =
                    outQtyNum > 0 && totalInQty > 0
                      ? ((outQtyNum * parentSku.cost) / totalInQty).toFixed(2)
                      : 'auto';

                  return (
                    <div
                      key={row.uid}
                      className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/40 relative"
                    >
                      {splitRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setSplitRows((prev) => prev.filter((r) => r.uid !== row.uid))}
                          className="absolute right-3 top-3 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Remove split item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-slate-800 mb-1">
                            Converted Item <span className="text-rose-500">*</span>
                          </label>
                          <SearchableItemDropdown
                            options={selectableChildOptions}
                            suggestedIds={suggestedChildIds}
                            value={row.childId}
                            onOpenAddSplitItem={() => setLinkModalOpen(true)}
                            onChange={(id) => {
                              const picked = skuOptions.find((s) => String(s.id) === id);
                              let autoInQty = row.inQty;
                              if (picked && outQtyNum > 0) {
                                const cPack = parsePackSize(picked.name);
                                if (cPack.unit === parentPack.unit && cPack.baseQty > 0) {
                                  const otherBase = splitRows.reduce((sum, r) => {
                                    if (r.uid === row.uid || !r.childId) return sum;
                                    const otherSku = skuOptions.find((s) => String(s.id) === String(r.childId));
                                    if (!otherSku) return sum;
                                    const oPack = parsePackSize(otherSku.name);
                                    return oPack.unit === parentPack.unit ? sum + (Number(r.inQty) || 0) * oPack.baseQty : sum;
                                  }, 0);
                                  const remBase = Math.max(0, outQtyNum * parentPack.baseQty - otherBase - shrinkageBase);
                                  const calc = Math.round((remBase / cPack.baseQty) * 1000) / 1000;
                                  if (calc > 0) autoInQty = String(calc);
                                }
                              }
                              handleRowChange(row.uid, {
                                childId: id,
                                sellingPrice: picked && picked.price > 0 ? String(picked.price) : row.sellingPrice,
                                inQty: autoInQty,
                              });
                            }}
                            placeholder="Select converted item from SKU list..."
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-800 mb-1">
                            GRN price (from main SKU)
                          </label>
                          <input
                            type="text"
                            readOnly
                            value={autoGrn}
                            className="w-full px-3 py-2 text-xs bg-slate-100 border border-slate-200 rounded-lg text-slate-600 font-mono"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-slate-800 mb-1">
                            Selling Price <span className="text-rose-500">*</span>{' '}
                            <span className="font-normal text-[11px] text-slate-500">
                              (main selling converted ÷ ₹1)
                            </span>
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="Enter selling price"
                            value={row.sellingPrice}
                            onChange={(e) => handleRowChange(row.uid, { sellingPrice: e.target.value })}
                            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                            required
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-800 mb-1">
                            In Qty <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="number"
                            min="1"
                            placeholder="Enter qty"
                            value={row.inQty}
                            onChange={(e) => handleRowChange(row.uid, { inQty: e.target.value })}
                            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                            required
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Plus Circle Button */}
              <div>
                <button
                  type="button"
                  onClick={() => setSplitRows((prev) => [...prev, createSplitRow(prev.length)])}
                  className="w-7 h-7 rounded-full bg-[#0d1b4c] hover:bg-[#1a2d6d] text-white inline-flex items-center justify-center shadow-sm cursor-pointer"
                  title="Add another split item"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {/* Shrinkage & Difference in stock */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">Shrinkage Item</label>
                  <select
                    value={shrinkageItemId}
                    onChange={(e) => setShrinkageItemId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">No shrinkage</option>
                    {parentSku && (
                      <option value={String(parentSku.id)}>
                        {parentSku.name} (Stock: {parentSku.stock})
                      </option>
                    )}
                    {selectableChildOptions.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.name} (Stock: {s.stock})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">Shrinkage price</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Enter item price"
                    value={shrinkagePrice}
                    onChange={(e) => setShrinkagePrice(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">Shrinkage Qty</label>
                  <input
                    type="number"
                    min="0"
                    placeholder="Enter quantity"
                    value={shrinkageQtyInput}
                    onChange={(e) => setShrinkageQtyInput(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">Difference in stock</label>
                  <input
                    type="text"
                    readOnly
                    value={
                      outQtyNum <= 0
                        ? `0 ${parentPack.unit}`
                        : Math.abs(diffBase) < 0.001
                          ? `0 ${parentPack.unit} ✓`
                          : diffBase > 0
                            ? `${diffBase} ${parentPack.unit} short`
                            : `${Math.abs(diffBase)} ${parentPack.unit} excess`
                    }
                    className={`w-full px-3 py-2 text-xs border rounded-lg font-semibold ${
                      isBalanced
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                  />
                </div>
              </div>

              {/* Balance Summary Bar */}
              <div
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold border ${
                  isBalanced
                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-700'
                    : 'bg-rose-50/70 border-rose-200 text-rose-700'
                }`}
              >
                Main item: {outQtyNum} Out ({totalOutBase} {parentPack.unit}) · Split items total: {totalInQty} units ({totalInBase} {parentPack.unit})
              </div>

              {/* Footer Buttons */}
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onBack}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-full cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 text-xs font-bold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] disabled:opacity-50 disabled:cursor-not-allowed rounded-full shadow-sm cursor-pointer"
                >
                  {isSubmitting ? 'Submitting...' : 'Submit'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Add Split Item Modal (matching AISB v4.55 nxSpLinkM455) */}
      {parentSku && (
        <AddSplitItemModal
          isOpen={linkModalOpen}
          onClose={() => setLinkModalOpen(false)}
          parentSku={parentSku}
          allSkus={skuOptions}
          linkedIds={splitLinks[String(parentSku.id)] || []}
          onLink={handleLinkItem}
          onUnlink={handleUnlinkItem}
        />
      )}
    </div>
  );
};
