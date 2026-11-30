import { create } from "zustand";
import type { ConnectionStatus, RealtimeActivityEvent } from "@/lib/realtime/useRealtimeStream";

interface RealtimeState {
  events: RealtimeActivityEvent[];
  status: ConnectionStatus;
  lastEvent: RealtimeActivityEvent | null;
  pushEvent: (ev: RealtimeActivityEvent) => void;
  setStatus: (status: ConnectionStatus) => void;
  clear: () => void;
}

export const useRealtimeStore = create<RealtimeState>((set) => ({
  events: [],
  status: "disconnected",
  lastEvent: null,
  pushEvent: (ev) =>
    set((state) => {
      if (state.events.some((e) => e.event_id === ev.event_id)) {
        return { lastEvent: ev };
      }
      return {
        lastEvent: ev,
        events: [ev, ...state.events].slice(0, 100),
      };
    }),
  setStatus: (status) => set({ status }),
  clear: () => set({ events: [], lastEvent: null, status: "disconnected" }),
}));
