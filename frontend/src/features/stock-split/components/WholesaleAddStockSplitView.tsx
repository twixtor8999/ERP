import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Search, Plus, Trash2, ChevronDown, Loader2, AlertCircle, RefreshCw, X, Sparkles, Package } from 'lucide-react';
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
    .replace(/[^a-z0-9\u0C80-\u0CFF\u0900-\u097F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strictly match sister variations sharing the exact same normalized product family
 * across all SKUs (never substring-matching generic terms like "sooji" or cross-matching "soap" vs "powder").
 */
function getMatchingChildVariations(
  parent: SplitSkuOption,
  allSkus: SplitSkuOption[]
): SplitSkuOption[] {
  const parentBaseFamily = getProductBaseFamily(parent.name);
  if (!parentBaseFamily) return [];
  return allSkus.filter((s) => {
    if (String(s.id) === String(parent.id)) return false;
    return getProductBaseFamily(s.name) === parentBaseFamily;
  });
}

const GENERIC_TOKENS = new Set([
  'bag', 'box', 'pkt', 'pcs', 'unit', 'and', 'the', 'for', 'with', 'fine', 'item', 'gold',
  'soap', 'powder', 'oil', 'dal', 'atta', 'flour', 'salt', 'tea', 'sugar'
]);

/**
 * Filter converted items strictly to matching product lines and variations of the selected parent SKU,
 * and filter out 0-stock items from the split side as requested by the admin.
 */
export function getRelatedChildOptions(
  parent: SplitSkuOption,
  allSkus: SplitSkuOption[]
): { selectableChildOptions: SplitSkuOption[]; suggestedChildIds: Set<string> } {
  const parentIdStr = String(parent.id);
  const parentBaseFamily = getProductBaseFamily(parent.name);
  const allParentTokens = parentBaseFamily.split(/\s+/).filter((t) => t.length >= 3);
  const specificTokens = allParentTokens.filter((t) => !GENERIC_TOKENS.has(t));
  const tokensToMatch = specificTokens.length > 0 ? specificTokens : allParentTokens;

  const candidates = allSkus.filter((s) => String(s.id) !== parentIdStr);

  // Exact sister pack variations (e.g. Aramane Detergent Soap 60Pcs Box -> 12Pcs Pkt)
  const exactFamilyVariations = candidates.filter(
    (s) => getProductBaseFamily(s.name) === parentBaseFamily
  );
  const familyIds = new Set(exactFamilyVariations.map((s) => String(s.id)));

  // Related items sharing brand / specific product token AND matching category (e.g. Rice -> other Rice)
  const relatedItems = candidates.filter((s) => {
    if (familyIds.has(String(s.id))) return false;
    const sameCategory =
      parent.category &&
      s.category &&
      s.category.toLowerCase().trim() === parent.category.toLowerCase().trim();
    if (!sameCategory) return false;

    const childBaseFamily = getProductBaseFamily(s.name);
    return tokensToMatch.some((tok) => childBaseFamily.includes(tok));
  });

  const allRelated = [...exactFamilyVariations, ...relatedItems];
  // Filter out stock <= 0 (hide zero stock in split side to prevent admin confusion)
  const inStockRelated = allRelated.filter((s) => (Number(s.stock) || 0) > 0);
  const selectable =
    inStockRelated.length > 0
      ? inStockRelated
      : exactFamilyVariations.length > 0
        ? exactFamilyVariations
        : allRelated;

  return {
    selectableChildOptions: selectable,
    suggestedChildIds: familyIds,
  };
}

interface SearchableItemDropdownProps {
  options: SplitSkuOption[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  suggestedIds?: Set<string>;
  onOpenFullPicker?: () => void;
}

const SearchableItemDropdown: React.FC<SearchableItemDropdownProps> = ({
  options,
  value,
  onChange,
  placeholder,
  suggestedIds,
  onOpenFullPicker,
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
        <div className="absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-xl z-50 overflow-hidden">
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
              {onOpenFullPicker && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenFullPicker();
                  }}
                  className="text-blue-600 hover:text-blue-800 font-bold hover:underline cursor-pointer"
                >
                  Browse Full SKU List ↗
                </button>
              )}
            </div>
          </div>
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-50">
            {filtered.length === 0 ? (
              <div className="p-4 text-center space-y-2">
                <div className="text-xs text-slate-400">No matching items found</div>
                {onOpenFullPicker && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenFullPicker();
                    }}
                    className="px-3 py-1 bg-[#0d1b4c] text-white text-xs font-semibold rounded hover:bg-[#1a2d6d] transition cursor-pointer"
                  >
                    Browse All SKUs in Catalog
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
                    className={`w-full text-left px-3 py-2 text-xs font-medium transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      isSelected ? 'bg-blue-600 text-white font-semibold' : 'text-slate-700 hover:bg-blue-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate">{s.name}</span>
                        {isSuggested && (
                          <span
                            className={`text-[9px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
                              isSelected ? 'bg-blue-800 text-white' : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            Suggested Variation
                          </span>
                        )}
                      </div>
                      <div className={`text-[11px] ${isSelected ? 'text-blue-100' : 'text-slate-400'}`}>
                        {s.skuNo} · {s.category} · Stock: {s.stock}
                      </div>
                    </div>
                    <div className={`text-right text-[11px] font-mono shrink-0 ${isSelected ? 'text-white' : 'text-slate-600'}`}>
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

interface SkuListPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  options: SplitSkuOption[];
  parentSku?: SplitSkuOption;
  suggestedIds: Set<string>;
  onSelect: (sku: SplitSkuOption) => void;
}

const SkuListPickerModal: React.FC<SkuListPickerModalProps> = ({
  isOpen,
  onClose,
  options,
  parentSku,
  suggestedIds,
  onSelect,
}) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [onlyInStock, setOnlyInStock] = useState<boolean>(true);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setSearch('');
      setSelectedCategory('All');
      setOnlyInStock(true);
      setTimeout(() => searchInputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  const categories = useMemo(() => {
    const cats = new Set<string>();
    options.forEach((o) => {
      if (o.category) cats.add(o.category);
    });
    return ['All', ...Array.from(cats).sort()];
  }, [options]);

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return options.filter((s) => {
      if (parentSku && String(s.id) === String(parentSku.id)) return false;
      if (onlyInStock && (Number(s.stock) || 0) <= 0) return false;
      if (selectedCategory !== 'All' && s.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.skuNo.toLowerCase().includes(q) ||
        (s.category || '').toLowerCase().includes(q)
      );
    });
  }, [options, search, selectedCategory, parentSku, onlyInStock]);

  const suggestedList = useMemo(() => {
    return filteredOptions.filter((s) => suggestedIds.has(String(s.id)));
  }, [filteredOptions, suggestedIds]);

  const allOtherList = useMemo(() => {
    return filteredOptions.filter((s) => !suggestedIds.has(String(s.id)));
  }, [filteredOptions, suggestedIds]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full flex flex-col max-h-[85vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div>
            <div className="flex items-center gap-2">
              <Package className="w-5 h-5 text-blue-600" />
              <h3 className="text-base font-bold text-slate-900">Select Item from SKU List</h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Connect existing catalog SKU into split conversion {parentSku ? `for ${parentSku.name}` : ''}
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

        {/* Search & Category Filter */}
        <div className="p-4 border-b border-slate-100 space-y-3 bg-white">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search by SKU name, barcode/code or category..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-8 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white placeholder-slate-400 font-medium"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* In-Stock Filter Toggle */}
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setOnlyInStock(true)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                  onlyInStock
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Active (In Stock)
              </button>
              <button
                type="button"
                onClick={() => setOnlyInStock(false)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                  !onlyInStock
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                All SKUs
              </button>
            </div>
            <span className="text-[11px] text-slate-400">
              Showing {filteredOptions.length} items
            </span>
          </div>

          {/* Category Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs scrollbar-thin">
            {categories.slice(0, 10).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-[#0d1b4c] text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable SKU Items List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 divide-y divide-slate-100">
          {filteredOptions.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Package className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-slate-600">No matching SKU found in catalog</p>
              <p className="text-[11px] text-slate-400">Try adjusting your search query or category filter</p>
            </div>
          ) : (
            <>
              {/* Suggested Variations Section */}
              {suggestedList.length > 0 && (
                <div className="space-y-2 pb-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Suggested Variations / Matching Pack Sizes</span>
                    <span className="text-[10px] font-semibold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full ml-1">
                      {suggestedList.length} matching
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {suggestedList.map((sku) => (
                      <div
                        key={sku.id}
                        onClick={() => onSelect(sku)}
                        className="p-3 bg-emerald-50/50 hover:bg-emerald-100/60 border border-emerald-200 rounded-xl flex items-center justify-between gap-3 cursor-pointer transition-all hover:shadow-xs group"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-900 group-hover:text-emerald-950 truncate">
                              {sku.name}
                            </span>
                            <span className="text-[10px] font-bold bg-emerald-200 text-emerald-900 px-1.5 py-0.5 rounded shrink-0">
                              Variation
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                            <span>Code: <b>{sku.skuNo}</b></span>
                            <span>•</span>
                            <span>Category: {sku.category}</span>
                            <span>•</span>
                            <span>Stock: <b>{sku.stock}</b></span>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right">
                            <div className="text-xs font-bold text-slate-900 font-mono">₹{sku.price}</div>
                            <div className="text-[10px] text-slate-500">Selling</div>
                          </div>
                          <button
                            type="button"
                            className="px-3 py-1.5 bg-emerald-600 group-hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-2xs transition"
                          >
                            + Select
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* All Other Catalog SKUs */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                  <span>All Catalog Items ({allOtherList.length})</span>
                  <span className="text-[11px] font-normal text-slate-400">Click to connect to split row</span>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {allOtherList.map((sku) => (
                    <div
                      key={sku.id}
                      onClick={() => onSelect(sku)}
                      className="p-3 bg-white hover:bg-blue-50/60 border border-slate-200 hover:border-blue-300 rounded-xl flex items-center justify-between gap-3 cursor-pointer transition-all hover:shadow-xs group"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 group-hover:text-blue-900 truncate">
                          {sku.name}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                          <span>Code: <b>{sku.skuNo}</b></span>
                          <span>•</span>
                          <span className="bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded text-[10px]">{sku.category}</span>
                          <span>•</span>
                          <span>Stock: <b>{sku.stock}</b></span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <div className="text-xs font-bold text-slate-900 font-mono">₹{sku.price}</div>
                          <div className="text-[10px] text-slate-500">Selling</div>
                        </div>
                        <button
                          type="button"
                          className="px-3 py-1.5 bg-slate-100 group-hover:bg-[#0d1b4c] text-slate-700 group-hover:text-white text-xs font-bold rounded-lg transition"
                        >
                          + Select
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs">
          <span className="text-slate-500 font-medium">Total {filteredOptions.length} items available in SKU list</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold rounded-lg transition cursor-pointer"
          >
            Close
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
  const [skuPickerOpen, setSkuPickerOpen] = useState(false);
  const [pickerTargetRowUid, setPickerTargetRowUid] = useState<string | null>(null);

  const [shrinkageItemId, setShrinkageItemId] = useState<string>('');
  const [shrinkagePrice, setShrinkagePrice] = useState<string>('');
  const [shrinkageQtyInput, setShrinkageQtyInput] = useState<string>('');

  const [liveApiSkus, setLiveApiSkus] = useState<ApiRealtimeSku[] | null>(() => getCachedRealtimeInventory());
  const [inventoryLoading, setInventoryLoading] = useState<boolean>(() => !getCachedRealtimeInventory());
  const [inventoryError, setInventoryError] = useState<string | null>(null);

  const loadInventory = useCallback(async () => {
    setInventoryLoading(true);
    setInventoryError(null);
    try {
      const rows = await fetchRealtimeInventory();
      if (rows.length > 0) {
        setLiveApiSkus(rows);
      }
    } catch (err: any) {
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
    if (liveApiSkus && liveApiSkus.length > 0) {
      return liveApiSkus.map((s) => ({
        id: s.variantId || s.id,
        skuNo: s.code || String(s.id),
        name: s.name,
        category: s.category || 'General',
        stock: s.available ?? s.closing,
        cost: s.cost,
        price: s.price,
        uom: 'Unit',
      }));
    }
    const liveSkus = computeLiveRealtimeSkus(getStoredSkus(), todayIso);
    return liveSkus.map((s) => ({
      id: s.id,
      skuNo: s.code || String(s.id),
      name: s.name,
      category: s.category || 'General',
      stock: s.available ?? s.closing,
      cost: s.cost,
      price: s.price,
      uom: 'Unit',
    }));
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

  const suggestedChildIds = useMemo(() => {
    if (!parentSku) return new Set<string>();
    const familyVariations = getMatchingChildVariations(parentSku, skuOptions);
    return new Set(familyVariations.map((s) => String(s.id)));
  }, [parentSku, skuOptions]);

  const handleOpenSkuPicker = (rowUid?: string) => {
    setPickerTargetRowUid(rowUid || null);
    setSkuPickerOpen(true);
  };

  const handleSelectSkuFromPicker = (pickedSku: SplitSkuOption) => {
    if (parentSku && String(pickedSku.id) === String(parentSku.id)) {
      toast.error('Cannot select the same SKU being split.');
      return;
    }

    let targetUid = pickerTargetRowUid;
    if (!targetUid) {
      const emptyRow = splitRows.find((r) => !r.childId);
      if (emptyRow) {
        targetUid = emptyRow.uid;
      } else {
        const newRow = createSplitRow(splitRows.length);
        setSplitRows((prev) => [...prev, newRow]);
        targetUid = newRow.uid;
      }
    }

    let autoInQty = '1';
    if (parentSku && outQtyNum > 0) {
      const cPack = parsePackSize(pickedSku.name);
      if (cPack.unit === parentPack.unit && cPack.baseQty > 0) {
        const otherBase = splitRows.reduce((sum, r) => {
          if (r.uid === targetUid || !r.childId) return sum;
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

    handleRowChange(targetUid, {
      childId: String(pickedSku.id),
      sellingPrice: pickedSku.price > 0 ? String(pickedSku.price) : '',
      inQty: autoInQty,
    });

    setSkuPickerOpen(false);
    setPickerTargetRowUid(null);
    toast.success(`Connected "${pickedSku.name}" from SKU list`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
      });
      if (res?.voucher_id) voucherId = res.voucher_id;
    } catch {
      toast.error('Failed to save stock split to Railway database');
      return;
    }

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
                  <button
                    type="button"
                    onClick={() => handleOpenSkuPicker()}
                    className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 font-semibold hover:underline cursor-pointer"
                  >
                    Browse SKU Catalog ({skuOptions.length} items)
                  </button>
                </div>
                <div className="text-xs text-slate-600">
                  Stock: <b>{parentSku.stock}</b> · GRN price <b>{parentSku.cost}</b>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => handleOpenSkuPicker()}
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

                  // Only show matching relevant items with stock > 0 (strictly excluding unrelated items & 0-stock)
                  const { selectableChildOptions, suggestedChildIds } = getRelatedChildOptions(
                    parentSku,
                    skuOptions
                  );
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
                            onOpenFullPicker={() => handleOpenSkuPicker(row.uid)}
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
                    {skuOptions
                      .filter((s) => (Number(s.stock) || 0) > 0)
                      .map((s) => (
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
                  className="px-5 py-2 text-xs font-bold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-full shadow-sm cursor-pointer"
                >
                  Submit
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* SKU List Selection Modal */}
      <SkuListPickerModal
        isOpen={skuPickerOpen}
        onClose={() => {
          setSkuPickerOpen(false);
          setPickerTargetRowUid(null);
        }}
        options={skuOptions}
        parentSku={parentSku}
        suggestedIds={suggestedChildIds}
        onSelect={handleSelectSkuFromPicker}
      />
    </div>
  );
};
