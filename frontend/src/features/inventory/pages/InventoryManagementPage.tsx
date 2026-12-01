import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuthStore } from "@/stores/auth.store";
import { getAllowedSubTabs } from "@/lib/permissions/screenAccess";
import { WholesaleStockMovementView } from "../components/WholesaleStockMovementView";
import { WholesaleRealtimeInventoryView } from "../components/WholesaleRealtimeInventoryView";
import { WholesalePunchOrdersView } from "../components/WholesalePunchOrdersView";
import { WholesaleDailyStockAuditView } from "../components/WholesaleDailyStockAuditView";
import { WholesaleDailyAuditReportView } from "../components/WholesaleDailyAuditReportView";
import { WholesalePhysicalStocksView } from "../components/WholesalePhysicalStocksView";
import { WholesaleLiveInventoryVsSalesView } from "../components/WholesaleLiveInventoryVsSalesView";
import { WholesaleStockSplitView } from "../components/WholesaleStockSplitView";

export function InventoryManagementPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const currentUser = useAuthStore((s) => s.user);
  const allowedTabs = getAllowedSubTabs(currentUser, "/inventory");
  const tab = searchParams.get("tab") || searchParams.get("view") || "movement";

  useEffect(() => {
    if (allowedTabs && allowedTabs.length > 0 && !allowedTabs.includes(tab)) {
      navigate(`/inventory?tab=${allowedTabs[0]}`, { replace: true });
    }
  }, [allowedTabs, tab, navigate]);

  switch (tab) {
    case "movement":
    case "imove":
    case "idaily":
      return <WholesaleStockMovementView />;

    case "realtime":
    case "ireal":
      return <WholesaleRealtimeInventoryView />;

    case "punch":
      return <WholesalePunchOrdersView />;

    case "audit":
    case "saud":
      return <WholesaleDailyStockAuditView />;

    case "report":
    case "saudr":
      return <WholesaleDailyAuditReportView />;

    case "physical":
    case "supr":
    case "physr":
      return <WholesalePhysicalStocksView />;

    case "livesales":
    case "livs":
      return <WholesaleLiveInventoryVsSalesView />;

    case "split":
      return <WholesaleStockSplitView />;

    default:
      return <WholesaleStockMovementView />;
  }
}
