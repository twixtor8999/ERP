import { describe, it, expect, beforeEach, vi } from "vitest";
import { useAuthStore } from "@/stores/auth.store";
import { tokenStorage } from "@/lib/auth/token-storage";
import { apiClient } from "@/lib/api/client";
import {
  clearAllApiCaches,
  fetchCrmOrders,
  fetchRealtimeInventory,
  getCachedCrmOrders,
  getCachedRealtimeInventory,
  markInventoryWsEventNow,
  markOrdersWsEventNow,
} from "@/lib/api/apiService";

describe("Cache isolation, logout clearing, and stale response protection", () => {
  beforeEach(() => {
    clearAllApiCaches();
    tokenStorage.clear();
    useAuthStore.getState().logout();
    vi.restoreAllMocks();
  });

  it("clears cached inventory and orders on logout and branch switch", async () => {
    tokenStorage.setAccessToken("tok-a");
    useAuthStore.getState().setUser({
      id: "user-a",
      organization_id: "org-1",
      active_branch_id: "branch-1",
      role: "super_admin",
      email: "a@test.in",
    } as any);

    vi.spyOn(apiClient, "get").mockImplementation(async (url: string) => {
      if (url.includes("/inventory/realtime")) {
        return { data: [{ id: 1, variantId: "v1", name: "Item A", closing: 10, punchOrders: 0, available: 10, cost: 5 }] } as any;
      }
      return { data: [{ id: "ord-1", order_number: "ORD-1", status: "CONFIRMED" }] } as any;
    });

    await fetchRealtimeInventory();
    await fetchCrmOrders(250);
    expect(getCachedRealtimeInventory()).not.toBeNull();
    expect(getCachedCrmOrders()).not.toBeNull();

    // Branch switch -> caches must be invalidated
    useAuthStore.getState().setUser({
      id: "user-a",
      organization_id: "org-1",
      active_branch_id: "branch-2",
      role: "super_admin",
      email: "a@test.in",
    } as any);
    expect(getCachedRealtimeInventory()).toBeNull();
    expect(getCachedCrmOrders()).toBeNull();

    // Repopulate then logout -> User B must not see User A's data
    await fetchRealtimeInventory();
    expect(getCachedRealtimeInventory()).not.toBeNull();
    useAuthStore.getState().logout();
    expect(getCachedRealtimeInventory()).toBeNull();
    expect(getCachedCrmOrders()).toBeNull();
  });

  it("discards in-flight API responses that complete after logout", async () => {
    tokenStorage.setAccessToken("tok-a");
    useAuthStore.getState().setUser({
      id: "user-a",
      organization_id: "org-1",
      active_branch_id: "branch-1",
      role: "super_admin",
      email: "a@test.in",
    } as any);

    let resolveGet!: (val: any) => void;
    vi.spyOn(apiClient, "get").mockImplementation(
      () => new Promise((res) => { resolveGet = res; })
    );

    const pending = fetchRealtimeInventory();
    useAuthStore.getState().logout();
    resolveGet({ data: [{ id: 1, variantId: "v1", name: "Secret", closing: 99, punchOrders: 0, available: 99, cost: 5 }] });
    await pending;

    expect(getCachedRealtimeInventory()).toBeNull();
  });

  it("does not populate cache with HTTP response started before a newer WebSocket event", async () => {
    tokenStorage.setAccessToken("tok-a");
    useAuthStore.getState().setUser({
      id: "user-a",
      organization_id: "org-1",
      active_branch_id: "branch-1",
      role: "super_admin",
      email: "a@test.in",
    } as any);

    let resolveInv!: (val: any) => void;
    vi.spyOn(apiClient, "get").mockImplementation(
      () => new Promise((res) => { resolveInv = res; })
    );

    const pendingInv = fetchRealtimeInventory();
    await new Promise((r) => setTimeout(r, 10));
    markInventoryWsEventNow();
    resolveInv({ data: [{ id: 1, variantId: "v1", name: "Stale", closing: 5, punchOrders: 0, available: 5, cost: 5 }] });
    await pendingInv;
    expect(getCachedRealtimeInventory()).toBeNull();

    let resolveOrd!: (val: any) => void;
    vi.spyOn(apiClient, "get").mockImplementation(
      () => new Promise((res) => { resolveOrd = res; })
    );
    const pendingOrd = fetchCrmOrders(250);
    await new Promise((r) => setTimeout(r, 10));
    markOrdersWsEventNow();
    resolveOrd({ data: [{ id: "ord-old", order_number: "ORD-OLD" }] });
    await pendingOrd;
    expect(getCachedCrmOrders()).toBeNull();
  });
});
