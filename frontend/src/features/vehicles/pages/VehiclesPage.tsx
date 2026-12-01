import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuthStore } from "@/stores/auth.store";
import { getAllowedSubTabs } from "@/lib/permissions/screenAccess";
import { WholesaleNewVehicleView } from "../components/WholesaleNewVehicleView";
import { WholesaleVehiclesListView } from "../components/WholesaleVehiclesListView";
import { WholesaleVehicleTripsView } from "../components/WholesaleVehicleTripsView";
import { WholesaleDieselRateView } from "../components/WholesaleDieselRateView";
import { WholesaleCreateTripView } from "../components/WholesaleCreateTripView";

export function VehiclesPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const currentUser = useAuthStore((s) => s.user);
  const allowedTabs = getAllowedSubTabs(currentUser, "/vehicles");
  const tab = searchParams.get("tab") || "list";

  useEffect(() => {
    if (allowedTabs && allowedTabs.length > 0 && !allowedTabs.includes(tab)) {
      navigate(`/vehicles?tab=${allowedTabs[0]}`, { replace: true });
    }
  }, [allowedTabs, tab, navigate]);

  if (tab === "new") {
    return <WholesaleNewVehicleView />;
  }

  if (tab === "trips") {
    return <WholesaleVehicleTripsView />;
  }

  if (tab === "create-trip") {
    return <WholesaleCreateTripView />;
  }

  if (tab === "diesel" || tab === "dsl") {
    return <WholesaleDieselRateView />;
  }

  // Default to Vehicles List (?tab=list)
  return <WholesaleVehiclesListView />;
}
