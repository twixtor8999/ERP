import { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Search, Users, Package, ShoppingBag, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { fetchRealtimeInventory, fetchCrmOrders } from "@/lib/api/apiService";
import { loadCustomersFromApi } from "@/features/customers/data/mockCustomers";
import { getInvoiceTemplateConfig } from "@/features/orders/utils/invoiceTemplateConfig";

export function HomePage() {
  const navigate = useNavigate();
  const [pageSearch, setPageSearch] = useState("");

  const cfg = getInvoiceTemplateConfig();
  const [summary, setSummary] = useState({
    companyName: cfg.companyName || "SIDDESHWAR ENTERPRISES",
    customersCount: 0,
    routesCount: 0,
    skusCount: 0,
    ordersCount: 0,
    stockValue: 0,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [custRes, invRes, ordRes] = await Promise.allSettled([
          loadCustomersFromApi(),
          fetchRealtimeInventory(),
          fetchCrmOrders(),
        ]);

        const customers = custRes.status === "fulfilled" && Array.isArray(custRes.value) ? custRes.value : [];
        const inventory = invRes.status === "fulfilled" && Array.isArray(invRes.value) ? invRes.value : [];
        const orders = ordRes.status === "fulfilled" && Array.isArray(ordRes.value) ? ordRes.value : [];

        const routeSet = new Set(
          customers
            .map((c) => String(c.route || c.village || "").trim())
            .filter(Boolean)
        );
        const stockVal = inventory.reduce(
          (sum, item) =>
            sum + Number(item.stockValue ?? Number(item.closing || 0) * Number(item.cost || 0)),
          0
        );
        const activeOrders = orders.filter(
          (o) => String(o.status || "").toLowerCase() !== "cancelled"
        ).length;

        if (!cancelled) {
          setSummary((prev) => ({
            ...prev,
            customersCount: customers.length,
            routesCount: routeSet.size,
            skusCount: inventory.length,
            ordersCount: activeOrders,
            stockValue: Math.round(stockVal),
          }));
        }
      } catch {
        // Keep 0 counts on error rather than displaying stale mock data
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const quickLinks = useMemo(() => {
    const items = [
      {
        title: "Total Customers",
        value: summary.customersCount.toLocaleString("en-IN"),
        sub: `Across ${summary.routesCount} active beat routes`,
        route: "/customers",
        icon: Users,
      },
      {
        title: "SKU Catalog & Stock",
        value: `${summary.skusCount.toLocaleString("en-IN")} SKUs`,
        sub: `Stock value ₹${summary.stockValue.toLocaleString("en-IN")}`,
        route: "/inventory?tab=realtime",
        icon: Package,
      },
      {
        title: "Processed Orders",
        value: summary.ordersCount.toLocaleString("en-IN"),
        sub: "Active + completed wholesale orders",
        route: "/orders?tab=packing",
        icon: ShoppingBag,
      },
      {
        title: "Beat Routes",
        value: `${summary.routesCount} Routes`,
        sub: "Daily CRM beat schedule & villages",
        route: "/customers?tab=routes",
        icon: MapPin,
      },
    ];
    if (!pageSearch.trim()) return items;
    const q = pageSearch.toLowerCase();
    return items.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        it.sub.toLowerCase().includes(q) ||
        it.value.toLowerCase().includes(q)
    );
  }, [summary, pageSearch]);

  return (
    <div className="space-y-4 max-w-4xl pb-12">
      {/* Top Header */}
      <div className="space-y-3">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#0d1b4c]">
          Home Page
        </h1>

        <div className="relative max-w-[480px]">
          <Search className="w-4 h-4 text-blue-600 absolute left-3 top-3" />
          <Input
            type="text"
            placeholder="Search in this page..."
            value={pageSearch}
            onChange={(e) => setPageSearch(e.target.value)}
            className="pl-9 bg-white border-slate-300 text-slate-800 text-sm h-10 rounded-lg shadow-2xs focus-visible:ring-blue-500"
          />
        </div>
      </div>

      {/* Card 1: Welcome */}
      <Card className="max-w-[620px] border border-slate-200/90 shadow-2xs bg-white rounded-2xl overflow-hidden">
        <CardContent className="p-5 sm:p-6 space-y-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-[#0d1b4c] tracking-tight">
              Welcome to {summary.companyName}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-1 font-normal">
              Billing, GST, inventory, {summary.customersCount.toLocaleString("en-IN")} customers and reports in one app.
            </p>
          </div>

          <div>
            <Button
              onClick={() => navigate("/dashboard")}
              className="bg-[#132038] hover:bg-[#0c1626] text-white font-bold text-xs sm:text-sm px-6 py-2.5 rounded-full shadow-sm transition"
            >
              Open Dashboard
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Live Enterprise Snapshot Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-[620px]">
        {quickLinks.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.title}
              onClick={() => navigate(item.route)}
              className="text-left bg-white hover:bg-blue-50/40 border border-slate-200/90 rounded-xl p-4 shadow-2xs transition flex items-start justify-between gap-3 cursor-pointer"
            >
              <div>
                <div className="text-xs font-medium text-slate-500">{item.title}</div>
                <div className="text-lg font-extrabold text-[#0d1b4c] mt-0.5">{item.value}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{item.sub}</div>
              </div>
              <div className="p-2 rounded-lg bg-blue-50 text-blue-700 shrink-0">
                <Icon className="w-4 h-4" />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
