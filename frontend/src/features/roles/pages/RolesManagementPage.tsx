import { useState, useEffect, useMemo } from "react";
import { Shield, KeyRound, Users, Loader2, Plus, CheckSquare, X, Check, Eye, EyeOff } from "lucide-react";
import { apiClient } from "@/lib/api/client";
import { Badge } from "@/components/ui/badge";
import { navigationItems } from "@/config/navigation.config";
import { toast } from "sonner";

interface AssignedUserSummary {
  id: string;
  full_name: string;
  phone?: string | null;
  email?: string | null;
  is_active: boolean;
}

interface RoleItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  is_system: boolean;
  user_count: number;
  assigned_users?: AssignedUserSummary[];
  permission_count: number;
  screen_permissions?: string[];
}

const ASSIGNABLE_SCREENS = navigationItems.map((item) => ({
  code: `screen:${item.href}`,
  title: item.title,
  href: item.href,
  childrenCount: item.children?.length || 0,
}));

export function RolesManagementPage() {
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Create Role Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newScreens, setNewScreens] = useState<string[]>(["screen:/orders", "screen:/vehicles"]);
  const [creating, setCreating] = useState(false);

  // Edit Screen Matrix Modal
  const [editingRole, setEditingRole] = useState<RoleItem | null>(null);
  const [editScreens, setEditScreens] = useState<string[]>([]);
  const [savingScreens, setSavingScreens] = useState(false);

  // Set / Reset Password Modal
  const [resetUser, setResetUser] = useState<AssignedUserSummary | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState("");
  const [showResetPw, setShowResetPw] = useState(true);
  const [savingPw, setSavingPw] = useState(false);

  async function loadRoles() {
    try {
      setLoading(true);
      const res = await apiClient.get("/api/v1/admin/roles");
      setRoles(Array.isArray(res.data) ? res.data : []);
    } catch {
      toast.error("Failed to load roles");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadRoles();
  }, []);

  const allScreenCodes = useMemo(() => ASSIGNABLE_SCREENS.map((s) => s.code), []);

  const toggleCode = (list: string[], code: string) =>
    list.includes(code) ? list.filter((c) => c !== code) : [...list, code];

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      toast.error("Please enter a role name (e.g. Driver, Packer)");
      return;
    }
    try {
      setCreating(true);
      const res = await apiClient.post("/api/v1/admin/roles", {
        name: newName.trim(),
        description: newDesc.trim() || undefined,
        screen_permissions: newScreens,
      });
      setRoles((prev) => [...prev, res.data].sort((a, b) => a.name.localeCompare(b.name)));
      toast.success(`Role "${res.data.name}" created`, {
        description: "You can now assign this role to users in User Management.",
      });
      setCreateOpen(false);
      setNewName("");
      setNewDesc("");
      setNewScreens(["screen:/orders", "screen:/vehicles"]);
    } catch (err: any) {
      const msg = err?.response?.data?.detail || "Failed to create role";
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  };

  const openEditScreens = (role: RoleItem) => {
    setEditingRole(role);
    setEditScreens(role.screen_permissions ? [...role.screen_permissions] : []);
  };

  const handleSaveScreens = async () => {
    if (!editingRole) return;
    try {
      setSavingScreens(true);
      const res = await apiClient.put(`/api/v1/admin/roles/${editingRole.id}/screens`, {
        screen_permissions: editScreens,
      });
      setRoles((prev) =>
        prev.map((r) =>
          r.id === editingRole.id
            ? { ...r, screen_permissions: res.data.screen_permissions }
            : r
        )
      );
      toast.success(`Updated screen permissions for ${editingRole.name}`);
      setEditingRole(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to update screen permissions");
    } finally {
      setSavingScreens(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;
    if (resetPasswordVal.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    try {
      setSavingPw(true);
      await apiClient.post(`/api/v1/admin/users/${resetUser.id}/reset-password`, {
        new_password: resetPasswordVal,
      });
      toast.success(`Password updated for ${resetUser.full_name}`, {
        description: `New password: ${resetPasswordVal}`,
      });
      setResetUser(null);
      setResetPasswordVal("");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to update password");
    } finally {
      setSavingPw(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <Shield className="w-6 h-6 text-blue-600" />
            Roles & Screen Permission Matrix
          </h1>
          <p className="text-xs text-slate-500 mt-1 font-medium">
            Create custom roles (e.g. Driver, Packer, CA) and tick which screens each role can access. Assign roles to staff in User Management.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 bg-[#132038] hover:bg-[#1c2e4f] text-white px-4 py-2 rounded-lg text-xs font-bold shadow-xs transition cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          New Role
        </button>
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
                      <h3 className="font-bold text-slate-900 text-base">{r.name}</h3>
                      <div className="font-mono text-xs text-blue-600 mt-0.5">{r.slug}</div>
                    </div>
                    {r.is_system ? (
                      <Badge variant="outline" className="text-[10px] bg-slate-50 text-slate-600 border-slate-200">
                        System Core
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200">
                        Custom Role
                      </Badge>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed min-h-[36px]">
                    {r.description}
                  </p>

                  {/* Assigned Existing Users */}
                  <div className="bg-slate-50/80 border border-slate-200/80 rounded-lg p-2.5 space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-600 flex items-center justify-between">
                      <span>Assigned Users</span>
                      <span className="text-slate-500">{r.assigned_users?.length ?? r.user_count}</span>
                    </div>
                    {r.assigned_users && r.assigned_users.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                        {r.assigned_users.map((u) => (
                          <span
                            key={u.id}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-800"
                            title={u.email || u.phone || u.full_name}
                          >
                            <span className="truncate max-w-[120px]">{u.full_name}</span>
                            {u.phone && (
                              <span className="text-[10px] font-mono text-slate-400">
                                {u.phone}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setResetUser(u);
                                setResetPasswordVal("");
                                setShowResetPw(true);
                              }}
                              title={`Set / Reset Password for ${u.full_name}`}
                              className="p-0.5 rounded text-blue-600 hover:bg-blue-50 cursor-pointer"
                            >
                              <KeyRound className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-400 italic">
                        No users assigned yet
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-3 pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
                    <span className="flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                      {isLockedAdmin
                        ? "All Screens"
                        : screenCount > 0
                        ? `${screenCount} Ticked Screens`
                        : `${r.permission_count} API Permissions`}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-slate-400" />
                      {r.user_count} Active Staff
                    </span>
                  </div>

                  {!isLockedAdmin && (
                    <button
                      type="button"
                      onClick={() => openEditScreens(r)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 text-slate-800 hover:text-blue-700 transition cursor-pointer"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      Configure Screen Access
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Create Role Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full flex flex-col max-h-[88vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-slate-900">Create New Role</h3>
                <p className="text-xs text-slate-500">
                  Example: Driver, Packer, Store Helper — then tick the screens they are allowed to open.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRole} className="flex flex-col overflow-hidden">
              <div className="p-5 overflow-y-auto space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Role Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="e.g. Driver, Packer"
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Description
                    </label>
                    <input
                      type="text"
                      value={newDesc}
                      onChange={(e) => setNewDesc(e.target.value)}
                      placeholder="e.g. Delivery driver & vehicle trips"
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-slate-800">
                      Allowed Screens ({newScreens.length} selected)
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setNewScreens(allScreenCodes)}
                        className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                      >
                        Tick All
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewScreens([])}
                        className="text-[11px] font-bold text-slate-500 hover:underline cursor-pointer"
                      >
                        Clear All
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto border border-slate-200 rounded-xl p-3 bg-slate-50/50">
                    {ASSIGNABLE_SCREENS.map((scr) => {
                      const checked = newScreens.includes(scr.code);
                      return (
                        <label
                          key={scr.code}
                          className={`flex items-center gap-2.5 p-2 rounded-lg border text-xs font-semibold cursor-pointer transition ${
                            checked
                              ? "bg-blue-50 border-blue-300 text-blue-900"
                              : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => setNewScreens((prev) => toggleCode(prev, scr.code))}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                          <span className="truncate">{scr.title}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200/70 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#132038] hover:bg-[#1c2e4f] text-white disabled:opacity-60 cursor-pointer"
                >
                  {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  Create Role
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Configure Screen Access Modal */}
      {editingRole && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs"
          onClick={() => setEditingRole(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full flex flex-col max-h-[88vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Screen Access — {editingRole.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Tick the screens this role can see in the sidebar. Unticked screens will be hidden.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRole(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">
                  {editScreens.length} of {ASSIGNABLE_SCREENS.length} screens ticked
                  {editScreens.length === 0 && (
                    <span className="ml-2 text-[11px] font-normal text-amber-600">
                      (0 ticked = default role view)
                    </span>
                  )}
                </span>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setEditScreens(allScreenCodes)}
                    className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    Tick All
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditScreens([])}
                    className="text-xs font-bold text-slate-500 hover:underline cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ASSIGNABLE_SCREENS.map((scr) => {
                  const checked = editScreens.includes(scr.code);
                  return (
                    <label
                      key={scr.code}
                      className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-xs font-semibold cursor-pointer transition ${
                        checked
                          ? "bg-blue-50 border-blue-300 text-blue-900"
                          : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => setEditScreens((prev) => toggleCode(prev, scr.code))}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="truncate">{scr.title}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingRole(null)}
                className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200/70 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingScreens}
                onClick={handleSaveScreens}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#132038] hover:bg-[#1c2e4f] text-white disabled:opacity-60 cursor-pointer"
              >
                {savingScreens ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                Save Screen Access
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Set / Reset Password Modal */}
      {resetUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs"
          onClick={() => setResetUser(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-slate-900">Set / Reset Password</h3>
                <p className="text-xs text-slate-500">
                  {resetUser.full_name} {resetUser.phone ? `(${resetUser.phone})` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetUser(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleResetPassword} className="p-5 space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700">
                    New Password (min 6 chars)
                  </label>
                  <button
                    type="button"
                    onClick={() => setResetPasswordVal("123456")}
                    className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    Use 123456
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showResetPw ? "text" : "password"}
                    required
                    minLength={6}
                    value={resetPasswordVal}
                    onChange={(e) => setResetPasswordVal(e.target.value)}
                    placeholder="Enter new password..."
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 pr-9 text-xs font-mono focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPw((v) => !v)}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showResetPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetUser(null)}
                  className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPw}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-[#132038] hover:bg-[#1c2e4f] text-white disabled:opacity-60 cursor-pointer"
                >
                  {savingPw ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  Save Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
