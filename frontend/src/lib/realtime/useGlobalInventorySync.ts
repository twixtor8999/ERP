import { useEffect, useRef } from "react";
import { useAuthStore } from "@/stores/auth.store";
import { useRealtimeStore } from "@/stores/realtime.store";
import { useRealtimeStream } from "@/lib/realtime/useRealtimeStream";
import { queryClient } from "@/app/query-client";
import {
  fetchCrmOrders,
  fetchRealtimeInventory,
  invalidateCrmOrdersCache,
  invalidateRealtimeInventoryCache,
  markInventoryWsEventNow,
  markOrdersWsEventNow,
  patchRealtimeInventoryCache,
} from "@/lib/api/apiService";

/**
 * Global background WebSocket synchronizer for Inventory, Orders, and Dashboard analytics.
 * Single shared WebSocket connection per authenticated AppLayout session.
 */
export function useGlobalInventorySync() {
  const user = useAuthStore((s) => s.user);
  const branchId = (user as any)?.active_branch_id || (user as any)?.branch_id || null;
  const lastInvBroadcastAtRef = useRef<number>(0);
  const lastOrdBroadcastAtRef = useRef<number>(0);
  const pushEvent = useRealtimeStore((s) => s.pushEvent);
  const setStatus = useRealtimeStore((s) => s.setStatus);

  const { status } = useRealtimeStream({
    branchId,
    enabled: Boolean(user),
    onReconnect: () => {
      invalidateRealtimeInventoryCache();
      invalidateCrmOrdersCache();
      void queryClient.invalidateQueries({ queryKey: ["analytics-overview"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics-branch-comparison"] });
      void queryClient.invalidateQueries({ queryKey: ["payments-summary"] });
      void fetchRealtimeInventory()
        .then(() => {
          window.dispatchEvent(new CustomEvent("inventory_updated", { detail: { reconnected: true } }));
        })
        .catch(() => {});
      void fetchCrmOrders(5000)
        .then(() => {
          window.dispatchEvent(new CustomEvent("orders_updated", { detail: { reconnected: true } }));
        })
        .catch(() => {});
    },
    onEvent: (ev) => {
      pushEvent(ev);
      const t = (ev.type || ev.event_type || "").toUpperCase();
      const isOrderEvent = t.includes("ORDER");
      const isPaymentEvent = t.includes("PAYMENT") || t.includes("POS_SALE") || isOrderEvent;
      const isInventoryEvent =
        t.includes("INVENTORY") ||
        t.includes("POS_SALE") ||
        t.includes("STOCK_TRANSFER") ||
        isOrderEvent;

      if (isInventoryEvent) {
        markInventoryWsEventNow();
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
        markOrdersWsEventNow();
        invalidateCrmOrdersCache();
        const now = Date.now();
        if (now - lastOrdBroadcastAtRef.current >= 150) {
          lastOrdBroadcastAtRef.current = now;
          window.dispatchEvent(new CustomEvent("orders_updated", { detail: ev }));
        }
        if (typeof window !== "undefined" && !window.location.pathname.includes("/orders")) {
          void fetchCrmOrders(5000).catch(() => {});
        }
      }

      if (isPaymentEvent || isInventoryEvent) {
        void queryClient.invalidateQueries({ queryKey: ["analytics-overview"] });
        void queryClient.invalidateQueries({ queryKey: ["analytics-branch-comparison"] });
        void queryClient.invalidateQueries({ queryKey: ["payments-summary"] });
        void queryClient.invalidateQueries({ queryKey: ["notifications-alerts"] });
      }
    },
  });

  useEffect(() => {
    setStatus(status);
  }, [status, setStatus]);
}
