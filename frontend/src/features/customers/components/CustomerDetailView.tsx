import React, { useState } from "react";
import { ArrowLeft, Phone, Trash2, MapPin, Building, Calendar, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { CustomerRecord } from "../data/mockCustomers";

interface Props {
  customer: CustomerRecord;
  onBack: () => void;
  onDelete: (id: number, name: string) => void;
  onUpdated?: (updated: CustomerRecord) => void;
  routeOptions?: string[];
}

export const CustomerDetailView: React.FC<Props> = ({
  customer,
  onBack,
  onDelete,
  onUpdated,
  routeOptions = [],
}) => {
  const [editingRoute, setEditingRoute] = useState(false);
  const [routeDraft, setRouteDraft] = useState(customer.route);
  const [savingRoute, setSavingRoute] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [form, setForm] = useState({
    name: customer.name || "",
    nameKn: customer.nameKn || "",
    shop: customer.shop || "",
    ph: customer.ph || "",
    adh: customer.adh || "",
    village: customer.village || "",
    route: customer.route || "",
    gstin: customer.gstin || "",
    lm: customer.lm || "",
    district: customer.district || "",
    taluka: customer.taluka || "",
    state: customer.state || "Karnataka",
    pincode: customer.pincode || "",
  });

  const openEditModal = () => {
    setForm({
      name: customer.name || "",
      nameKn: customer.nameKn || "",
      shop: customer.shop || "",
      ph: customer.ph || "",
      adh: customer.adh || "",
      village: customer.village || "",
      route: customer.route || "",
      gstin: customer.gstin || "",
      lm: customer.lm || "",
      district: customer.district || "",
      taluka: customer.taluka || "",
      state: customer.state || "Karnataka",
      pincode: customer.pincode || "",
    });
    setEditOpen(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.ph.trim()) {
      toast.error("Customer name and mobile number are required");
      return;
    }
    setSavingEdit(true);
    try {
      const res = await apiClient.put(`/api/v1/admin/customers/${customer.id}`, {
        name: form.name.trim(),
        name_kannada: form.nameKn.trim(),
        shop_name: form.shop.trim(),
        phone: form.ph.trim(),
        aadhaar_number: form.adh.trim(),
        village: form.village.trim(),
        route: form.route.trim(),
        gstin: form.gstin.trim(),
        landmark: form.lm.trim(),
        district: form.district.trim(),
        taluk: form.taluka.trim(),
        state: form.state.trim(),
        postal_code: form.pincode.trim(),
      });
      const d = res.data || {};
      onUpdated?.({
        ...customer,
        name: d.name || form.name.trim(),
        nameKn: d.name_kannada ?? form.nameKn.trim(),
        shop: d.shop_name || form.shop.trim() || form.name.trim(),
        ph: d.phone || form.ph.trim(),
        adh: d.aadhaar_number ?? form.adh.trim(),
        village: d.village ?? form.village.trim(),
        route: d.route ?? form.route.trim(),
        gstin: d.gstin ?? form.gstin.trim().toUpperCase(),
        lm: d.landmark ?? form.lm.trim(),
        district: d.district ?? form.district.trim(),
        taluka: d.taluk ?? form.taluka.trim(),
        state: d.state ?? form.state.trim(),
        pincode: d.postal_code ?? form.pincode.trim(),
      });
      setRouteDraft(d.route ?? form.route.trim());
      setEditOpen(false);
      toast.success("Customer updated");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not update customer");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSaveRoute = async () => {
    const route = routeDraft.trim();
    if (!route) {
      toast.error("Enter a route name");
      return;
    }
    setSavingRoute(true);
    try {
      const res = await apiClient.put(`/api/v1/admin/customers/${customer.id}/route`, { route });
      onUpdated?.({ ...customer, route: res.data?.route || route });
      setEditingRoute(false);
      toast.success(`Route changed to ${res.data?.route || route}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Could not change the route");
    } finally {
      setSavingRoute(false);
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-5 max-w-[1600px] mx-auto text-[#0f172a]">
      {/* Top Navigation & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0d1b4c] hover:bg-[#1a2d6d] rounded-md transition-colors shadow-sm cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Customers List
        </button>

        <div className="flex items-center gap-2">
          {customer.ph && (
            <a
              href={`tel:${customer.ph}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-md transition-colors shadow-2xs cursor-pointer"
            >
              <Phone className="w-3.5 h-3.5" />
              Call {customer.ph}
            </a>
          )}
          <button
            type="button"
            onClick={openEditModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-300 rounded-md transition-colors shadow-2xs cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
            Edit Customer
          </button>
          <button
            type="button"
            onClick={() => onDelete(customer.id, customer.name)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded-md transition-colors shadow-2xs cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete Customer
          </button>
        </div>
      </div>

      {/* Customer Header Identity Card */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 font-bold text-lg">
            {customer.name.charAt(0)}
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                {customer.name}
              </h1>
              {customer.nameKn && (
                <span className="text-sm font-medium text-slate-500">
                  ({customer.nameKn})
                </span>
              )}
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                Active Customer
              </span>
            </div>
            <p className="text-xs text-slate-600 font-medium flex flex-wrap items-center gap-1">
              {customer.shop} · {customer.village} · Route:{" "}
              {editingRoute ? (
                <span className="inline-flex items-center gap-1">
                  <input
                    list="customer-route-options"
                    value={routeDraft}
                    onChange={(e) => setRouteDraft(e.target.value)}
                    autoFocus
                    className="px-2 py-0.5 text-xs bg-white border border-slate-300 rounded text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <datalist id="customer-route-options">
                    {routeOptions.map((r) => (
                      <option key={r} value={r} />
                    ))}
                  </datalist>
                  <button type="button" disabled={savingRoute} onClick={handleSaveRoute} className="px-2 py-0.5 text-[11px] font-bold text-white bg-blue-600 rounded disabled:opacity-60">
                    {savingRoute ? "Saving..." : "Save"}
                  </button>
                  <button type="button" onClick={() => { setEditingRoute(false); setRouteDraft(customer.route); }} className="px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                    Cancel
                  </button>
                </span>
              ) : (
                <>
                  <b className="text-slate-800">{customer.route}</b>
                  <button type="button" onClick={() => setEditingRoute(true)} title="Change route" className="p-0.5 text-slate-400 hover:text-blue-700">
                    <Pencil className="w-3 h-3" />
                  </button>
                </>
              )}
              {" "}· Beat: {customer.beat}
            </p>
          </div>
        </div>

        <div className="text-right">
          <span className="text-xs text-slate-500 font-semibold block">Customer ID</span>
          <span className="text-lg font-black text-slate-900 font-mono">
            CUST-00{customer.id}
          </span>
        </div>
      </div>

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold">Shop Name</span>
            <Building className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-base font-black text-slate-900 truncate">
            {customer.shop}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold">Mobile Number</span>
            <Phone className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-base font-black text-slate-900 font-mono">
            {customer.ph}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold">Village & Route</span>
            <MapPin className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-base font-black text-slate-900 truncate">
            {customer.village} ({customer.route})
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold">Beat Day</span>
            <Calendar className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-base font-black text-amber-800">
            {customer.beat}
          </p>
        </div>
      </div>

      {/* Customer Specifications & Parameters Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
            Customer Profile Parameters & Registrations
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#1e40af] text-white">
                <th className="py-3 px-4 font-semibold w-1/3">Field</th>
                <th className="py-3 px-4 font-semibold">Registered Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="hover:bg-slate-50/70">
                <td className="py-3 px-4 font-semibold text-slate-600">Customer Full Name</td>
                <td className="py-3 px-4 font-bold text-slate-900">{customer.name}</td>
              </tr>
              {customer.nameKn && (
                <tr className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-semibold text-slate-600">Name in Kannada</td>
                  <td className="py-3 px-4 font-bold text-slate-900">{customer.nameKn}</td>
                </tr>
              )}
              <tr className="hover:bg-slate-50/70">
                <td className="py-3 px-4 font-semibold text-slate-600">Shop / Firm Name</td>
                <td className="py-3 px-4 font-bold text-slate-900">{customer.shop}</td>
              </tr>
              <tr className="hover:bg-slate-50/70">
                <td className="py-3 px-4 font-semibold text-slate-600">Mobile Phone</td>
                <td className="py-3 px-4 font-bold text-slate-900 font-mono">
                  <a href={`tel:${customer.ph}`} className="text-blue-700 hover:underline">
                    {customer.ph}
                  </a>
                </td>
              </tr>
              <tr className="hover:bg-slate-50/70">
                <td className="py-3 px-4 font-semibold text-slate-600">Aadhaar Card Number</td>
                <td className="py-3 px-4 font-mono font-medium text-slate-800">
                  {customer.adh || "Not provided"}
                </td>
              </tr>
              <tr className="hover:bg-slate-50/70">
                <td className="py-3 px-4 font-semibold text-slate-600">GSTIN Registration</td>
                <td className="py-3 px-4 font-mono font-bold text-slate-800">
                  {customer.gstin || "Unregistered (B2C / Composite)"}
                </td>
              </tr>
              <tr className="hover:bg-slate-50/70">
                <td className="py-3 px-4 font-semibold text-slate-600">Village / Town</td>
                <td className="py-3 px-4 font-bold text-slate-900">{customer.village}</td>
              </tr>
              <tr className="hover:bg-slate-50/70">
                <td className="py-3 px-4 font-semibold text-slate-600">Assigned Route</td>
                <td className="py-3 px-4 font-bold text-slate-900">{customer.route}</td>
              </tr>
              <tr className="hover:bg-slate-50/70">
                <td className="py-3 px-4 font-semibold text-slate-600">Weekly Beat Day</td>
                <td className="py-3 px-4 font-bold text-slate-900">{customer.beat}</td>
              </tr>
              <tr className="hover:bg-slate-50/70">
                <td className="py-3 px-4 font-semibold text-slate-600">Prominent Landmark</td>
                <td className="py-3 px-4 text-slate-700">{customer.lm || "—"}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {editOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-bold text-slate-900">Edit Customer</h3>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveCustomer} className="p-5 space-y-3 text-xs overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Customer Full Name *</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Name in Kannada</label>
                  <input
                    type="text"
                    value={form.nameKn}
                    onChange={(e) => setForm({ ...form, nameKn: e.target.value })}
                    placeholder="Optional"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Shop / Firm Name</label>
                <input
                  type="text"
                  value={form.shop}
                  onChange={(e) => setForm({ ...form, shop: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Mobile Number *</label>
                  <input
                    type="text"
                    required
                    value={form.ph}
                    onChange={(e) => setForm({ ...form, ph: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Aadhaar Number</label>
                  <input
                    type="text"
                    value={form.adh}
                    onChange={(e) => setForm({ ...form, adh: e.target.value })}
                    placeholder="Optional"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Village / Town</label>
                  <input
                    type="text"
                    value={form.village}
                    onChange={(e) => setForm({ ...form, village: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Assigned Route</label>
                  <input
                    type="text"
                    list="edit-customer-route-options"
                    value={form.route}
                    onChange={(e) => setForm({ ...form, route: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <datalist id="edit-customer-route-options">
                    {routeOptions.map((r) => (
                      <option key={r} value={r} />
                    ))}
                  </datalist>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Prominent Landmark</label>
                <input
                  type="text"
                  value={form.lm}
                  onChange={(e) => setForm({ ...form, lm: e.target.value })}
                  placeholder="Optional"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Taluka</label>
                  <input
                    type="text"
                    value={form.taluka}
                    onChange={(e) => setForm({ ...form, taluka: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">District</label>
                  <input
                    type="text"
                    value={form.district}
                    onChange={(e) => setForm({ ...form, district: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">State</label>
                  <input
                    type="text"
                    value={form.state}
                    onChange={(e) => setForm({ ...form, state: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Pincode</label>
                  <input
                    type="text"
                    value={form.pincode}
                    onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">GSTIN</label>
                <input
                  type="text"
                  value={form.gstin}
                  onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                  placeholder="Optional"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-1.5 rounded-lg font-bold bg-[#0d1b4c] hover:bg-[#1a2d6d] disabled:opacity-60 text-white cursor-pointer"
                >
                  {savingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
