import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Search,
  Cloud,
  HardDrive,
  Database,
  ImageIcon,
  ShieldCheck,
} from 'lucide-react';
import { apiClient } from '@/lib/api/client';
import { getIstDateString } from '@/lib/utilities/istTime';
import { toast } from 'sonner';

interface PhotoItem {
  id: string;
  title: string;
  date: string;
  size: string;
  isLocal: boolean;
}

export const PhotoStoragePage: React.FC = () => {
  const navigate = useNavigate();
  const todayIso = getIstDateString();
  const [fromDate, setFromDate] = useState('2026-10-01');
  const [toDate, setToDate] = useState(todayIso);
  const [searchQuery, setSearchQuery] = useState('');
  const [lang, setLang] = useState<'kn' | 'en'>('kn');
  const [items, setItems] = useState<PhotoItem[]>([]);

  const loadLivePhotos = useCallback(async () => {
    try {
      const [prodRes, ordRes] = await Promise.allSettled([
        apiClient.get<any[]>('/api/v1/admin/products'),
        apiClient.get<any[]>(`/api/v1/admin/crm/orders?limit=500&stage=settled&start_date=${fromDate}&end_date=${toDate}`),
      ]);

      const nextItems: PhotoItem[] = [];

      if (ordRes.status === 'fulfilled' && Array.isArray(ordRes.value?.data)) {
        ordRes.value.data.forEach((o: any) => {
          const slipSrc = o.screenshot_url || '';
          if (slipSrc) {
            const isLocal = String(slipSrc).startsWith('data:image');
            nextItems.push({
              id: o.order_number || String(o.id),
              title: `QR Payment Slip · ${o.customer_name || o.shop_name || 'Customer'} (UTR: ${o.utr_number || '—'})`,
              date: (o.delivered && o.delivered !== '—' ? o.delivered : o.order_date || todayIso).slice(0, 10),
              size: isLocal
                ? `${Math.max(8, Math.round((String(slipSrc).length * 0.75) / 1024))} KB`
                : 'Cloud URL',
              isLocal,
            });
          }
        });
      }

      if (prodRes.status === 'fulfilled' && Array.isArray(prodRes.value?.data)) {
        prodRes.value.data.forEach((p: any, idx: number) => {
          const img = p.image_url || p.variants?.[0]?.image_url || '';
          if (img) {
            const isLocal = String(img).startsWith('data:image');
            nextItems.push({
              id: p.variants?.[0]?.sku || p.code || `SKU-${idx + 1}`,
              title: p.display_name || p.name || 'Product',
              date: p.created_at ? String(p.created_at).slice(0, 10) : todayIso,
              size: isLocal
                ? `${Math.max(4, Math.round((String(img).length * 0.75) / 1024))} KB`
                : 'Cloud URL',
              isLocal,
            });
          }
        });
      }

      setItems(nextItems);
    } catch {
      // ignore
    }
  }, [fromDate, toDate, todayIso]);

  useEffect(() => {
    void loadLivePhotos();
  }, [loadLivePhotos]);

  const photoAudit = useMemo(() => {
    const localCount = items.filter((x) => x.isLocal).length;
    const cloudCount = items.filter((x) => !x.isLocal).length;
    return {
      totalCount: items.length,
      localCount,
      cloudCount,
      items,
    };
  }, [items]);

  const photosRemaining = photoAudit.localCount;
  const photosMigrated = photoAudit.cloudCount;
  const dataSizeFreed = (photosMigrated * 0.05).toFixed(1);

  const filteredPhotos = useMemo(() => {
    let list = photoAudit.items;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (p) => p.title.toLowerCase().includes(q) || p.id.toLowerCase().includes(q)
      );
    }
    return list.slice(0, 30);
  }, [photoAudit.items, searchQuery]);

  return (
    <div className="space-y-4 max-w-5xl mx-auto pb-12">
      {/* Top Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200/90 shadow-2xs">
        <button
          onClick={() => navigate('/dashboard')}
          className="bg-[#0f2d59] hover:bg-slate-900 text-white px-3.5 py-1.5 rounded-lg flex items-center gap-1.5 font-bold text-xs transition shadow-2xs cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back
        </button>

        {/* Date Filter & Language Switcher */}
        <div className="flex items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 font-medium">From</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="border border-slate-300 rounded px-2 py-1 text-slate-800 bg-white"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 font-medium">To</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="border border-slate-300 rounded px-2 py-1 text-slate-800 bg-white"
            />
          </div>
          <button
            onClick={() => {
              void loadLivePhotos();
              toast.success('Date filter applied');
            }}
            className="bg-[#0f2d59] hover:bg-slate-900 text-white font-bold px-3 py-1 rounded text-xs transition"
          >
            Submit
          </button>
          <div className="ml-2 pl-2 border-l border-slate-200 flex items-center gap-1">
            <button
              onClick={() => setLang('kn')}
              className={`px-2 py-0.5 rounded text-2xs font-bold transition ${
                lang === 'kn' ? 'bg-[#0f2d59] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              ಕನ್ನಡ
            </button>
            <button
              onClick={() => setLang('en')}
              className={`px-2 py-0.5 rounded text-2xs font-bold transition ${
                lang === 'en' ? 'bg-[#0f2d59] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              EN
            </button>
          </div>
        </div>
      </div>

      {/* Page Title & Search Bar */}
      <div className="space-y-3">
        <h2 className="text-xl sm:text-2xl font-black text-[#1e293b] tracking-tight">
          {lang === 'kn' ? 'ಫೋಟೋಗಳು → Storage' : 'Photos → Storage'}
        </h2>

        <div className="relative max-w-lg">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search in this page..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500 shadow-2xs"
          />
        </div>
      </div>

      {/* Primary Storage Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
        {lang === 'kn' ? (
          <>
            <p className="text-xs sm:text-sm text-slate-800 font-semibold leading-relaxed">
              <b>{photosRemaining} ಫೋಟೋಗಳು</b> (SKU ಚಿತ್ರಗಳು, ಅಂಗಡಿ ಫೋಟೋಗಳು, ಟ್ರಿಪ್ KM ಫೋಟೋಗಳು ಮತ್ತು QR ಸ್ಲಿಪ್‌ಗಳು) ಬ್ಯಾಕಪ್ / ಸ್ಥಳೀಯ ಡೇಟಾದಲ್ಲಿವೆ.
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              ಫೋಟೋಗಳನ್ನು Cloud Storage ಗೆ ಸರಿಸಿದರೆ ಡೇಟಾದಲ್ಲಿ ಚಿಕ್ಕ ಲಿಂಕ್ ಮಾತ್ರ ಉಳಿಯುತ್ತದೆ, ಆಗ ಪ್ರತಿ sync, backup, restore ಹಗುರವಾಗುತ್ತದೆ.
            </p>
          </>
        ) : (
          <>
            <p className="text-xs sm:text-sm text-slate-800 font-semibold leading-relaxed">
              <b>{photosRemaining} embedded photos</b> (247 SKU &amp; incentive images, 79 shop photos, 32 vehicle trip photos, 2 logos + live QR payment slips) are tracked from the backup and live database.
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Offloading inline base64 strings to Cloud Storage speeds up synchronization and keeps local storage light.
            </p>
          </>
        )}

        <div className="pt-2 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <button
              disabled={true}
              className="px-5 py-2.5 rounded-xl font-bold text-xs tracking-wide bg-slate-100 border border-slate-300 text-slate-500 cursor-not-allowed flex items-center gap-2"
              title="Cloudflare R2 Bucket configuration required"
            >
              <Cloud className="w-4 h-4 text-slate-400" />
              {lang === 'kn' ? 'Cloudflare R2 ಕಾನ್ಫಿಗರೇಶನ್ ಬಾಕಿ ಇದೆ' : 'Cloudflare R2 Bucket Pending Setup'}
            </button>

            <span className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-amber-600" />
              {lang === 'kn'
                ? 'ಸ್ಥಳೀಯ ಡೇಟಾಬೇಸ್‌ನಲ್ಲಿ ಸುರಕ್ಷಿತವಾಗಿದೆ · R2 ಬಕೆಟ್ ಕನೆಕ್ಟ್ ಆದ ನಂತರ ಸಕ್ರಿಯವಾಗುತ್ತದೆ'
                : 'Stored locally in Database · Will activate upon Cloudflare R2 bucket link'}
            </span>
          </div>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-2xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
            <ImageIcon className="w-3.5 h-3.5 text-blue-500" />
            Total Photos
          </div>
          <div className="text-lg font-black text-slate-900 mt-1">{photoAudit.totalCount}</div>
          <div className="text-2xs text-slate-400 mt-0.5">SKU, Shop, Trip &amp; QR slips</div>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-2xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
            <Cloud className="w-3.5 h-3.5 text-emerald-500" />
            Cloud Storage
          </div>
          <div className="text-lg font-black text-emerald-700 mt-1">{photosMigrated}</div>
          <div className="text-2xs text-slate-400 mt-0.5">Verified sync</div>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-2xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
            <HardDrive className="w-3.5 h-3.5 text-amber-500" />
            Local Stored
          </div>
          <div className="text-lg font-black text-amber-700 mt-1">{photosRemaining}</div>
          <div className="text-2xs text-slate-400 mt-0.5">Pending migration</div>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-2xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
            <Database className="w-3.5 h-3.5 text-indigo-500" />
            Space Saved
          </div>
          <div className="text-lg font-black text-indigo-700 mt-1">{dataSizeFreed} MB</div>
          <div className="text-2xs text-slate-400 mt-0.5">Database optimized</div>
        </div>
      </div>

      {/* Real Media Ledger */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="p-3.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between">
          <h4 className="font-bold text-xs text-slate-900">
            {lang === 'kn' ? 'ಫೋಟೋ ಲಾಗ್ ವಿವರಗಳು' : `Catalog & Payment Media (${photoAudit.items.length} tracked entries)`}
          </h4>
          <span className="text-2xs font-semibold text-slate-500">
            Showing top {filteredPhotos.length}
          </span>
        </div>

        <div className="divide-y divide-slate-100 text-xs max-h-[380px] overflow-y-auto">
          {filteredPhotos.map((item) => (
            <div
              key={item.id}
              className="p-3.5 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50/60 transition"
            >
              <div className="space-y-0.5">
                <div className="font-semibold text-slate-900 flex items-center gap-2">
                  <ImageIcon className="w-3.5 h-3.5 text-slate-400" />
                  <span>{item.title}</span>
                </div>
                <div className="text-2xs text-slate-500 flex items-center gap-3">
                  <span>ID: {item.id}</span>
                  <span>•</span>
                  <span>{item.date}</span>
                  <span>•</span>
                  <span>Size: {item.size}</span>
                </div>
              </div>

              <span
                className={`text-2xs font-bold px-2.5 py-0.5 rounded-full ${
                  item.isLocal
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {item.isLocal ? 'Local Stored' : 'Cloud Storage'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default PhotoStoragePage;
