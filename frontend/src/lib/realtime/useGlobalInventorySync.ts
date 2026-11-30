import { useRef } from "react";
import { useAuthStore } from "@/stores/auth.store";
import { useRealtimeStream } from "@/lib/realtime/useRealtimeStream";
import {
  fetchRealtimeInventory,
  invalidateRealtimeInventoryCache,
  patchRealtimeInventoryCache,
} from "@/lib/api/apiService";

/**
 * Global background WebSocket inventory synchronizer.
 * Keeps cached inventory fresh across all screens and notifies mounted inventory views immediately.
 */
export function useGlobalInventorySync() {
  const user = useAuthStore((s) => s.user);
  const branchId = (user as any)?.active_branch_id || (user as any)?.branch_id || null;
  const lastBroadcastAtRef = useRef<number>(0);

  useRealtimeStream({
    branchId,
    enabled: Boolean(user),
    onReconnect: () => {
      invalidateRealtimeInventoryCache();
      void fetchRealtimeInventory()
        .then(() => {
          window.dispatchEvent(new CustomEvent("inventory_updated", { detail: { reconnected: true } }));
        })
        .catch(() => {});
    },
    onEvent: (ev) => {
      const t = (ev.type || ev.event_type || "").toUpperCase();
      if (
        !t.includes("INVENTORY") &&
        !t.includes("ORDER") &&
        !t.includes("POS_SALE") &&
        !t.includes("STOCK_TRANSFER")
      ) {
        return;
      }

      const items = ev.data?.items || ev.metadata?.items;
      const patched = Array.isArray(items) && items.length > 0 ? patchRealtimeInventoryCache(items) : false;
      if (!patched) {
        invalidateRealtimeInventoryCache();
      }

      // Avoid flooding mounted views if multiple events arrive within 150ms
      const now = Date.now();
      if (now - lastBroadcastAtRef.current < 150) {
        return;
      }
      lastBroadcastAtRef.current = now;
      window.dispatchEvent(new CustomEvent("inventory_updated", { detail: ev }));
    },
  });
}
