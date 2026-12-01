import { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuthStore } from "@/stores/auth.store";
import { LoadingSpinner } from "@/components/feedback/LoadingSpinner";
import { LoginPage } from "@/features/auth/pages/LoginPage";
import { canAccessRoute, getSafeLandingRoute } from "@/lib/permissions/screenAccess";

interface ProtectedRouteProps {
  children?: ReactNode;
  requiredRole?: string;
}

export function ProtectedRoute({ children, requiredRole }: ProtectedRouteProps) {
  const { isAuthenticated, isLoading, user, logout } = useAuthStore();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-background">
        <LoadingSpinner size="lg" text="Authenticating enterprise session..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    if (location.pathname === "/" || location.pathname === "") {
      return <LoginPage />;
    }
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (requiredRole && user?.role !== requiredRole && user?.role !== "SUPER_ADMIN") {
    return (
      <div className="p-8 text-center space-y-2">
        <h2 className="text-xl font-bold text-destructive">Access Restricted</h2>
        <p className="text-sm text-muted-foreground">
          You do not have administrative authorization to view this module.
        </p>
      </div>
    );
  }

  if (!canAccessRoute(user, location.pathname)) {
    const safeLanding = getSafeLandingRoute(user);
    if (safeLanding && safeLanding !== location.pathname) {
      return <Navigate to={safeLanding} replace />;
    }
    return (
      <div className="min-h-screen w-full flex items-center justify-center p-6 bg-slate-50">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 shadow-sm text-center space-y-3">
          <h2 className="text-lg font-bold text-slate-900">Access Restricted</h2>
          <p className="text-sm text-slate-600">
            No screens have been assigned to your role. Please contact an administrator.
          </p>
          <button
            type="button"
            onClick={() => logout()}
            className="inline-flex items-center justify-center px-4 py-2 bg-[#132038] hover:bg-[#1c2e4f] text-white text-xs font-bold rounded-lg cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return children ? <>{children}</> : null;
}

