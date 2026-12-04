import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CrmDashboardView } from "../components/CrmDashboardView";
import { CrmSalesView } from "../components/CrmSalesView";
import { CrmOrderTotalView } from "../components/CrmOrderTotalView";
import { CrmOrderStatusView } from "../components/CrmOrderStatusView";
import { CrmCancelledOrdersView } from "../components/CrmCancelledOrdersView";
import { CrmTeamReportView } from "../components/CrmTeamReportView";
import { syncBackendCrmOrders } from "../data/mockCrmReports";
import { fetchLiveSkuProducts } from "@/features/products/data/mockProducts";
import { loadCustomersFromApi, saveStoredCustomers } from "@/features/customers/data/mockCustomers";
import { useRealtimeStream } from "@/lib/realtime/useRealtimeStream";

export function CrmReportsPage() {
  const [searchParams] = useSearchParams();
  const tab = searchParams.get("tab") || searchParams.get("view") || "dashboard";
  const [crmSyncTick, setCrmSyncTick] = useState(0);

  const refreshCrmReports = () => {
    let active = true;
    Promise.allSettled([
      syncBackendCrmOrders(),
      fetchLiveSkuProducts(),
      loadCustomersFromApi().then((list) => {
        if (active && list.length > 0) saveStoredCustomers(list);
      }),
    ]).then(() => {
      if (active) setCrmSyncTick((t) => t + 1);
    });
    return () => {
      active = false;
    };
  };

  useEffect(() => {
    return refreshCrmReports();
  }, []);

  useRealtimeStream({
    onEvent: (ev) => {
      const t = (ev.type || ev.event_type || "").toUpperCase();
      if (t.includes("ORDER") || t.includes("INVENTORY")) {
        refreshCrmReports();
      }
    },
  });

  if (tab === "sales" || tab === "crms") {
    return <CrmSalesView key={`sales-${crmSyncTick}`} />;
  }

  if (tab === "order-total" || tab === "ot") {
    return <CrmOrderTotalView key={`ot-${crmSyncTick}`} />;
  }

  if (tab === "order-status" || tab === "ost") {
    return <CrmOrderStatusView key={`ost-${crmSyncTick}`} />;
  }

  if (tab === "cancelled" || tab === "cxl") {
    return <CrmCancelledOrdersView key={`cxl-${crmSyncTick}`} />;
  }

  if (tab === "team" || tab === "cteamo" || tab === "team-crm") {
    return <CrmTeamReportView key={`team-${crmSyncTick}`} />;
  }

  // Default: CRM Dashboard
  return <CrmDashboardView key={`dash-${crmSyncTick}`} />;
}
