import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Plus, UserPlus, Eye, Check, Pencil } from "lucide-react";
import { apiClient } from "@/lib/api/client";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/auth.store";
import { hasActionPermission } from "@/lib/permissions/screenAccess";
import { CUSTOMER_ACTION_CODES } from "@/features/roles/constants";
import { WholesaleVillageCustomersDetailView } from "./WholesaleVillageCustomersDetailView";
import { fetchEmployees, type ApiEmployee } from "@/lib/api/apiService";
import {
  getStoredRoutes,
  saveStoredRoutes,
  getStoredCustomers,
  saveStoredCustomers,
  loadCustomersFromApi,
  type RouteRecord,
  type CustomerRecord,
} from "../data/mockCustomers";

const DAYS_OF_WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function buildRoutesFromCustomers(
  custList: CustomerRecord[],
  existingRoutes: RouteRecord[]
): RouteRecord[] {
  const existingMap = new Map(
    existingRoutes.map((r) => [r.name.trim().toLowerCase(), r])
  );
  const routeMap = new Map<
    string,
    {
      name: string;
      beatDays: Set<string>;
      villages: Map<string, { name: string; key: string; customerCount: number }>;
      totalCustomers: number;
    }
  >();

  for (const r of existingRoutes) {
    const key = r.name.trim().toLowerCase();
    const vMap = new Map<string, { name: string; key: string; customerCount: number }>();
    for (const v of r.villages || []) {
      vMap.set(v.name.trim().toLowerCase(), {
        name: v.name,
        key: v.key || "Nil",
        customerCount: 0,
      });
    }
    routeMap.set(key, {
      name: r.name,
      beatDays: new Set(r.beatDays || []),
      villages: vMap,
      totalCustomers: 0,
    });
  }

  for (const c of custList) {
    const rName = (c.route || "General").trim() || "General";
    const rKey = rName.toLowerCase();
    const vName = (c.village || "General").trim() || "General";
    const vKey = vName.toLowerCase();

    let rEntry = routeMap.get(rKey);
    if (!rEntry) {
      rEntry = {
        name: rName,
        beatDays: new Set<string>(),
        villages: new Map(),
        totalCustomers: 0,
      };
      routeMap.set(rKey, rEntry);
    }
    if (c.beat) {
      c.beat
        .split(",")
        .map((d) => d.trim().slice(0, 3))
        .filter(Boolean)
        .forEach((d) => rEntry!.beatDays.add(d));
    }
    rEntry.totalCustomers += 1;

    const existingVil = rEntry.villages.get(vKey);
    if (existingVil) {
      existingVil.customerCount += 1;
      if ((!existingVil.key || existingVil.key === "Nil") && c.villageKey && c.villageKey !== "Nil") {
        existingVil.key = c.villageKey;
      }
    } else {
      rEntry.villages.set(vKey, {
        name: vName,
        key: c.villageKey || "Nil",
        customerCount: 1,
      });
    }
  }

  return Array.from(routeMap.values())
    .map((r) => {
      const prev = existingMap.get(r.name.toLowerCase());
      const villages = Array.from(r.villages.values()).sort((a, b) =>
        a.name.localeCompare(b.name)
      );
      return {
        name: r.name,
        beatDays:
          prev?.beatDays?.length
            ? prev.beatDays
            : r.beatDays.size > 0
            ? Array.from(r.beatDays)
            : ["Mon"],
        crmName: prev?.crmName || "Unassigned",
        villages,
        totalCustomers: r.totalCustomers,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function WholesaleRoutePlannerView() {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canManageRoutes = hasActionPermission(currentUser, CUSTOMER_ACTION_CODES.MANAGE_ROUTES);
  const [customers, setCustomers] = useState<CustomerRecord[]>(() => getStoredCustomers());
  const [routes, setRoutes] = useState<RouteRecord[]>(() => {
    const storedCust = getStoredCustomers();
    const storedRoutes = getStoredRoutes();
    return storedCust.length > 0
      ? buildRoutesFromCustomers(storedCust, storedRoutes)
      : storedRoutes;
  });

  const [activeTab, setActiveTab] = useState<"route" | "villageKey">("route");
  const [selectedRouteForVk, setSelectedRouteForVk] = useState<string>(routes[0]?.name || "");

  // Separate Sub-page Navigation (0 overlay modals)
  const [subPage, setSubPage] = useState<"list" | "newRoute" | "assignCrm">("list");
  const [newRouteName, setNewRouteName] = useState("");
  const [newRouteDays, setNewRouteDays] = useState<string[]>(["Mon", "Thu"]);

  const [assignRoute, setAssignRoute] = useState(routes[0]?.name || "");
  const [assignCrm, setAssignCrm] = useState("");
  const [assignDays, setAssignDays] = useState<string[]>(["Mon", "Thu"]);
  const [staffOptions, setStaffOptions] = useState<ApiEmployee[]>([]);

  useEffect(() => {
    let active = true;
    fetchEmployees()
      .then((emps) => {
        if (!active || !Array.isArray(emps)) return;
        setStaffOptions(emps);
        if (emps.length > 0) {
          setAssignCrm((cur) => cur || emps[0]!.full_name || "");
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    loadCustomersFromApi()
      .then((liveCust) => {
        if (!active || !Array.isArray(liveCust)) return;
        setCustomers(liveCust);
        saveStoredCustomers(liveCust);
        setRoutes((prevRoutes) => {
          const next = buildRoutesFromCustomers(liveCust, prevRoutes);
          saveStoredRoutes(next);
          setSelectedRouteForVk((cur) => cur || next[0]?.name || "");
          setAssignRoute((cur) => cur || next[0]?.name || "");
          return next;
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const [villageModal, setVillageModal] = useState<{
    routeName: string;
    villageName: string;
    list: CustomerRecord[];
  } | null>(null);

  // Update beat day of a route
  const handleBeatDayChange = (routeName: string, day: string) => {
    const updated = routes.map((r) => {
      if (r.name === routeName) {
        return { ...r, beatDays: [day] };
      }
      return r;
    });
    setRoutes(updated);
    saveStoredRoutes(updated);
    toast.success(`Beat day updated for route ${routeName}`);
  };

  const reloadRoutesFromServer = async () => {
    const liveCust = await loadCustomersFromApi();
    setCustomers(liveCust);
    saveStoredCustomers(liveCust);
    const next = buildRoutesFromCustomers(liveCust, []);
    setRoutes(next);
    saveStoredRoutes(next);
    return next;
  };

  // Update village key: saved on the server; keys are V1..VN (N = villages on the route) and unique per route
  const handleVillageKeyChange = async (routeName: string, villageName: string, newKey: string) => {
    const route = routes.find((r) => r.name === routeName);
    if (!route) return;
    const clash = newKey && route.villages.find((v) => v.name !== villageName && v.key === newKey);
    if (clash) {
      toast.error(`${newKey} is already given to ${clash.name} on this route`);
      return;
    }
    const villages = route.villages.map((v) => (v.name === villageName ? { ...v, key: newKey || "Nil" } : v));
    const keys = Object.fromEntries(villages.filter((v) => v.key && v.key !== "Nil").map((v) => [v.name, v.key]));
    try {
      await apiClient.put("/api/v1/admin/customers/routes/village-keys", { route: routeName, keys });
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not save the village key");
      return;
    }
    const updated = routes.map((r) => (r.name === routeName ? { ...r, villages } : r));
    setRoutes(updated);
    saveStoredRoutes(updated);
    toast.success(`Key updated for village ${villageName} → ${newKey || "Nil"}`);
  };

  // Move an entire village (and all its customers) to another route
  const handleMoveVillageRoute = async (oldRoute: string, villageName: string) => {
    const newRoute = window.prompt(`Move village "${villageName}" from "${oldRoute}" to route:`, oldRoute)?.trim();
    if (!newRoute || newRoute.toLowerCase() === oldRoute.toLowerCase()) return;
    try {
      const res = await apiClient.post("/api/v1/admin/customers/routes/move-village", {
        old_route: oldRoute,
        village: villageName,
        new_route: newRoute,
      });
      await reloadRoutesFromServer();
      toast.success(`Moved ${villageName} to ${newRoute} (${res.data?.customers_updated ?? 0} customers updated)`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not move village route");
    }
  };

  // Correct a wrong route name on all existing customers of that route
  const handleRenameRoute = async (oldName: string) => {
    const newName = window.prompt(`Rename route "${oldName}" to:`, oldName)?.trim();
    if (!newName || newName === oldName) return;
    try {
      const res = await apiClient.post("/api/v1/admin/customers/routes/rename", { old_name: oldName, new_name: newName });
      await reloadRoutesFromServer();
      setSelectedRouteForVk((cur) => (cur === oldName ? newName : cur));
      toast.success(`Route renamed to ${newName} (${res.data?.customers_updated ?? 0} customers updated)`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not rename the route");
    }
  };

  // Create new route
  const handleSaveNewRoute = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRouteName.trim()) {
      toast.error("Please enter a route name");
      return;
    }

    if (routes.some((r) => r.name.toLowerCase() === newRouteName.trim().toLowerCase())) {
      toast.error("A route with this name already exists");
      return;
    }

    const created: RouteRecord = {
      name: newRouteName.trim(),
      beatDays: newRouteDays.length ? newRouteDays : ["Mon"],
      crmName: assignCrm || staffOptions[0]?.full_name || "Unassigned",
      villages: [
        { name: `${newRouteName.trim()} Main`, key: "V1", customerCount: 0 },
        { name: `${newRouteName.trim()} Rural`, key: "V2", customerCount: 0 },
      ],
      totalCustomers: 0,
    };

    const updated = [created, ...routes];
    setRoutes(updated);
    saveStoredRoutes(updated);
    setSubPage("list");
    setNewRouteName("");
    window.dispatchEvent(new Event("routes_updated"));
    toast.success(`Route "${created.name}" created!`);
  };

  // Assign CRM
  const handleSaveAssignCrm = (e: React.FormEvent) => {
    e.preventDefault();
    const updated = routes.map((r) => {
      if (r.name === assignRoute) {
        return {
          ...r,
          crmName: assignCrm,
          beatDays: assignDays.length ? assignDays : r.beatDays,
        };
      }
      return r;
    });
    setRoutes(updated);
    saveStoredRoutes(updated);
    // Also update telecaller in customers matching this route
    try {
      const updatedCustomers = customers.map((c) => {
        if (c.route.toLowerCase() === assignRoute.toLowerCase()) {
          return { ...c, telecaller: assignCrm, staffAssigned: assignCrm };
        }
        return c;
      });
      setCustomers(updatedCustomers);
      saveStoredCustomers(updatedCustomers);
      window.dispatchEvent(new Event("routes_updated"));
      window.dispatchEvent(new Event("customers_updated"));
    } catch {}

    setSubPage("list");
    toast.success(`CRM ${assignCrm} assigned to ${assignRoute}`);
  };

  // View village customers
  const handleOpenVillageCustomers = (routeName: string, villageName: string) => {
    const list = customers.filter(
      (c) =>
        c.route.toLowerCase() === routeName.toLowerCase() ||
        c.village.toLowerCase() === villageName.toLowerCase()
    );
    setVillageModal({ routeName, villageName, list });
  };

  const handleDeleteFromVillageModal = (id: number, name: string) => {
    if (confirm(`Delete customer "${name}"?`)) {
      const updated = customers.filter((c) => c.id !== id);
      setCustomers(updated);
      saveStoredCustomers(updated);
      if (villageModal) {
        setVillageModal({
          ...villageModal,
          list: villageModal.list.filter((c) => c.id !== id),
        });
      }
      toast.success(`Customer "${name}" deleted`);
    }
  };

  const totalAllCustomers = routes.reduce((acc, r) => acc + r.totalCustomers, 0);

  // Selected route for Village Key tab
  const curVkRoute = routes.find((r) => r.name === selectedRouteForVk) || routes[0];

  // Dedicated 2nd Page: Return full village customers page matching client website
  if (villageModal) {
    return (
      <WholesaleVillageCustomersDetailView
        routeName={villageModal.routeName}
        villageName={villageModal.villageName}
        customers={villageModal.list}
        onBack={() => setVillageModal(null)}
        onDeleteCustomer={handleDeleteFromVillageModal}
      />
    );
  }

  // Dedicated 2nd Page: New Route (0 overlay modals)
  if (subPage === "newRoute") {
    return (
      <div className="p-4 md:p-6 space-y-5 max-w-4xl mx-auto font-sans antialiased text-slate-800 animate-in fade-in duration-150">
        <div className="flex items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <button
            type="button"
            onClick={() => setSubPage("list")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-md transition-colors shadow-sm cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Route Planner
          </button>
          <span className="text-xs text-slate-500 font-medium">Customer / Route Planner / New Route</span>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-5">
          <div>
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">Create New Route</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Define a wholesale delivery route and assign default scheduled beat delivery days.
            </p>
          </div>

          <form onSubmit={handleSaveNewRoute} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Route Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                placeholder="e.g. Muddebihal South"
                value={newRouteName}
                onChange={(e) => setNewRouteName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                Beat Day(s)
              </label>
              <div className="flex flex-wrap gap-2">
                {DAYS_OF_WEEK.map((d) => {
                  const isChecked = newRouteDays.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setNewRouteDays((prev) =>
                          isChecked ? prev.filter((x) => x !== d) : [...prev, d]
                        );
                      }}
                      className={`px-3 py-1.5 text-xs font-bold rounded-md border transition-colors flex items-center gap-1 cursor-pointer ${
                        isChecked
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {isChecked && <Check className="w-3 h-3" />}
                      {d}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 flex items-center justify-end gap-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSubPage("list")}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm cursor-pointer"
              >
                Save Route
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Dedicated 2nd Page: Assign CRM to Route (0 overlay modals)
  if (subPage === "assignCrm") {
    return (
      <div className="p-4 md:p-6 space-y-5 max-w-4xl mx-auto font-sans antialiased text-slate-800 animate-in fade-in duration-150">
        <div className="flex items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <button
            type="button"
            onClick={() => setSubPage("list")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-md transition-colors shadow-sm cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Route Planner
          </button>
          <span className="text-xs text-slate-500 font-medium">Customer / Route Planner / Assign CRM</span>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-5">
          <div>
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">Assign CRM to Route</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Map a CRM telecaller executive and calling beat schedule to a specific wholesale route.
            </p>
          </div>

          <form onSubmit={handleSaveAssignCrm} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Select Route
              </label>
              <select
                value={assignRoute}
                onChange={(e) => setAssignRoute(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
              >
                {routes.map((r) => (
                  <option key={r.name} value={r.name}>
                    {r.name} ({r.totalCustomers} customers)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                CRM Executive
              </label>
              <select
                value={assignCrm}
                onChange={(e) => setAssignCrm(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
              >
                {staffOptions.length === 0 ? (
                  <option value="">Select staff...</option>
                ) : (
                  staffOptions.map((emp) => (
                    <option key={emp.id} value={emp.full_name}>
                      {emp.full_name}{emp.role ? ` (${emp.role})` : ""}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                Beat Day(s)
              </label>
              <div className="flex flex-wrap gap-2">
                {DAYS_OF_WEEK.map((d) => {
                  const isChecked = assignDays.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setAssignDays((prev) =>
                          isChecked ? prev.filter((x) => x !== d) : [...prev, d]
                        );
                      }}
                      className={`px-3 py-1.5 text-xs font-bold rounded-md border transition-colors flex items-center gap-1 cursor-pointer ${
                        isChecked
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {isChecked && <Check className="w-3 h-3" />}
                      {d}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 flex items-center justify-end gap-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSubPage("list")}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm cursor-pointer"
              >
                Save Assignment
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1600px] mx-auto">
      {/* Top Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-md transition-colors shadow-sm"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">Route planner</h1>
            <p className="text-xs text-slate-500">
              Route names, each customer's route, and invoiced orders grouped by route for trip planning
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        {canManageRoutes && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubPage("newRoute")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Route
          </button>

          <button
            type="button"
            onClick={() => setSubPage("assignCrm")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg shadow-sm transition-colors cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5 text-slate-500" />
            Assign CRM
          </button>
        </div>
        )}
      </div>

      {/* Sub Tabs: Route / Village Key */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit border border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab("route")}
          className={`px-4 py-1.5 text-xs font-bold rounded-md transition-colors ${
            activeTab === "route"
              ? "bg-[#0d1b4c] text-white shadow-sm"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-200"
          }`}
        >
          Route
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("villageKey")}
          className={`px-4 py-1.5 text-xs font-bold rounded-md transition-colors ${
            activeTab === "villageKey"
              ? "bg-[#0d1b4c] text-white shadow-sm"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-200"
          }`}
        >
          Village Key
        </button>
      </div>

      {/* Tab 1: Route Grouped Table */}
      {activeTab === "route" && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 shadow-2xs">
                <tr className="bg-[#2563eb] text-white font-bold text-[11px] tracking-wide uppercase whitespace-nowrap">
                  <th className="py-2.5 px-3 border-r border-blue-400/40 text-center w-12">Sl No</th>
                  <th className="py-2.5 px-3 border-r border-blue-400/40 w-36">Beat Day</th>
                  <th className="py-2.5 px-4 border-r border-blue-400/40 min-w-[200px]">Route Name</th>
                  <th className="py-2.5 px-4 border-r border-blue-400/40 min-w-[180px]">Village Name</th>
                  <th className="py-2.5 px-3 border-r border-blue-400/40 w-28">Village Key</th>
                  <th className="py-2.5 px-3 border-r border-blue-400/40 text-center w-32">
                    No of Customers
                  </th>
                  <th className="py-2.5 px-3 text-center w-28">Customers</th>
                </tr>
              </thead>
              <tbody className="text-slate-700 divide-y divide-slate-200">
                {routes.map((r, rIdx) => {
                  const rowSpan = Math.max(r.villages.length, 1);
                  return r.villages.map((v, vIdx) => (
                    <tr
                      key={`${r.name}-${v.name}`}
                      className="hover:bg-slate-50/80 transition-colors border-t border-slate-100"
                    >
                      {/* Sl No (spans all villages of route) */}
                      {vIdx === 0 && (
                        <td
                          rowSpan={rowSpan}
                          className="py-2.5 px-3 text-center text-slate-500 font-bold border-r border-slate-200 bg-slate-50/40 align-middle"
                        >
                          {rIdx + 1}
                        </td>
                      )}

                      {/* Beat Day (spans all villages of route) */}
                      {vIdx === 0 && (
                        <td
                          rowSpan={rowSpan}
                          className="py-2.5 px-3 border-r border-slate-200 bg-slate-50/40 align-middle"
                        >
                          <select
                            value={r.beatDays.join(", ")}
                            onChange={(e) => handleBeatDayChange(r.name, e.target.value)}
                            className="w-full text-xs bg-white text-slate-800 font-medium rounded px-2 py-1 border border-slate-300 focus:outline-none focus:ring-1 focus:ring-blue-500 shadow-sm"
                          >
                            <option value="Mon, Thu">Mon, Thu</option>
                            <option value="Tue, Fri">Tue, Fri</option>
                            <option value="Wed, Sat">Wed, Sat</option>
                            <option value="Mon">Mon</option>
                            <option value="Tue">Tue</option>
                            <option value="Wed">Wed</option>
                            <option value="Thu">Thu</option>
                            <option value="Fri">Fri</option>
                            <option value="Sat">Sat</option>
                          </select>
                        </td>
                      )}

                      {/* Route Name + Count (spans all villages of route) */}
                      {vIdx === 0 && (
                        <td
                          rowSpan={rowSpan}
                          className="py-2.5 px-4 border-r border-slate-200 bg-slate-50/40 align-middle"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-slate-900 text-sm">{r.name}</span>
                            <button
                              type="button"
                              onClick={() => void handleRenameRoute(r.name)}
                              title="Rename route on all its customers"
                              className="p-1 rounded text-slate-400 hover:text-blue-700 hover:bg-blue-50"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="text-[11px] text-slate-500 font-normal">
                            {r.totalCustomers} customer(s)
                            {r.crmName && (
                              <span className="ml-1 text-blue-600 font-medium">· {r.crmName}</span>
                            )}
                          </div>
                        </td>
                      )}

                      {/* Village Name */}
                      <td className="py-2.5 px-4 border-r border-slate-100 font-medium text-slate-800">
                        <div className="flex items-center justify-between gap-1.5">
                          <span>{v.name}</span>
                          <button
                            type="button"
                            onClick={() => void handleMoveVillageRoute(r.name, v.name)}
                            title={`Change route for village ${v.name}`}
                            className="p-1 rounded text-slate-400 hover:text-blue-700 hover:bg-blue-50 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </div>
                      </td>

                      {/* Village Key Dropdown */}
                      <td className="py-2 px-3 border-r border-slate-100">
                        <select
                          value={v.key && v.key !== "Nil" ? v.key : ""}
                          onChange={(e) => void handleVillageKeyChange(r.name, v.name, e.target.value)}
                          className="w-full text-xs font-semibold bg-white text-blue-700 rounded px-2 py-1 border border-slate-200 focus:ring-1 focus:ring-blue-500"
                        >
                          <option value="">Nil</option>
                          {Array.from({ length: r.villages.length }, (_, i) => `V${i + 1}`).map((k) => {
                            const takenBy = r.villages.find((o) => o.name !== v.name && o.key === k);
                            return (
                              <option key={k} value={k} disabled={Boolean(takenBy)}>
                                {takenBy ? `${k} (${takenBy.name})` : k}
                              </option>
                            );
                          })}
                        </select>
                      </td>

                      {/* No of Customers */}
                      <td className="py-2.5 px-3 text-center border-r border-slate-100 font-bold text-slate-900">
                        {v.customerCount}
                      </td>

                      {/* View Action */}
                      <td className="py-2 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleOpenVillageCustomers(r.name, v.name)}
                          className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors inline-flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5 text-slate-500" />
                          View
                        </button>
                      </td>
                    </tr>
                  ));
                })}
              </tbody>

              {/* Total Footer */}
              <tfoot>
                <tr className="bg-slate-100 font-extrabold text-slate-900 border-t-2 border-slate-300">
                  <td colSpan={5} className="py-3 px-4 text-left">
                    Total · {routes.length} route(s)
                  </td>
                  <td className="py-3 px-3 text-center text-sm font-black text-blue-700">
                    {totalAllCustomers.toLocaleString()}
                  </td>
                  <td className="py-3 px-3"></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Village Key Configuration */}
      {activeTab === "villageKey" && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="w-72">
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                Route Name
              </label>
              <select
                value={selectedRouteForVk}
                onChange={(e) => setSelectedRouteForVk(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold bg-white border border-slate-300 rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {routes.map((r) => (
                  <option key={r.name} value={r.name}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <p className="text-xs text-slate-500 bg-slate-50 p-3 rounded-lg border border-slate-200">
            Give a key only to the villages you want (V1 = first village to visit). A route with N villages uses keys V1
            to VN, and each key can be given to only one village of the route. Set keys in the Route tab. A village
            without a key shows <b>Nil</b> in Callings and Place Order.
          </p>

          <div className="border border-slate-200 rounded-lg overflow-hidden max-h-[380px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 shadow-2xs">
                <tr className="bg-[#2563eb] text-white font-bold text-[11px] uppercase tracking-wide whitespace-nowrap">
                  <th className="py-2.5 px-4 w-28">Village Key</th>
                  <th className="py-2.5 px-4">Village Name</th>
                  <th className="py-2.5 px-4 text-center w-36">Customers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                {curVkRoute?.villages.map((v) => (
                  <tr key={v.name} className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-4">
                      {v.key ? (
                        <span className="inline-block px-2.5 py-0.5 font-bold text-xs bg-blue-100 text-blue-800 rounded font-mono">
                          {v.key}
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">Nil</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-bold text-slate-800">{v.name}</td>
                    <td className="py-2.5 px-4 text-center font-bold text-slate-900">
                      {v.customerCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* End of Village Key Tab */}
    </div>
  );
}
