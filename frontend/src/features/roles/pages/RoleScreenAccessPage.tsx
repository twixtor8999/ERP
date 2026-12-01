import { useState, useEffect, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, CheckSquare, Loader2 } from "lucide-react";
import { apiClient } from "@/lib/api/client";
import { useAuthStore } from "@/stores/auth.store";
import { ASSIGNABLE_SCREENS, clearCachedRoles, getCachedRoles, type RoleItem } from "../constants";
import { toast } from "sonner";

export function RoleScreenAccessPage() {
  const navigate = useNavigate();
  const { roleId } = useParams<{ roleId: string }>();
  const orgId = useAuthStore((s) => s.user?.organizationId || "");

  const cachedFound = getCachedRoles(orgId)?.find((r) => r.id === roleId) || null;
  const [role, setRole] = useState<RoleItem | null>(cachedFound);
  const [selectedScreens, setSelectedScreens] = useState<string[]>(
    cachedFound?.screen_permissions ? [...cachedFound.screen_permissions] : []
  );
  const [loading, setLoading] = useState(!cachedFound);
  const [saving, setSaving] = useState(false);

  const allCodes = useMemo(() => ASSIGNABLE_SCREENS.map((s) => s.code), []);

  useEffect(() => {
    if (cachedFound) return;
    async function loadRole() {
      try {
        setLoading(true);
        const res = await apiClient.get("/api/v1/admin/roles");
        const list: RoleItem[] = Array.isArray(res.data) ? res.data : [];
        const found = list.find((r) => r.id === roleId) || null;
        if (!found) {
          toast.error("Role not found");
          navigate("/roles");
          return;
        }
        setRole(found);
        setSelectedScreens(found.screen_permissions ? [...found.screen_permissions] : []);
      } catch {
        toast.error("Failed to load role details");
        navigate("/roles");
      } finally {
        setLoading(false);
      }
    }
    loadRole();
  }, [roleId, navigate]);

  const toggleScreen = (code: string) => {
    setSelectedScreens((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleSave = async () => {
    if (!role) return;
    try {
      setSaving(true);
      await apiClient.put(`/api/v1/admin/roles/${role.id}/screens`, {
        screen_permissions: selectedScreens,
      });
      clearCachedRoles();
      toast.success(`Updated screen permissions for ${role.name}`);
      navigate("/roles");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to update screen permissions");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 max-w-5xl pb-10">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate("/roles")}
          className="inline-flex items-center gap-1.5 bg-[#132038] hover:bg-[#1c2e4f] text-white px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <CheckSquare className="w-6 h-6 text-blue-600" />
            Screen Access {role ? `— ${role.name}` : ""}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Tick the screens this role can see in the sidebar. Unticked screens will be hidden.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-slate-400 flex flex-col items-center">
          <Loader2 className="w-6 h-6 animate-spin mb-2" />
          <span className="text-xs font-medium">Loading role permissions...</span>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-base font-bold text-slate-800">
              {selectedScreens.length} of {ASSIGNABLE_SCREENS.length} screens ticked
              {selectedScreens.length === 0 && (
                <span className="ml-2 text-sm font-normal text-amber-600">
                  (0 ticked = default role view)
                </span>
              )}
            </span>
            <div className="flex gap-4">
              <button
                type="button"
                onClick={() => setSelectedScreens(allCodes)}
                className="text-sm font-bold text-blue-600 hover:underline cursor-pointer"
              >
                Tick All
              </button>
              <button
                type="button"
                onClick={() => setSelectedScreens([])}
                className="text-sm font-bold text-slate-500 hover:underline cursor-pointer"
              >
                Clear All
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {ASSIGNABLE_SCREENS.map((scr) => {
              const checked = selectedScreens.includes(scr.code);
              return (
                <label
                  key={scr.code}
                  className={`flex items-center gap-3 p-3.5 rounded-xl border text-sm font-semibold cursor-pointer transition ${
                    checked
                      ? "bg-blue-50 border-blue-300 text-blue-900"
                      : "bg-slate-50/40 border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleScreen(scr.code)}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span className="truncate">{scr.title}</span>
                </label>
              );
            })}
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => navigate("/roles")}
              className="px-4 py-2.5 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-sm font-bold bg-[#132038] hover:bg-[#1c2e4f] text-white disabled:opacity-60 cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Save Screen Access
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
