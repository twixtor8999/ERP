import { useState, useEffect } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, Clock, Eye, EyeOff, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { apiClient } from "@/lib/api/client";
import type { AssignedUserSummary, RoleItem } from "../constants";
import { toast } from "sonner";

export function RoleResetPasswordPage() {
  const navigate = useNavigate();
  const { userId } = useParams<{ userId: string }>();
  const location = useLocation();
  const stateUser = (location.state as { user?: AssignedUserSummary } | null)?.user || null;

  const [targetUser, setTargetUser] = useState<AssignedUserSummary | null>(stateUser);
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(true);
  const [loading, setLoading] = useState(!stateUser);
  const [saving, setSaving] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<{
    has_password: boolean;
    last_updated_at: string | null;
    updated_by: string | null;
  } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    apiClient
      .get(`/api/v1/admin/users/${userId}/password-status`)
      .then((res) => {
        if (!cancelled && res.data) {
          setPasswordStatus(res.data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const formatIstTimestamp = (iso: string | null) => {
    if (!iso) return "Unknown";
    try {
      const normalized = iso.endsWith("Z") || iso.includes("+") ? iso : `${iso}Z`;
      return new Date(normalized).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
    } catch {
      return iso;
    }
  };

  useEffect(() => {
    if (stateUser || !userId) return;
    async function loadUserFromRoles() {
      try {
        setLoading(true);
        const res = await apiClient.get("/api/v1/admin/roles");
        const roles: RoleItem[] = Array.isArray(res.data) ? res.data : [];
        for (const r of roles) {
          const match = (r.assigned_users || []).find((u) => u.id === userId);
          if (match) {
            setTargetUser(match);
            break;
          }
        }
      } catch {
        toast.error("Failed to load user details");
      } finally {
        setLoading(false);
      }
    }
    loadUserFromRoles();
  }, [stateUser, userId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) return;
    if (newPassword.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    try {
      setSaving(true);
      await apiClient.post(`/api/v1/admin/users/${userId}/reset-password`, {
        new_password: newPassword,
      });
      toast.success(`Password updated for ${targetUser?.full_name || "user"}`, {
        description: `New password: ${newPassword}`,
      });
      navigate("/roles");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to update password");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 max-w-xl pb-10">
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
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-blue-600" />
            Set / Reset Password
          </h1>
          <p className="text-xs text-slate-500">
            {targetUser
              ? `${targetUser.full_name}${targetUser.phone ? ` (${targetUser.phone})` : ""}`
              : "Assign a new login password for this staff member."}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-400 flex flex-col items-center">
          <Loader2 className="w-6 h-6 animate-spin mb-2" />
          <span className="text-xs">Loading user...</span>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-5"
        >
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-700 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Current Password
              </span>
              <span className="font-mono text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded">
                {passwordStatus?.has_password === false ? "Not set" : "Encrypted (cannot be viewed)"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-slate-500">
              <span className="flex items-center gap-1.5 font-medium">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                Last Updated
              </span>
              <span className="text-right font-semibold text-slate-700">
                {passwordStatus
                  ? `${formatIstTimestamp(passwordStatus.last_updated_at)}${passwordStatus.updated_by ? ` · by ${passwordStatus.updated_by}` : ""}`
                  : "Loading..."}
              </span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-slate-700">
                New Password (min 6 characters)
              </label>
              <button
                type="button"
                onClick={() => setNewPassword("123456")}
                className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
              >
                Use 123456
              </button>
            </div>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password..."
                className="w-full border border-slate-300 rounded-lg px-3.5 py-2.5 pr-10 text-sm font-mono focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => navigate("/roles")}
              className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-xs font-bold bg-[#132038] hover:bg-[#1c2e4f] text-white disabled:opacity-60 cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Save Password
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
