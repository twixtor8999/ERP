import { Outlet } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { useGlobalInventorySync } from "@/lib/realtime/useGlobalInventorySync";
import { useBranchStore } from "@/stores/branch.store";
// Kept for future re-enable:
// import { FloatingAiAssistant } from "@/features/ai-assistant";

export function AppLayout() {
  useGlobalInventorySync();
  const activeBranchId = useBranchStore((s) => s.activeBranch?.id || "default");
  return (
    <div className="flex h-[100dvh] min-h-screen w-full max-w-full overflow-hidden bg-background">
      {/* Persistent Collapsible Sidebar for Desktop */}
      <Sidebar />

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col overflow-hidden min-w-0 max-w-full">
        <Header />
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 md:p-6 lg:p-8">
          <div key={activeBranchId} className="contents">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Floating Admin AI Assistant Robot (disabled for now; kept for future use) */}
      {/* <FloatingAiAssistant /> */}
    </div>
  );
}

