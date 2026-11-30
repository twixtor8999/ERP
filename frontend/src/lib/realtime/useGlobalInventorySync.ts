import { useRef } from "react";
import { useAuthStore } from "@/stores/auth.store";
import { useRealtimeStream } from "@/lib/realtime/useRealtimeStream";
import {
  fetchCrmOrders,
  fetchRealtimeInventory,
  invalidateCrmOrdersCache,
  invalidateRealtimeInventoryCache,
  patchRealtimeInventoryCache,
} from "@/lib/api/apiService";

/**
 * Global background WebSocket synchronizer for Inventory and Orders.
 * Keeps cached inventory & order queues fresh across all screens and notifies mounted views immediately.
 */
export function useGlobalInventorySync() {
  const user = useAuthStore((s) => s.user);
  const branchId = (user as any)?.active_branch_id || (user as any)?.branch_id || null;
  const lastInvBroadcastAtRef = useRef<number>(0);
  const lastOrdBroadcastAtRef = useRef<number>(0);

  useRealtimeStream({
    branchId,
    enabled: Boolean(user),
    onReconnect: () => {
      invalidateRealtimeInventoryCache();
      invalidateCrmOrdersCache();
      void fetchRealtimeInventory()
        .then(() => {
          window.dispatchEvent(new CustomEvent("inventory_updated", { detail: { reconnected: true } }));
        })
        .catch(() => {});
      void fetchCrmOrders(250)
        .then(() => {
          window.dispatchEvent(new CustomEvent("orders_updated", { detail: { reconnected: true } }));
        })
        .catch(() => {});
    },
    onEvent: (ev) => {
      const t = (ev.type || ev.event_type || "").toUpperCase();
      const isOrderEvent = t.includes("ORDER");
      const isInventoryEvent =
        t.includes("INVENTORY") ||
        t.includes("POS_SALE") ||
        t.includes("STOCK_TRANSFER") ||
        isOrderEvent;

      if (isInventoryEvent) {
        const items = ev.data?.items || ev.metadata?.items;
        const patched = Array.isArray(items) && items.length > 0 ? patchRealtimeInventoryCache(items) : false;
        if (!patched) {
          invalidateRealtimeInventoryCache();
        }
        const now = Date.now();
        if (now - lastInvBroadcastAtRef.current >= 150) {
          lastInvBroadcastAtRef.current = now;
          window.dispatchEvent(new CustomEvent("inventory_updated", { detail: ev }));
        }
      }

      if (isOrderEvent) {
        invalidateCrmOrdersCache();
        const now = Date.now();
        if (now - lastOrdBroadcastAtRef.current >= 150) {
          lastOrdBroadcastAtRef.current = now;
          window.dispatchEvent(new CustomEvent("orders_updated", { detail: ev }));
        }
        if (typeof window !== "undefined" && !window.location.pathname.includes("/orders")) {
          void fetchCrmOrders(250).catch(() => {});
        }
      }
    },
  });
}
