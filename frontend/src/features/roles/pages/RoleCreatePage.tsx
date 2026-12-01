import { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Check, Loader2, ShieldPlus } from "lucide-react";
import { apiClient } from "@/lib/api/client";
import { ASSIGNABLE_SCREENS, clearCachedRoles } from "../constants";
import { toast } from "sonner";

const ROLE_PRESETS: { name: string; description: string }[] = [
  { name: "Driver", description: "Delivery driver & vehicle trips" },
  { name: "Packer", description: "Order packing & dispatch prep" },
  { name: "Telecaller / CRM", description: "Customer calling & order taking" },
  { name: "Billing / Cashier", description: "POS billing & payment collection" },
  { name: "Inventory Manager", description: "Stock audit, GRN & transfers" },
  { name: "Sales TL", description: "Sales team lead & route targets" },
  { name: "Store Helper", description: "Warehouse loading & stock handling" },
  { name: "Accountant / CA", description: "Accounts, GST & CA reports" },
  { name: "Branch Manager", description: "Full branch operations & approvals" },
];

export function RoleCreatePage() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedScreens, setSelectedScreens] = useState<string[]>([
    "screen:/orders",
    "screen:/vehicles",
  ]);
  const [saving, setSaving] = useState(false);

  const allCodes = useMemo(() => ASSIGNABLE_SCREENS.map((s) => s.code), []);

  const toggleScreen = (code: string) => {
    setSelectedScreens((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Please enter a role name (e.g. Driver, Packer)");
      return;
    }
    try {
      setSaving(true);
      const res = await apiClient.post("/api/v1/admin/roles", {
        name: name.trim(),
        description: description.trim() || undefined,
        screen_permissions: selectedScreens,
      });
      clearCachedRoles();
      toast.success(`Role "${res.data.name}" created`, {
        description: "You can now assign this role to users in User Management.",
      });
      navigate("/roles");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to create role");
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
            <ShieldPlus className="w-6 h-6 text-blue-600" />
            Create New Role
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Example: Driver, Packer, Store Helper — tick the screens this role is allowed to open.
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-6"
      >
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            Quick-pick Common Role (optional)
          </label>
          <select
            value={ROLE_PRESETS.some((p) => p.name === name) ? name : ""}
            onChange={(e) => {
              const preset = ROLE_PRESETS.find((p) => p.name === e.target.value);
              if (!preset) return;
              setName(preset.name);
              setDescription(preset.description);
            }}
            className="w-full md:w-1/2 border border-slate-300 rounded-lg px-3.5 py-2.5 text-sm bg-slate-50 text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="">-- Choose a preset or type custom below --</option>
            {ROLE_PRESETS.map((preset) => (
              <option key={preset.name} value={preset.name}>
                {preset.name} — {preset.description}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Role Name *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Driver, Packer"
              className="w-full border border-slate-300 rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Description
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Delivery driver & vehicle trips"
              className="w-full border border-slate-300 rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-slate-800">
              Allowed Screens ({selectedScreens.length} of {ASSIGNABLE_SCREENS.length} selected)
            </span>
            <div className="flex gap-4">
              <button
                type="button"
                onClick={() => setSelectedScreens(allCodes)}
                className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
              >
                Tick All
              </button>
              <button
                type="button"
                onClick={() => setSelectedScreens([])}
                className="text-xs font-bold text-slate-500 hover:underline cursor-pointer"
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
        </div>

        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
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
            Create Role
          </button>
        </div>
      </form>
    </div>
  );
}
