import { create } from "zustand";
import { type BranchSummary } from "@/types/common";

interface BranchState {
  activeBranch: BranchSummary | null;
  availableBranches: BranchSummary[];
  setActiveBranch: (branch: BranchSummary) => void;
  setAvailableBranches: (branches: BranchSummary[]) => void;
  clearBranchContext: () => void;
}

const ACTIVE_BRANCH_STORAGE_KEY = "erp_active_branch_id";

function pickDefaultBranch(branches: BranchSummary[], currentActiveId?: string | null): BranchSummary | null {
  if (branches.length === 0) return null;
  const savedId =
    currentActiveId ||
    (typeof window !== "undefined" ? window.sessionStorage.getItem(ACTIVE_BRANCH_STORAGE_KEY) : null);
  if (savedId) {
    const saved = branches.find((b) => b.id === savedId);
    if (saved) return saved;
  }
  return branches.find((b) => b.code === "BR-MAIN" || b.isHeadquarters) ?? branches[0] ?? null;
}

export const useBranchStore = create<BranchState>((set) => ({
  activeBranch: null,
  availableBranches: [],
  setActiveBranch: (branch) => {
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(ACTIVE_BRANCH_STORAGE_KEY, branch.id);
    }
    set({ activeBranch: branch });
  },
  setAvailableBranches: (branches) =>
    set((state) => {
      const nextActive = pickDefaultBranch(branches, state.activeBranch?.id);
      if (typeof window !== "undefined" && nextActive) {
        window.sessionStorage.setItem(ACTIVE_BRANCH_STORAGE_KEY, nextActive.id);
      }
      return {
        availableBranches: branches,
        activeBranch: nextActive,
      };
    }),
  clearBranchContext: () => {
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(ACTIVE_BRANCH_STORAGE_KEY);
    }
    set({ activeBranch: null, availableBranches: [] });
  },
}));

