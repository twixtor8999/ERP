import { Upload, X, FileText } from "lucide-react";
import { toast } from "sonner";
import { fileToCompressedDataUrl } from "@/lib/utilities/imageUpload";
import {
  VEHICLE_DOCUMENT_FIELDS,
  type VehicleDocumentKey,
  type VehicleDocuments,
  type VehicleOwnership,
  type VehicleRecord,
} from "../data/mockVehicles";

export type VehicleExtras = Pick<VehicleRecord, "ownership" | "accHolder" | "bankName" | "accNo" | "ifsc" | "upi">;

const MAX_PDF_BYTES = 1_000_000;

async function documentToDataUrl(file: File): Promise<string> {
  if (file.type === "application/pdf") {
    if (file.size > MAX_PDF_BYTES) throw new Error("PDF must be under 1 MB");
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Could not read the file"));
      reader.readAsDataURL(file);
    });
  }
  return fileToCompressedDataUrl(file, 1400, 0.8, 1_400_000);
}

interface Props {
  extras: VehicleExtras;
  onExtrasChange: (next: VehicleExtras) => void;
  docs: VehicleDocuments;
  onDocChange: (key: VehicleDocumentKey, value: string) => void;
  disabled?: boolean;
}

const labelCls = "block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5";
const inputCls =
  "w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500 focus:outline-none disabled:bg-slate-50";

/** Ownership type, owner bank account and document uploads — shared by New Vehicle and Edit Vehicle. */
export function VehicleOwnershipDocsFields({ extras, onExtrasChange, docs, onDocChange, disabled }: Props) {
  const set = (patch: Partial<VehicleExtras>) => onExtrasChange({ ...extras, ...patch });

  const handleFile = async (key: VehicleDocumentKey, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      onDocChange(key, await documentToDataUrl(file));
    } catch (err: any) {
      toast.error(err?.message || "Could not use this file");
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <label className={labelCls}>Vehicle ownership type</label>
        <div className="flex flex-wrap gap-2">
          {(["OWN", "RENT", "LEASE"] as VehicleOwnership[]).map((o) => (
            <button
              key={o}
              type="button"
              disabled={disabled}
              onClick={() => set({ ownership: o })}
              className={`px-4 py-1.5 rounded-lg text-xs font-bold border transition ${
                extras.ownership === o
                  ? "bg-[#0d1b4c] text-white border-[#0d1b4c]"
                  : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
              }`}
            >
              {o === "OWN" ? "Own" : o === "RENT" ? "Rent" : "Lease"}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className={labelCls}>Owner account details (shown on trip closing for credit rent)</label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input className={inputCls} disabled={disabled} placeholder="Account holder name" value={extras.accHolder || ""} onChange={(e) => set({ accHolder: e.target.value })} />
          <input className={inputCls} disabled={disabled} placeholder="Bank name" value={extras.bankName || ""} onChange={(e) => set({ bankName: e.target.value })} />
          <input
            className={`${inputCls} font-mono`}
            disabled={disabled}
            inputMode="numeric"
            placeholder="Account number"
            value={extras.accNo || ""}
            onChange={(e) => set({ accNo: e.target.value.replace(/\D/g, "").slice(0, 20) })}
          />
          <input
            className={`${inputCls} font-mono uppercase`}
            disabled={disabled}
            placeholder="IFSC (e.g. SBIN0001234)"
            value={extras.ifsc || ""}
            onChange={(e) => set({ ifsc: e.target.value.toUpperCase().replace(/\s/g, "").slice(0, 11) })}
          />
          <input className={`${inputCls} sm:col-span-2`} disabled={disabled} placeholder="UPI ID (optional)" value={extras.upi || ""} onChange={(e) => set({ upi: e.target.value.trim() })} />
        </div>
      </div>

      <div>
        <label className={labelCls}>Documents & photos (JPG / PNG / PDF)</label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {VEHICLE_DOCUMENT_FIELDS.map(({ key, label }) => {
            const val = docs[key];
            const isPdf = val?.startsWith("data:application/pdf");
            return (
              <div key={key} className="flex items-center gap-3 border border-slate-200 rounded-lg p-2.5 bg-white">
                {val ? (
                  isPdf ? (
                    <a href={val} target="_blank" rel="noreferrer" className="w-12 h-12 rounded-md border border-slate-300 flex items-center justify-center bg-slate-50" title="Open PDF">
                      <FileText className="w-5 h-5 text-rose-600" />
                    </a>
                  ) : (
                    <a href={val} target="_blank" rel="noreferrer" title="Open image">
                      <img src={val} alt={label} className="w-12 h-12 rounded-md object-cover border border-slate-300" />
                    </a>
                  )
                ) : (
                  <div className="w-12 h-12 rounded-md border border-dashed border-slate-300 bg-slate-50" />
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-slate-800">{label}</div>
                  <div className="flex items-center gap-2 mt-1">
                    <label className={`inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 text-[11px] font-semibold text-slate-700 ${disabled ? "opacity-50" : "cursor-pointer hover:bg-slate-50"}`}>
                      <Upload className="w-3 h-3" />
                      {val ? "Replace" : "Upload"}
                      <input type="file" accept="image/*,application/pdf" className="hidden" disabled={disabled} onChange={(e) => handleFile(key, e)} />
                    </label>
                    {val && !disabled && (
                      <button type="button" onClick={() => onDocChange(key, "")} className="inline-flex items-center gap-0.5 text-[11px] text-rose-600 hover:underline">
                        <X className="w-3 h-3" /> Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
