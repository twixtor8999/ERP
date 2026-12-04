import { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Search, Eye, ShoppingCart, PlusCircle } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { CustomerCartDetailView } from "./CustomerCartDetailView";

export interface CustomerCartItem {
  skuId: string;
  itemName: string;
  qty: number;
  price: number;
}

export interface CustomerCartRow {
  sl: number;
  customerId: string;
  customerName: string;
  villageName: string;
  noOfItems: number;
  totalAmount: number;
  items: CustomerCartItem[];
}

const INITIAL_BACKUP_CARTS: CustomerCartRow[] = [];

export function WholesaleCustomerCartsView() {
  const navigate = useNavigate();
  const [pageSearch, setPageSearch] = useState("");

  const [carts, setCarts] = useState<CustomerCartRow[]>(INITIAL_BACKUP_CARTS);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get<CustomerCartRow[]>("/api/v1/admin/b2b/customer-carts")
      .then((res) => {
        if (!cancelled && Array.isArray(res.data)) {
          setCarts(res.data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const [selectedCart, setSelectedCart] = useState<CustomerCartRow | null>(null);

  const filteredCarts = useMemo(() => {
    if (!pageSearch.trim()) return carts;
    const q = pageSearch.toLowerCase();
    return carts.filter(
      (c) =>
        c.customerName.toLowerCase().includes(q) ||
        c.villageName.toLowerCase().includes(q) ||
        String(c.totalAmount).includes(q)
    );
  }, [carts, pageSearch]);

  const handlePunchOrder = async (c: CustomerCartRow) => {
    try {
      const res = await apiClient.post("/api/v1/admin/crm/quick-order", {
        customer_id: c.customerId,
        customer_name: c.customerName,
        items: c.items.map((it) => ({
          variant_id: String(it.skuId),
          product_name: it.itemName,
          quantity: Number(it.qty) || 1,
          unit_price: Number(it.price) || 0,
        })),
        source: "B2B_CART",
      });
      const orderNo = res.data?.order_number || `ORD-${Date.now().toString().slice(-4)}`;
      window.dispatchEvent(new Event("crm_order_placed"));
      window.dispatchEvent(new Event("inventory_updated"));

      const nextCarts = carts.filter((item) => item.customerId !== c.customerId);
      setCarts(nextCarts);

      toast.success("Converted to Live Order", {
        description: `Order ${orderNo} for ${c.customerName} pushed to Orders > Packing.`,
      });
      setSelectedCart(null);
    } catch (e: any) {
      console.error("Failed to punch order from cart", e);
      toast.error(e?.response?.data?.detail || "Failed to punch order");
    }
  };

  // Dedicated 2nd Page: Render full customer cart view when a cart is selected
  if (selectedCart) {
    return (
      <CustomerCartDetailView
        cart={selectedCart}
        onBack={() => setSelectedCart(null)}
        onPunchOrder={handlePunchOrder}
      />
    );
  }

  return (
    <div className="space-y-3 font-sans antialiased text-[#0f172a] pb-12">
      {/* Top Bar: Back button matching Reference App */}
      <div className="flex items-center justify-between">
        <button
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-1.5 bg-[#132038] hover:bg-[#1c2e4f] text-white px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>

        <button
          onClick={() => navigate("/orders/place-order")}
          className="inline-flex items-center gap-1.5 bg-[#2563eb] hover:bg-blue-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer"
        >
          <PlusCircle className="w-3.5 h-3.5" />
          <span>Place New Order</span>
        </button>
      </div>

      {/* Heading Title matching Reference App Screenshot 1 */}
      <div>
        <h1 className="text-xl sm:text-2xl font-black text-[#1e293b] tracking-tight">
          Customer carts
        </h1>
        <p className="text-xs text-slate-500 font-medium">
          Live B2B carts from retailers before order confirmation
        </p>
      </div>

      {/* Search in this page... matching Reference App Screenshot 1 */}
      <div className="relative max-w-lg">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
        <input
          type="text"
          placeholder="Search in this page..."
          value={pageSearch}
          onChange={(e) => setPageSearch(e.target.value)}
          className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 shadow-2xs"
        />
      </div>

      {/* Customer Carts Table with Fixed 5-Row Viewport and Internal Scroll */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 z-10 shadow-2xs">
              <tr className="bg-[#2563eb] text-white font-extrabold text-[12px] whitespace-nowrap">
                <th className="py-2.5 px-3 text-left w-14">Sl</th>
                <th className="py-2.5 px-3 text-left">Customer name</th>
                <th className="py-2.5 px-3 text-left">Village name</th>
                <th className="py-2.5 px-3 text-center">No. of items</th>
                <th className="py-2.5 px-3 text-right">Total amount</th>
                <th className="py-2.5 px-3 text-center w-20">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-semibold">
              {filteredCarts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-4 text-center">
                    <div className="flex flex-col items-center justify-center space-y-2">
                      <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                        <ShoppingCart className="w-5 h-5" />
                      </div>
                      <p className="text-slate-600 font-bold text-sm">No active customer carts</p>
                      <p className="text-slate-400 text-xs max-w-sm">
                        Retailers placing self-orders will appear here. To create an order for a kirana store now, use Place Order.
                      </p>
                      <button
                        onClick={() => navigate("/crm?view=place-order")}
                        className="mt-2 bg-[#132038] hover:bg-slate-900 text-white font-bold px-3.5 py-1.5 rounded-lg text-xs transition shadow-2xs cursor-pointer"
                      >
                        Go to Place Order &rarr;
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredCarts.map((row) => (
                  <tr key={row.customerId} className="hover:bg-slate-50/80 transition-colors whitespace-nowrap">
                    <td className="py-3 px-3 text-slate-500 font-bold">{row.sl}</td>
                    <td className="py-3 px-3 font-bold text-slate-900">{row.customerName}</td>
                    <td className="py-3 px-3 text-slate-700">{row.villageName || "—"}</td>
                    <td className="py-3 px-3 text-center font-bold text-slate-800">{row.noOfItems}</td>
                    <td className="py-3 px-3 text-right font-mono font-black text-slate-900">
                      ₹{row.totalAmount.toLocaleString("en-IN")}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <button
                        onClick={() => setSelectedCart(row)}
                        className="inline-flex items-center gap-1 bg-[#132038] hover:bg-[#1c2e4f] text-white px-2.5 py-1 rounded-md text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {filteredCarts.length > 0 && (
              <tfoot className="sticky bottom-0 z-10 shadow-xs">
                <tr className="bg-slate-100 font-black text-slate-900 border-t-2 border-slate-300">
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-3">Total</td>
                  <td className="py-2.5 px-3"></td>
                  <td className="py-2.5 px-3 text-center font-bold">
                    {filteredCarts.reduce((a, b) => a + b.noOfItems, 0)} items
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono">
                    ₹{filteredCarts.reduce((a, b) => a + b.totalAmount, 0).toLocaleString("en-IN")}
                  </td>
                  <td className="py-2.5 px-3"></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
