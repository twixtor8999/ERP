import { Suspense, lazy, useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Shield, KeyRound, Users, Loader2, Plus, CheckSquare, Package, Pencil } from "lucide-react";
import { apiClient } from "@/lib/api/client";
import { Badge } from "@/components/ui/badge";
import { useAuthStore } from "@/stores/auth.store";
import { getCachedRoles, setCachedRoles, type RoleItem } from "../constants";
import { toast } from "sonner";

const LazyRollManagementPage = lazy(() =>
  import("@/features/rolls").then((m) => ({ default: m.RollManagementPage }))
);

export function RolesManagementPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") === "rolls" ? "rolls" : "roles";
  const orgId = useAuthStore((s) => s.user?.organizationId || "");

  const initialCached = getCachedRoles(orgId);
  const [roles, setRoles] = useState<RoleItem[]>(initialCached || []);
  const [loading, setLoading] = useState(!initialCached);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [savingRoleUserId, setSavingRoleUserId] = useState<string | null>(null);

  const handleChangeUserRole = async (userId: string, userName: string, newRoleId: string, currentRoleId: string) => {
    if (!newRoleId || newRoleId === currentRoleId) {
      setEditingUserId(null);
      return;
    }
    setSavingRoleUserId(userId);
    try {
      await apiClient.put(`/api/v1/admin/roles/users/${userId}/role`, { role_id: newRoleId });
      const res = await apiClient.get("/api/v1/admin/roles");
      const list: RoleItem[] = Array.isArray(res.data) ? res.data : [];
      setRoles(list);
      setCachedRoles(orgId, list);
      const targetRole = list.find((item) => item.id === newRoleId);
      toast.success(`Moved ${userName} to ${targetRole?.name || "new role"}`);
      setEditingUserId(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to update user role");
    } finally {
      setSavingRoleUserId(null);
    }
  };

  useEffect(() => {
    if (activeTab !== "roles") return;
    let cancelled = false;
    async function loadRoles() {
      const hasCached = Boolean(getCachedRoles(orgId));
      try {
        if (!hasCached) setLoading(true);
        const res = await apiClient.get("/api/v1/admin/roles");
        if (cancelled) return;
        const list: RoleItem[] = Array.isArray(res.data) ? res.data : [];
        setRoles(list);
        setCachedRoles(orgId, list);
      } catch {
        if (!cancelled && !hasCached) toast.error("Failed to load roles");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadRoles();
    return () => {
      cancelled = true;
    };
  }, [activeTab, orgId]);

  return (
    <div className="space-y-6">
      {/* Top Tab Switcher: User Roles vs Packing & Billing Rolls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
          <button
            type="button"
            onClick={() => setSearchParams({})}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              activeTab === "roles"
                ? "bg-[#132038] text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            User Roles & Permissions
          </button>
          <button
            type="button"
            onClick={() => setSearchParams({ tab: "rolls" })}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              activeTab === "rolls"
                ? "bg-[#132038] text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            Packing & Billing Rolls
          </button>
        </div>

        {activeTab === "roles" && (
          <button
            type="button"
            onClick={() => navigate("/roles/new")}
            className="inline-flex items-center gap-2 bg-[#132038] hover:bg-[#1c2e4f] text-white px-4 py-2 rounded-lg text-xs font-bold shadow-xs transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Role
          </button>
        )}
      </div>

      {activeTab === "rolls" ? (
        <Suspense
          fallback={
            <div className="p-12 text-center text-slate-400 flex flex-col items-center">
              <Loader2 className="w-6 h-6 animate-spin mb-2" />
              <span className="text-xs">Loading Packing & Billing Rolls...</span>
            </div>
          }
        >
          <LazyRollManagementPage />
        </Suspense>
      ) : (
        <>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              <Shield className="w-6 h-6 text-blue-600" />
              Roles & Screen Permission Matrix
            </h1>
            <p className="text-sm text-slate-500 mt-1 font-medium">
              Create custom roles (e.g. Driver, Packer, CA), configure which screens each role can access, and set or reset staff passwords.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {loading ? (
              <div className="col-span-full p-12 text-center text-slate-400 flex flex-col items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin mb-2" />
                <span>Loading role matrix...</span>
              </div>
            ) : (
              roles.map((r) => {
                const isLockedAdmin = r.slug === "super_admin" || r.slug === "business_owner";
                const screenCount = r.screen_permissions?.length || 0;
                return (
                  <div
                    key={r.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col justify-between space-y-3"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-bold text-slate-900 text-lg">{r.name}</h3>
                          <div className="font-mono text-sm text-blue-600 mt-0.5">{r.slug}</div>
                        </div>
                        {r.is_system ? (
                          <Badge variant="outline" className="text-xs bg-slate-50 text-slate-600 border-slate-200">
                            System Core
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-xs bg-blue-50 text-blue-700 border-blue-200">
                            Custom Role
                          </Badge>
                        )}
                      </div>

                      <p className="text-sm text-slate-600 leading-relaxed min-h-[40px]">
                        {r.description}
                      </p>

                      {/* Assigned Existing Users */}
                      <div className="bg-slate-50/80 border border-slate-200/80 rounded-lg p-3 space-y-2">
                        <div className="text-xs font-bold text-slate-600 flex items-center justify-between">
                          <span>Assigned Users</span>
                          <span className="text-slate-500">{r.assigned_users?.length ?? r.user_count}</span>
                        </div>
                        {r.assigned_users && r.assigned_users.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                            {r.assigned_users.map((u) => (
                              <span
                                key={u.id}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                                title={u.email || u.phone || u.full_name}
                              >
                                {!isLockedAdmin && (
                                  editingUserId === u.id ? (
                                    <select
                                      aria-label={`Change role for ${u.full_name}`}
                                      disabled={savingRoleUserId === u.id}
                                      defaultValue={r.id}
                                      autoFocus
                                      onBlur={() => setEditingUserId(null)}
                                      onChange={(e) => handleChangeUserRole(u.id, u.full_name, e.target.value, r.id)}
                                      className="px-1.5 py-0.5 rounded border border-blue-300 bg-blue-50 text-[11px] font-semibold text-slate-800 focus:outline-none cursor-pointer"
                                    >
                                      {roles
                                        .filter((opt) => opt.slug !== "super_admin" && opt.slug !== "business_owner")
                                        .map((opt) => (
                                          <option key={opt.id} value={opt.id}>
                                            {opt.name}
                                          </option>
                                        ))}
                                    </select>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setEditingUserId(u.id)}
                                      title={`Edit role for ${u.full_name}`}
                                      className="p-0.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </button>
                                  )
                                )}
                                <span className="truncate max-w-[140px]">{u.full_name}</span>
                                {u.phone && (
                                  <span className="text-xs font-mono text-slate-500">
                                    {u.phone}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigate(`/roles/reset-password/${u.id}`, { state: { user: u } })
                                  }
                                  title={`Set / Reset Password for ${u.full_name}`}
                                  className="p-0.5 rounded text-blue-600 hover:bg-blue-50 cursor-pointer"
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                </button>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div className="text-xs text-slate-400 italic">
                            No users assigned yet
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-3 pt-3 border-t border-slate-100">
                      <div className="flex items-center justify-between text-sm text-slate-500 font-medium">
                        <span className="flex items-center gap-1.5">
                          <KeyRound className="w-4 h-4 text-slate-400" />
                          {isLockedAdmin
                            ? "All Screens"
                            : screenCount > 0
                            ? `${screenCount} Ticked Screens`
                            : `${r.permission_count} API Permissions`}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <Users className="w-4 h-4 text-slate-400" />
                          {r.user_count} Active Staff
                        </span>
                      </div>

                      {!isLockedAdmin && (
                        <button
                          type="button"
                          onClick={() => navigate(`/roles/${r.id}/screens`)}
                          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-bold border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 text-slate-800 hover:text-blue-700 transition cursor-pointer"
                        >
                          <CheckSquare className="w-4 h-4" />
                          Configure Screen Access
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}
