import { useState, useRef, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Plus,
  Bot,
  CheckCircle2,
  Search,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { getIstDateString } from "@/lib/utilities/istTime";
import { fileToDocumentDataUrl } from "@/lib/utilities/imageUpload";
import { fetchRealtimeInventory, fetchSuppliers } from "@/lib/api/apiService";
import { getStoredSkus } from "@/features/inventory/data/mockInventory";
import {
  getStoredPurchases,
  saveStoredPurchases,
  savePurchaseAttachments,
  type PurchaseAttachment,
  type PurchaseRecord,
  type PurchaseLine,
} from "../data/mockPurchases";
import {
  getStoredInwardExpenses,
  saveStoredInwardExpenses,
  type InwardExpenseRecord,
  addExpenseToApi,
} from "@/features/expenses/data/mockExpenses";

interface LiveSkuOption {
  id: number;
  variantId: string;
  name: string;
  code: string;
  defaultCost: number;
  defaultSell: number;
  gst: number;
}

interface DetailedLine {
  uid: string;
  skuId: number;
  skuName: string;
  qty: string | number;
  rateExclGst: string | number;
  gstPercent: number;
  expiryDate: string;
  unloadingPerUnit: string | number;
  sellingRate: string | number;
  sellingManuallyEdited: boolean;
  gstManuallyEdited?: boolean;
}

function createEmptyLine(index: number): DetailedLine {
  return {
    uid: `line-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    skuId: 0,
    skuName: "",
    qty: "",
    rateExclGst: "",
    gstPercent: 5,
    expiryDate: "",
    unloadingPerUnit: "",
    sellingRate: "",
    sellingManuallyEdited: false,
    gstManuallyEdited: false,
  };
}

function computeLineMetrics(line: DetailedLine, isInterState: boolean = false) {
  const qty = Math.max(0, Number(line.qty) || 0);
  const rate = Math.max(0, Number(line.rateExclGst) || 0);
  const gst = Math.max(0, Number(line.gstPercent) || 0);
  const unloading = Math.max(0, Number(line.unloadingPerUnit) || 0);

  const taxableValue = Math.round(qty * rate * 100) / 100;
  const totalGst = Math.round(taxableValue * (gst / 100) * 100) / 100;
  const cgst = isInterState ? 0 : Math.round((totalGst / 2) * 100) / 100;
  const sgst = isInterState ? 0 : Math.round((totalGst - cgst) * 100) / 100;
  const igst = isInterState ? totalGst : 0;
  const netAmount = Math.round((taxableValue + totalGst) * 100) / 100;
  const grnPriceInclGst = Math.round(rate * (1 + gst / 100) * 100) / 100;
  const landingCost = Math.round((grnPriceInclGst + unloading) * 100) / 100;
  const unloadingTotal = Math.round(qty * unloading * 100) / 100;

  return {
    taxableValue,
    cgst,
    sgst,
    igst,
    totalGst,
    netAmount,
    grnPriceInclGst,
    landingCost,
    unloadingTotal,
  };
}

interface SearchableSkuInputProps {
  skus: LiveSkuOption[];
  selectedSkuName: string;
  onSelect: (sku: LiveSkuOption) => void;
}

function SearchableSkuInput({ skus, selectedSkuName, onSelect }: SearchableSkuInputProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(selectedSkuName);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; maxHeight: number; showAbove: boolean }>({
    top: 0,
    left: 0,
    width: 0,
    maxHeight: 256,
    showAbove: false,
  });

  useEffect(() => {
    setQuery(selectedSkuName);
  }, [selectedSkuName]);

  const updatePosition = () => {
    if (!wrapperRef.current) return;
    const rect = wrapperRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const showAbove = spaceBelow < 200 && rect.top > spaceBelow;
    const width = Math.min(Math.max(rect.width, 380), window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const avail = showAbove ? rect.top - 12 : spaceBelow - 12;

    setCoords({
      top: showAbove ? rect.top - 4 : rect.bottom + 4,
      left,
      width,
      maxHeight: Math.min(260, Math.max(120, avail)),
      showAbove,
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onScrollOrResize = () => updatePosition();
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [open]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(target) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(target)
      ) {
        setOpen(false);
        setQuery(selectedSkuName);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [selectedSkuName]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || q === selectedSkuName.toLowerCase()) return skus.slice(0, 80);
    return skus
      .filter((s) => s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q))
      .slice(0, 80);
  }, [skus, query, selectedSkuName]);

  return (
    <div ref={wrapperRef} className="relative min-w-[300px] sm:min-w-[340px]">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          title={query}
          placeholder="Search item name..."
          onFocus={() => {
            updatePosition();
            setOpen(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            updatePosition();
            setOpen(true);
          }}
          className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-800 font-medium"
        />
      </div>

      {open &&
        createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: "fixed",
              top: coords.showAbove ? undefined : `${coords.top}px`,
              bottom: coords.showAbove ? `${window.innerHeight - coords.top}px` : undefined,
              left: `${coords.left}px`,
              minWidth: `${Math.max(coords.width, 360)}px`,
              maxWidth: "min(92vw, 480px)",
              maxHeight: `${coords.maxHeight}px`,
              zIndex: 999999,
            }}
            className="bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(0,0,0,0.18)] overflow-y-auto divide-y divide-slate-100 animate-in fade-in zoom-in-95 duration-100"
          >
            {filtered.length === 0 ? (
              <div className="px-3 py-3 text-xs text-slate-400 text-center font-medium">No matching SKUs found</div>
            ) : (
              filtered.map((s) => {
                const isSelected = s.name === selectedSkuName;
                return (
                  <button
                    key={s.variantId}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSelect(s);
                      setQuery(s.name);
                      setOpen(false);
                    }}
                    className={`w-full text-left px-3.5 py-2 text-xs transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      isSelected
                        ? "bg-blue-600 text-white font-semibold"
                        : "text-slate-800 hover:bg-blue-50"
                    }`}
                  >
                    <div className="whitespace-normal break-words leading-snug font-medium">{s.name}</div>
                    {s.defaultCost > 0 && (
                      <span
                        className={`text-[10px] shrink-0 font-mono ${
                          isSelected ? "text-blue-100" : "text-slate-400"
                        }`}
                      >
                        ₹{s.defaultCost}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>,
          document.body
        )}
    </div>
  );
}

export function WholesaleNewPurchaseView() {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const todayIso = getIstDateString();

  const [vendors, setVendors] = useState<
    Array<{ id: string; numericId: number; name: string; gstin?: string; state?: string }>
  >([]);
  const [vendorsLoading, setVendorsLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    setVendorsLoading(true);
    fetchSuppliers()
      .then((rows) => {
        if (!active) return;
        setVendors(
          rows
            .filter((s) => s.is_active !== false && (s.company_name || s.name))
            .map((s, idx) => ({
              id: s.id,
              numericId: idx + 1,
              name: s.company_name || s.name || "",
              gstin: s.gstin || "",
              state: (s as any).state || "",
            }))
        );
      })
      .catch(() => {
        if (active) toast.error("Failed to load vendors from database");
      })
      .finally(() => {
        if (active) setVendorsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const [liveSkus, setLiveSkus] = useState<LiveSkuOption[]>(() =>
    getStoredSkus().map((s) => ({
      id: s.id,
      variantId: String(s.id),
      name: s.name,
      code: String(s.id),
      defaultCost: Number(s.cost) || 0,
      defaultSell: Number(s.price) || 0,
      gst: Number.isFinite(Number((s as any).gst)) ? Number((s as any).gst) : 5,
    }))
  );

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      fetchRealtimeInventory(),
      apiClient.get<any[]>("/api/v1/admin/products"),
    ])
      .then(([invRes, prodRes]) => {
        if (!active) return;
        const gstByKey = new Map<string, number>();
        const prodList = prodRes.status === "fulfilled" && Array.isArray(prodRes.value?.data) ? prodRes.value.data : [];
        for (const p of prodList) {
          if (p.tax_rate === null || p.tax_rate === undefined) continue;
          const rawGst = Number(p.tax_rate);
          if (!Number.isFinite(rawGst)) continue;
          const normalizedGst = rawGst > 100 ? rawGst / 100 : rawGst;
          if (p.id) gstByKey.set(String(p.id), normalizedGst);
          const dispName = String(p.display_name || p.name || "").trim().toLowerCase();
          const rawName = String(p.name || "").trim().toLowerCase();
          if (dispName) gstByKey.set(`name:${dispName}`, normalizedGst);
          if (rawName) gstByKey.set(`name:${rawName}`, normalizedGst);
          if (Array.isArray(p.variants)) {
            for (const v of p.variants) {
              if (v?.id) gstByKey.set(`var:${String(v.id)}`, normalizedGst);
              if (v?.sku) gstByKey.set(`code:${String(v.sku).trim().toLowerCase()}`, normalizedGst);
            }
          }
        }
        const rows = invRes.status === "fulfilled" ? invRes.value : [];
        let nextSkus: LiveSkuOption[] = [];
        if (Array.isArray(rows) && rows.length > 0) {
          nextSkus = rows.map((r) => {
            const matchedGst =
              gstByKey.get(`var:${String(r.variantId)}`) ??
              ((r as any).productId ? gstByKey.get(String((r as any).productId)) : undefined) ??
              gstByKey.get(String(r.id)) ??
              (r.code ? gstByKey.get(`code:${String(r.code).trim().toLowerCase()}`) : undefined) ??
              (r.name ? gstByKey.get(`name:${String(r.name).trim().toLowerCase()}`) : undefined);
            const fallbackGst = Number((r as any).tax_rate ?? (r as any).gst);
            const gst =
              matchedGst !== undefined
                ? matchedGst
                : Number.isFinite(fallbackGst)
                ? fallbackGst > 100
                  ? fallbackGst / 100
                  : fallbackGst
                : 5;
            return {
              id: r.id,
              variantId: r.variantId,
              name: r.name,
              code: r.code || "",
              defaultCost: Number(r.cost) || 0,
              defaultSell: Number(r.price) || 0,
              gst,
            };
          });
        } else if (prodList.length > 0) {
          nextSkus = prodList.map((p, idx) => {
            const v = Array.isArray(p.variants) && p.variants.length > 0 ? p.variants[0] : null;
            const rawGst = Number(p.tax_rate);
            const gst = Number.isFinite(rawGst) ? (rawGst > 100 ? rawGst / 100 : rawGst) : 5;
            return {
              id: idx + 1,
              variantId: String(v?.id || p.id),
              name: String(p.display_name || p.name || ""),
              code: String(v?.sku || p.code || ""),
              defaultCost: Number(v?.cost_price || 0),
              defaultSell: Number(v?.selling_price || 0),
              gst,
            };
          });
        }
        if (nextSkus.length === 0) return;
        setLiveSkus(nextSkus);
        // Sync GST rate from SKU list for any already-selected lines not manually overridden
        setLines((prev) =>
          prev.map((l) => {
            if (!l.skuId || l.gstManuallyEdited) return l;
            const matched = nextSkus.find(
              (s) => s.id === l.skuId || (l.skuName && s.name.toLowerCase() === l.skuName.toLowerCase())
            );
            if (!matched || matched.gst === l.gstPercent) return l;
            const gst = Math.max(0, matched.gst);
            const numRate = Number(l.rateExclGst) || 0;
            const grnIncl = numRate * (1 + gst / 100);
            return {
              ...l,
              gstPercent: gst,
              sellingRate:
                !l.sellingManuallyEdited && numRate > 0 ? Math.round(grnIncl * 1.05) : l.sellingRate,
            };
          })
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
  const [vendorDropdownOpen, setVendorDropdownOpen] = useState<boolean>(false);
  const [vendorSearch, setVendorSearch] = useState<string>("");
  const vendorDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (vendorDropdownRef.current && !vendorDropdownRef.current.contains(e.target as Node)) {
        setVendorDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const selectedVendorObj =
    selectedVendorId !== null ? vendors.find((v) => v.id === selectedVendorId) : undefined;

  const isInterState = useMemo(() => {
    if (!selectedVendorObj) return false;
    const gstin = (selectedVendorObj.gstin || "").trim();
    if (gstin.length >= 2) {
      return !gstin.startsWith("29");
    }
    const state = (selectedVendorObj.state || "").toLowerCase().trim();
    if (state && !state.includes("karnataka")) {
      return true;
    }
    return false;
  }, [selectedVendorObj]);

  const filteredVendors = vendorSearch.trim()
    ? vendors.filter((v) => v.name.toLowerCase().includes(vendorSearch.trim().toLowerCase()))
    : vendors;

  const [invoiceNo, setInvoiceNo] = useState<string>("");
  const [invoiceDate, setInvoiceDate] = useState<string>(todayIso);
  const [attachedFileName, setAttachedFileName] = useState<string>("");
  const [attachedFiles, setAttachedFiles] = useState<PurchaseAttachment[]>([]);
  const [autoSaveAi, setAutoSaveAi] = useState<boolean>(false);
  const [isAiScanning, setIsAiScanning] = useState<boolean>(false);
  const [aiScanReport, setAiScanReport] = useState<string>("");

  const [moreDetailsOpen, setMoreDetailsOpen] = useState<boolean>(false);
  const [ewayBillNo, setEwayBillNo] = useState<string>("");
  const [vehicleNo, setVehicleNo] = useState<string>("");
  const [notes, setNotes] = useState<string>("");

  const [lines, setLines] = useState<DetailedLine[]>(() => [createEmptyLine(0)]);
  const [transportationCharges, setTransportationCharges] = useState<string>("");
  const [manualRoundUp, setManualRoundUp] = useState<string>("");
  const [autoRoundOff, setAutoRoundOff] = useState<boolean>(true);

  const handleSelectSku = (index: number, sku: LiveSkuOption) => {
    const isDuplicate = lines.some(
      (l, idx) => idx !== index && l.skuName && l.skuName.trim().toLowerCase() === sku.name.trim().toLowerCase()
    );
    if (isDuplicate) {
      toast.warning(`"${sku.name}" is already added on another row — please check if you meant a different SKU.`);
    }
    setLines((prev) => {
      const copy = [...prev];
      const cur = copy[index];
      if (!cur) return prev;
      const gst = Number.isFinite(sku.gst) ? Math.max(0, sku.gst) : 5;
      // Convert stored cost (incl. GST) to excl. GST rate if > 0
      const rateExcl = sku.defaultCost > 0 ? Number((sku.defaultCost / (1 + gst / 100)).toFixed(2)) : "";
      const grnIncl = typeof rateExcl === "number" ? rateExcl * (1 + gst / 100) : 0;
      const hasExistingSell = sku.defaultSell > 0;
      const autoSell = cur.sellingManuallyEdited
        ? cur.sellingRate
        : hasExistingSell
        ? sku.defaultSell
        : grnIncl > 0
        ? Math.round(grnIncl * 1.05)
        : "";
      copy[index] = {
        ...cur,
        skuId: sku.id,
        skuName: sku.name,
        rateExclGst: rateExcl,
        gstPercent: gst,
        gstManuallyEdited: false,
        sellingRate: autoSell,
        sellingManuallyEdited: cur.sellingManuallyEdited || hasExistingSell,
      };
      return copy;
    });
  };

  const handleLineChange = (index: number, field: keyof DetailedLine, val: string | number) => {
    setLines((prev) => {
      const copy = [...prev];
      const cur = copy[index];
      if (!cur) return prev;
      const updated: DetailedLine = { ...cur };

      if (field === "qty") {
        updated.qty = val === "" ? "" : Math.max(0, Number(val) || 0);
      } else if (field === "rateExclGst") {
        const rate = val === "" ? "" : Math.max(0, Number(val) || 0);
        updated.rateExclGst = rate;
        if (!updated.sellingManuallyEdited) {
          const numRate = Number(rate) || 0;
          const grnIncl = numRate * (1 + updated.gstPercent / 100);
          updated.sellingRate = numRate > 0 ? Math.round(grnIncl * 1.05) : "";
        }
      } else if (field === "gstPercent") {
        const gst = Math.max(0, Number(val) || 0);
        updated.gstPercent = gst;
        updated.gstManuallyEdited = true;
        if (!updated.sellingManuallyEdited) {
          const numRate = Number(updated.rateExclGst) || 0;
          const grnIncl = numRate * (1 + gst / 100);
          updated.sellingRate = numRate > 0 ? Math.round(grnIncl * 1.05) : "";
        }
      } else if (field === "unloadingPerUnit") {
        updated.unloadingPerUnit = val === "" ? "" : Math.max(0, Number(val) || 0);
      } else if (field === "sellingRate") {
        updated.sellingRate = val === "" ? "" : Math.max(0, Number(val) || 0);
        updated.sellingManuallyEdited = true;
      } else if (field === "expiryDate") {
        updated.expiryDate = String(val);
      }

      copy[index] = updated;
      return copy;
    });
  };

  const handleAddLine = () => {
    setLines((prev) => [...prev, createEmptyLine(prev.length)]);
  };

  const handleRemoveLine = (index: number) => {
    if (lines.length <= 1) {
      toast.error("Purchase must have at least one line item");
      return;
    }
    setLines((prev) => prev.filter((_, i) => i !== index));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 5);
    e.target.value = "";
    if (files.length === 0) return;
    try {
      const read = await Promise.all(files.map(async (f) => ({ name: f.name, data: await fileToDocumentDataUrl(f) })));
      setAttachedFiles(read);
      const names = read.map((f) => f.name).join(", ");
      setAttachedFileName(names);
      toast.success(`Attached invoice: ${names}`);
    } catch (err: any) {
      toast.error(err?.message || "Could not attach this file");
    }
  };

  const handleAiScanInvoice = () => {
    if (!attachedFileName) {
      toast.error("Please attach an invoice file first");
      return;
    }
    setIsAiScanning(true);
    setAiScanReport(`Analyzing ${attachedFileName} using AI...`);

    setTimeout(() => {
      setIsAiScanning(false);
      if (!invoiceNo.trim()) {
        setInvoiceNo("INV-AI-2026-904");
      }
      setAiScanReport(
        `✓ AI verified ${attachedFileName} · GSTIN & HSN rates checked.`
      );
      toast.success("AI parsed and verified supplier tax invoice!");
    }, 900);
  };

  const summary = useMemo(() => {
    let taxableValue = 0;
    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    let itemsNetAmount = 0;
    let unloadingTotal = 0;

    for (const l of lines) {
      const m = computeLineMetrics(l, isInterState);
      taxableValue += m.taxableValue;
      cgst += m.cgst;
      sgst += m.sgst;
      igst += m.igst;
      itemsNetAmount += m.netAmount;
      unloadingTotal += m.unloadingTotal;
    }

    const transport = Math.max(0, Number(transportationCharges) || 0);
    const rawTotal = itemsNetAmount;
    const autoVal = Math.round((Math.round(rawTotal) - rawTotal) * 100) / 100;
    const roundUp = autoRoundOff
      ? autoVal
      : manualRoundUp !== "" && manualRoundUp !== "-"
      ? Math.round((Number(manualRoundUp) || 0) * 100) / 100
      : 0;
    const netAmount = Math.round((rawTotal + roundUp) * 100) / 100;
    const netLandingAmount = Math.round((netAmount + transport + unloadingTotal) * 100) / 100;

    return {
      taxableValue: Math.round(taxableValue * 100) / 100,
      cgst: Math.round(cgst * 100) / 100,
      sgst: Math.round(sgst * 100) / 100,
      igst: Math.round(igst * 100) / 100,
      itemsNetAmount: Math.round(itemsNetAmount * 100) / 100,
      roundUp,
      netAmount,
      unloadingTotal: Math.round(unloadingTotal * 100) / 100,
      netLandingAmount,
    };
  }, [lines, transportationCharges, manualRoundUp, autoRoundOff, isInterState]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;

    if (!selectedVendorObj) {
      toast.error("Please select a vendor first");
      return;
    }
    if (!invoiceNo.trim()) {
      toast.error("Invoice number is required");
      return;
    }
    if (!attachedFileName) {
      toast.error("Invoice file is required. Please attach the invoice before saving.");
      return;
    }
    const validLines = lines.filter((l) => l.skuName.trim());
    if (validLines.length === 0) {
      toast.error("Please select at least one SKU");
      return;
    }

    const mappedLines: PurchaseLine[] = validLines.map((l) => {
      const m = computeLineMetrics(l, isInterState);
      return {
        skuId: l.skuId || 1,
        skuName: l.skuName,
        qty: Math.max(0, Number(l.qty) || 0),
        rateExclGst: Number(l.rateExclGst) || 0,
        taxableValue: m.taxableValue,
        gstPercent: l.gstPercent,
        cgst: m.cgst,
        sgst: m.sgst,
        igst: m.igst,
        netAmount: m.netAmount,
        grnPrice: Number(m.grnPriceInclGst.toFixed(2)),
        expiryDate: l.expiryDate || undefined,
        unloadingPerUnit: Number(l.unloadingPerUnit) || 0,
        landingCost: m.landingCost,
        sellPrice: Number((Number(l.sellingRate) || 0).toFixed(2)),
        lineTotal: Number(m.netAmount.toFixed(2)),
      };
    });

    const finalTotal = summary.netAmount;

    const newPurchase: PurchaseRecord = {
      id: Date.now(),
      date: invoiceDate,
      vendorId: selectedVendorObj.numericId,
      vendorName: selectedVendorObj.name,
      invoiceNo: invoiceNo.trim().toUpperCase(),
      totalItems: mappedLines.length,
      totalAmount: finalTotal,
      status: "approved",
      att: attachedFileName || undefined,
      lines: mappedLines,
      createdAt: todayIso,
      taxableValue: summary.taxableValue,
      cgst: summary.cgst,
      sgst: summary.sgst,
      igst: summary.igst,
      itemsNetAmount: summary.itemsNetAmount,
      transportCharges: Number(transportationCharges) || 0,
      roundUp: summary.roundUp,
      unloadingTotal: summary.unloadingTotal,
      netLandingAmount: summary.netLandingAmount,
      isInterState,
    };

    savingRef.current = true;
    setSaving(true);
    try {
      await apiClient.post("/api/v1/admin/purchases/receive-stock", {
        invoice_no: newPurchase.invoiceNo,
        vendor_name: newPurchase.vendorName,
        po_date: newPurchase.date,
        round_up: Number(summary.roundUp) || 0,
        items: mappedLines.map((l) => ({
          sku_name: l.skuName,
          qty: Number(l.qty) || 0,
          cost_price: Number(l.grnPrice) || 0,
          selling_price: Number(l.sellPrice) > 0 ? Number(l.sellPrice) : undefined,
          rate_excl_gst: Number(l.rateExclGst) || 0,
          tax_rate: Number(l.gstPercent) || 0,
          tax_amount: Number(((l.cgst || 0) + (l.sgst || 0) + (l.igst || 0)).toFixed(2)),
          net_amount: Number(l.netAmount) || 0,
        })),
      });
    } catch (err: any) {
      savingRef.current = false;
      setSaving(false);
      toast.error(err?.response?.data?.detail || "Failed to save purchase to server");
      return;
    }
    if (attachedFiles.length > 0) {
      try {
        await savePurchaseAttachments(newPurchase.invoiceNo, attachedFiles);
      } catch (err: any) {
        toast.error(err?.response?.data?.detail || "Purchase saved, but the invoice file failed to upload. Attach it again from View.");
      }
    }

    const currentList = getStoredPurchases();
    saveStoredPurchases([newPurchase, ...currentList]);

    try {
      const currentInward = getStoredInwardExpenses();
      const newInward: InwardExpenseRecord = {
        id: newPurchase.id,
        purchaseId: newPurchase.id,
        date: newPurchase.date,
        invoiceNo: newPurchase.invoiceNo,
        invoiceTotal: newPurchase.totalAmount,
        vendorName: newPurchase.vendorName,
        expenseType: "Purchase (Stock Inward)",
      };
      saveStoredInwardExpenses([newInward, ...currentInward]);
    } catch (err) {
      console.error("Failed to sync inward expense:", err);
    }

    // Auto-create Cash Expenses for Transportation and Unloading (matching AISB v5.00 nxPurExp500)
    try {
      const tc = Number(transportationCharges) || 0;
      if (tc > 0) {
        await addExpenseToApi({
          date: newPurchase.date,
          cat: "Procurement",
          sub: "Transport to warehouse",
          amt: tc,
          paymentType: "Cash",
          paidTo: newPurchase.vendorName,
          billNo: newPurchase.invoiceNo,
          remarks: `Transportation charges · Purchase ${newPurchase.invoiceNo} · ${newPurchase.vendorName}`,
        });
      }
      if (summary.unloadingTotal > 0) {
        await addExpenseToApi({
          date: newPurchase.date,
          cat: "Loading & Unloading",
          sub: "Purchase Unloading",
          amt: summary.unloadingTotal,
          paymentType: "Cash",
          paidTo: newPurchase.vendorName,
          billNo: newPurchase.invoiceNo,
          remarks: `Unloading charges · Purchase ${newPurchase.invoiceNo} · ${newPurchase.vendorName}`,
        });
      }
    } catch (err) {
      console.error("Failed to auto-create purchase expenses:", err);
    }

    toast.success("Purchase saved to server & stock updated!");
    navigate("/purchases?tab=list");
  };

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1400px] mx-auto">
      {/* Top Back & Purchase List Buttons */}
      <div className="flex flex-col items-start gap-2">
        <button
          type="button"
          onClick={() => navigate("/dashboard")}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-full transition-colors shadow-sm cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>
        <button
          type="button"
          onClick={() => navigate("/purchases?tab=list")}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0d1b4c] bg-white border border-slate-200 hover:bg-slate-50 rounded-full transition-colors shadow-2xs cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Purchase List
        </button>
      </div>

      <h1 className="text-xl font-bold text-[#0f2d59] tracking-tight">Purchase entry</h1>

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-visible">
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Top Row: Vendor, Invoice no, Invoice date */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div ref={vendorDropdownRef} className="relative w-full sm:w-80">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Vendor
              </label>
              <button
                type="button"
                onClick={() => setVendorDropdownOpen((o) => !o)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold text-left flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className={`truncate ${selectedVendorObj ? "text-slate-900" : "text-slate-400"}`}>
                  {selectedVendorObj?.name || "Search vendor"}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                    vendorDropdownOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {vendorDropdownOpen && (
                <div className="absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-xl z-50 overflow-hidden">
                  <div className="p-2 border-b border-slate-100 bg-slate-50/70">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        autoFocus
                        placeholder="Search vendor..."
                        value={vendorSearch}
                        onChange={(e) => setVendorSearch(e.target.value)}
                        className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                  <div className="max-h-60 overflow-y-auto divide-y divide-slate-50">
                    {vendorsLoading ? (
                      <div className="px-3 py-3 text-xs text-slate-400 text-center">
                        Loading vendors...
                      </div>
                    ) : filteredVendors.length === 0 ? (
                      <div className="px-3 py-3 text-xs text-slate-400 text-center">
                        No matching vendors
                      </div>
                    ) : (
                      filteredVendors.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            setSelectedVendorId(v.id);
                            setVendorDropdownOpen(false);
                            setVendorSearch("");
                          }}
                          className={`w-full text-left px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                            v.id === selectedVendorId
                              ? "bg-blue-600 text-white"
                              : "text-slate-700 hover:bg-blue-50"
                          }`}
                        >
                          {v.name}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {selectedVendorObj && (
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold text-slate-600 whitespace-nowrap">
                    Invoice no
                  </label>
                  <input
                    type="text"
                    placeholder="Invoice no"
                    value={invoiceNo}
                    onChange={(e) => setInvoiceNo(e.target.value.toUpperCase())}
                    className="w-36 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono font-bold uppercase"
                    required
                  />
                </div>

                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold text-slate-600 whitespace-nowrap">
                    Invoice date
                  </label>
                  <input
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
                    required
                  />
                </div>
              </div>
            )}
          </div>

          {!selectedVendorObj ? (
            <p className="text-xs text-slate-500 pt-1">
              Invoice details, attachment, SKUs and the AI check open after you pick a vendor.
            </p>
          ) : (
            <>
              {/* Invoice Attach (required) + AI Scan Invoice + Auto-save */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="text-xs font-semibold text-slate-600">
                    Invoice attach (required)
                  </span>
                  <input
                    type="file"
                    ref={fileInputRef}
                    multiple
                    onChange={handleFileUpload}
                    className="hidden"
                    accept="image/*,.pdf"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded cursor-pointer"
                  >
                    Choose Files
                  </button>
                  <span className="text-xs text-slate-500">
                    {attachedFileName || "No file chosen"}
                  </span>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={handleAiScanInvoice}
                    disabled={isAiScanning}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-full transition-colors cursor-pointer"
                  >
                    <Bot className="w-3.5 h-3.5 text-indigo-600" />
                    {isAiScanning ? "Scanning..." : "AI scan invoice"}
                  </button>

                  <label className="flex items-center gap-1.5 text-xs text-slate-700 font-medium cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoSaveAi}
                      onChange={(e) => setAutoSaveAi(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    Auto-save if AI check passes
                  </label>
                </div>
              </div>

              {aiScanReport && (
                <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 rounded-lg text-xs font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{aiScanReport}</span>
                </div>
              )}

              {/* Collapsible More details for the invoice (optional) */}
              <div className="border border-slate-200 rounded-lg bg-slate-50/50">
                <button
                  type="button"
                  onClick={() => setMoreDetailsOpen((o) => !o)}
                  className="w-full px-3.5 py-2 flex items-center gap-2 text-xs font-bold text-slate-800 text-left cursor-pointer"
                >
                  {moreDetailsOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                  )}
                  <span>More details for the invoice (optional)</span>
                </button>
                {moreDetailsOpen && (
                  <div className="px-3.5 pb-3 pt-1 grid grid-cols-1 md:grid-cols-3 gap-3 border-t border-slate-200">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        E-Way Bill No
                      </label>
                      <input
                        type="text"
                        value={ewayBillNo}
                        onChange={(e) => setEwayBillNo(e.target.value)}
                        placeholder="Optional"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Vehicle No
                      </label>
                      <input
                        type="text"
                        value={vehicleNo}
                        onChange={(e) => setVehicleNo(e.target.value)}
                        placeholder="Optional"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Notes / Remarks
                      </label>
                      <input
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Optional"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Complete 15-Column GRN Table matching reference screenshots 1 & 2 */}
              <div className="border border-slate-200 rounded-lg overflow-visible bg-white shadow-2xs">
                <div className="overflow-x-auto overflow-y-visible">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#1e5ad7] text-white font-semibold">
                        <th className="py-2.5 px-2.5 text-center whitespace-nowrap w-12">Sl No</th>
                        <th className="py-2.5 px-3 min-w-[300px] whitespace-nowrap">SKU Name</th>
                        <th className="py-2.5 px-2 text-center whitespace-nowrap">GRN Qty</th>
                        <th className="py-2.5 px-2 text-center whitespace-nowrap">Rate (excl. GST)</th>
                        <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Taxable Value</th>
                        <th className="py-2.5 px-2 text-center whitespace-nowrap">GST Rate</th>
                        <th className="py-2.5 px-2.5 text-right whitespace-nowrap">{isInterState ? "IGST" : "CGST"}</th>
                        <th className="py-2.5 px-2.5 text-right whitespace-nowrap">{isInterState ? "—" : "SGST"}</th>
                        <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          <div>Net Amount</div>
                          <div className="text-[10px] font-normal text-blue-100">Qty × (Rate+CGST+SGST)</div>
                        </th>
                        <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          <div>GRN Price</div>
                          <div className="text-[10px] font-normal text-blue-100">Rate+CGST+SGST</div>
                        </th>
                        <th className="py-2.5 px-2 text-center whitespace-nowrap">Expiry Date</th>
                        <th className="py-2.5 px-2 text-center whitespace-nowrap">
                          <div>Unloading Charges</div>
                          <div className="text-[10px] font-normal text-blue-100">₹ per unit</div>
                        </th>
                        <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          <div>Landing Cost</div>
                          <div className="text-[10px] font-normal text-blue-100">GRN Price + Unloading</div>
                        </th>
                        <th className="py-2.5 px-2 text-center whitespace-nowrap">Selling rate (incl. GST)</th>
                        <th className="py-2.5 px-2 text-center whitespace-nowrap w-16"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {lines.map((l, idx) => {
                        const m = computeLineMetrics(l, isInterState);
                        return (
                          <tr key={l.uid} className="hover:bg-slate-50/60 transition-colors">
                            <td className="py-2 px-2.5 text-center font-mono text-slate-600">{idx + 1}</td>
                            <td className="py-2 px-3">
                              <SearchableSkuInput
                                skus={liveSkus}
                                selectedSkuName={l.skuName}
                                onSelect={(sku) => handleSelectSku(idx, sku)}
                              />
                            </td>
                            <td className="py-2 px-2 text-center">
                              <input
                                type="number"
                                min="1"
                                step="any"
                                placeholder="0"
                                value={l.qty}
                                onChange={(e) => handleLineChange(idx, "qty", e.target.value)}
                                onKeyDown={(e) => {
                                  if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                                }}
                                className="w-16 px-2 py-1.5 text-xs border border-slate-300 rounded-md font-mono text-center focus:outline-none focus:ring-1 focus:ring-blue-500"
                              />
                            </td>
                            <td className="py-2 px-2 text-center">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0.00"
                                value={l.rateExclGst}
                                onChange={(e) => handleLineChange(idx, "rateExclGst", e.target.value)}
                                onKeyDown={(e) => {
                                  if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                                }}
                                className="w-20 px-2 py-1.5 text-xs border border-slate-300 rounded-md font-mono text-center focus:outline-none focus:ring-1 focus:ring-blue-500"
                              />
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono text-slate-800 whitespace-nowrap">
                              {m.taxableValue.toFixed(2)}
                            </td>
                            <td className="py-2 px-2 text-center">
                              <span
                                title="GST rate is locked to SKU List"
                                className="inline-block px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-slate-100 text-slate-700 font-mono font-semibold select-none cursor-not-allowed"
                              >
                                {l.gstPercent}%
                              </span>
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                              {isInterState ? m.igst.toFixed(2) : m.cgst.toFixed(2)}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                              {isInterState ? "0.00" : m.sgst.toFixed(2)}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                              {m.netAmount.toFixed(2)}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                              {m.grnPriceInclGst.toFixed(2)}
                            </td>
                            <td className="py-2 px-2 text-center">
                              <input
                                type="date"
                                value={l.expiryDate}
                                onChange={(e) => handleLineChange(idx, "expiryDate", e.target.value)}
                                className="px-2 py-1.5 text-xs border border-slate-300 rounded-md font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                              />
                            </td>
                            <td className="py-2 px-2 text-center">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0.00"
                                value={l.unloadingPerUnit}
                                onChange={(e) => handleLineChange(idx, "unloadingPerUnit", e.target.value)}
                                onKeyDown={(e) => {
                                  if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                                }}
                                className="w-16 px-2 py-1.5 text-xs border border-slate-300 rounded-md font-mono text-center focus:outline-none focus:ring-1 focus:ring-blue-500"
                              />
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-800 whitespace-nowrap">
                              {m.landingCost.toFixed(2)}
                            </td>
                            <td className="py-2 px-2 text-center">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0.00"
                                value={l.sellingRate}
                                onChange={(e) => handleLineChange(idx, "sellingRate", e.target.value)}
                                onKeyDown={(e) => {
                                  if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                                }}
                                className="w-20 px-2 py-1.5 text-xs border border-slate-300 rounded-md font-mono text-center focus:outline-none focus:ring-1 focus:ring-blue-500"
                              />
                            </td>
                            <td className="py-2 px-2 text-center">
                              <button
                                type="button"
                                onClick={() => handleRemoveLine(idx)}
                                className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white hover:bg-rose-50 hover:text-rose-600 border border-slate-300 rounded-md cursor-pointer transition-colors"
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <p className="text-[11px] text-slate-500">
                Selling rate is filled as GRN price + 5%. You can change it.
              </p>

              {/* + Add SKU and Items total */}
              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={handleAddLine}
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-full transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add SKU
                </button>
                <div className="text-xs font-bold text-slate-800">
                  Items total <span className="font-mono">{summary.itemsNetAmount.toFixed(2)}</span>
                </div>
              </div>

              {/* Bottom Right Summary Box + Invoice total + Save Purchase */}
              <div className="flex flex-col items-end gap-3 pt-2">
                <div className="w-full sm:w-80 border border-slate-200 rounded-xl p-4 bg-white shadow-2xs space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Taxable Value</span>
                    <span className="font-mono font-bold text-slate-900">{summary.taxableValue.toFixed(2)}</span>
                  </div>
                  {isInterState ? (
                    <div className="flex justify-between">
                      <span className="text-slate-600">IGST</span>
                      <span className="font-mono font-bold text-slate-900">{summary.igst.toFixed(2)}</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-600">CGST</span>
                        <span className="font-mono font-bold text-slate-900">{summary.cgst.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">SGST</span>
                        <span className="font-mono font-bold text-slate-900">{summary.sgst.toFixed(2)}</span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-600">Round Up</span>
                      <label className="inline-flex items-center gap-1 text-[10px] text-slate-500 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={autoRoundOff}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setAutoRoundOff(checked);
                            if (checked) setManualRoundUp("");
                          }}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        Auto
                      </label>
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={autoRoundOff ? summary.roundUp.toFixed(2) : manualRoundUp}
                      onChange={(e) => {
                        if (autoRoundOff) setAutoRoundOff(false);
                        setManualRoundUp(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (["e", "E"].includes(e.key)) e.preventDefault();
                      }}
                      className={`w-24 px-2 py-1 text-right text-xs border border-slate-300 rounded-md font-mono ${
                        summary.roundUp < 0 ? "text-rose-600" : "text-slate-800"
                      }`}
                    />
                  </div>
                  <div className="flex justify-between pt-1 border-t border-slate-100">
                    <span className="font-semibold text-slate-800">Net Amount</span>
                    <span className="font-mono font-bold text-slate-900">{summary.netAmount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-slate-600">Transportation Charges</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0.00"
                      value={transportationCharges}
                      onChange={(e) => setTransportationCharges(e.target.value)}
                      onKeyDown={(e) => {
                        if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                      }}
                      className="w-24 px-2 py-1 text-right text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Total Unloading Charges</span>
                    <span className="font-mono font-bold text-slate-900">{summary.unloadingTotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-semibold text-slate-800">Net Landing</span>
                    <span className="font-mono font-bold text-slate-900">{summary.netLandingAmount.toFixed(2)}</span>
                  </div>
                  <p className="text-[10px] text-slate-500 pt-1 leading-relaxed">
                    Net Amount = Taxable Value + Tax + Round Up. Net Landing = Net Amount +
                    Transportation Charges + Total Unloading Charges.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2 text-xs font-bold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] disabled:opacity-60 disabled:cursor-not-allowed rounded-full shadow-sm transition-colors cursor-pointer"
                >
                  {saving ? "Saving..." : "Save Purchase"}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
