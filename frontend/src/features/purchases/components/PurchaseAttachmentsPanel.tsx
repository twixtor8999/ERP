import { useEffect, useState } from "react";
import { FileText, Paperclip, Upload, X, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { fileToDocumentDataUrl } from "@/lib/utilities/imageUpload";
import {
  fetchPurchaseAttachments,
  savePurchaseAttachments,
  type PurchaseAttachment,
} from "../data/mockPurchases";

const MAX_FILES = 5;

/** Open a data-URI file in a new tab (browsers block direct navigation to data: URLs). */
function openDataUri(file: PurchaseAttachment) {
  const [meta = "", b64 = ""] = file.data.split(",");
  const mime = meta.match(/^data:([^;]+)/)?.[1] || "application/octet-stream";
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

interface Props {
  purchaseKey: string; // backend id or invoice number
  legacyFileName?: string; // older purchases stored only the file name
  canEdit?: boolean;
}

/** Vendor invoice preview for Purchase View, with attach / replace / remove. */
export function PurchaseAttachmentsPanel({ purchaseKey, legacyFileName, canEdit = true }: Props) {
  const [files, setFiles] = useState<PurchaseAttachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchPurchaseAttachments(purchaseKey)
      .then((f) => {
        if (!cancelled) setFiles(f);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [purchaseKey]);

  const persist = async (next: PurchaseAttachment[]) => {
    setSaving(true);
    try {
      await savePurchaseAttachments(purchaseKey, next);
      setFiles(next);
      setActive(Math.max(0, Math.min(active, next.length - 1)));
      toast.success("Vendor invoice attachments saved");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not save the attachment");
    } finally {
      setSaving(false);
    }
  };

  const handleAdd = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = "";
    if (picked.length === 0) return;
    if (files.length + picked.length > MAX_FILES) {
      toast.error(`You can attach up to ${MAX_FILES} files`);
      return;
    }
    try {
      const read = await Promise.all(picked.map(async (f) => ({ name: f.name, data: await fileToDocumentDataUrl(f) })));
      await persist([...files, ...read]);
    } catch (err: any) {
      toast.error(err?.message || "Could not read the file");
    }
  };

  const current = files[active];
  const isPdf = current?.data.startsWith("data:application/pdf");

  return (
    <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-slate-800">
          <Paperclip className="w-4 h-4 text-blue-600" />
          <span className="text-sm font-bold">Vendor invoice</span>
          {files.length > 0 && <span className="text-xs text-slate-500">({files.length})</span>}
        </div>
        {canEdit && (
          <label className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-slate-300 bg-white text-slate-700 ${saving ? "opacity-60" : "cursor-pointer hover:bg-slate-50"}`}>
            <Upload className="w-3.5 h-3.5" />
            {saving ? "Saving..." : files.length ? "Add file" : "Attach invoice"}
            <input type="file" multiple accept="image/*,application/pdf" className="hidden" disabled={saving} onChange={handleAdd} />
          </label>
        )}
      </div>

      {loading ? (
        <p className="text-xs text-slate-400">Loading attachment…</p>
      ) : files.length === 0 ? (
        <p className="text-xs text-slate-500">
          {legacyFileName
            ? `"${legacyFileName}" was recorded by name only (file not stored). Attach the invoice again to view it here.`
            : "No vendor invoice attached."}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {files.map((f, i) => (
              <div
                key={`${f.name}-${i}`}
                className={`flex items-center gap-1 pl-2 pr-1 py-1 rounded-md border text-xs ${i === active ? "border-blue-500 bg-blue-50 text-blue-800" : "border-slate-200 text-slate-700"}`}
              >
                <button type="button" className="flex items-center gap-1 max-w-[180px] truncate" onClick={() => setActive(i)} title={f.name}>
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{f.name}</span>
                </button>
                <button type="button" className="p-0.5 text-slate-400 hover:text-blue-700" onClick={() => openDataUri(f)} title="Open in new tab">
                  <ExternalLink className="w-3 h-3" />
                </button>
                {canEdit && (
                  <button
                    type="button"
                    className="p-0.5 text-slate-400 hover:text-rose-600"
                    disabled={saving}
                    onClick={() => {
                      if (confirm(`Remove ${f.name}?`)) void persist(files.filter((_, j) => j !== i));
                    }}
                    title="Remove"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
          {current &&
            (isPdf ? (
              <iframe title={current.name} src={current.data} className="w-full h-[520px] rounded-lg border border-slate-200 bg-slate-50" />
            ) : (
              <img src={current.data} alt={current.name} className="max-h-[520px] w-auto mx-auto rounded-lg border border-slate-200 bg-slate-50 object-contain" />
            ))}
        </>
      )}
    </div>
  );
}
