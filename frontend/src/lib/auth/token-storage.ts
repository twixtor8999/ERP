/**
 * Access token storage — one independent login per browser tab.
 *
 * Every tab has a random tab id (sessionStorage, survives reload, not a secret). The backend names
 * the httpOnly refresh cookie after it (X-Tab-Id header), so each tab can restore ITS OWN session
 * after a reload even when other tabs are logged in as different users.
 *
 * VITE_ACCESS_TOKEN_IN_MEMORY=true: the access token lives only in this JS variable and is never
 * written to storage page scripts can read; a reload restores it via the tab's refresh cookie.
 * Turn it on only once the API is served from the same site as the app (e.g.
 * api.siddeshwar-enterprises.com): browsers such as Safari block the refresh cookie when the API is
 * on another site, and a reload would then log the user out.
 * Otherwise (default) the token is also kept in this tab's sessionStorage, as before.
 */

const STORAGE_KEY = "ai_smart_bazar_access_token";
const TAB_ID_KEY = "ai_smart_bazar_tab_id";

export const ACCESS_TOKEN_IN_MEMORY = import.meta.env.VITE_ACCESS_TOKEN_IN_MEMORY === "true";

let inMemoryAccessToken: string | null = null;
let tabId: string | null = null;

function newTabId(): string {
  try {
    return crypto.randomUUID().replace(/-/g, "");
  } catch {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`.padEnd(16, "0");
  }
}

function removePersisted(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

export const tokenStorage = {
  /** Stable for the life of the tab (reloads included). */
  getTabId(): string {
    if (tabId) return tabId;
    if (typeof window === "undefined") return (tabId = newTabId());
    try {
      tabId = sessionStorage.getItem(TAB_ID_KEY);
      if (!tabId || !/^[A-Za-z0-9_-]{8,64}$/.test(tabId)) {
        tabId = newTabId();
        sessionStorage.setItem(TAB_ID_KEY, tabId);
      }
    } catch {
      tabId = tabId || newTabId();
    }
    return tabId;
  },

  getAccessToken(): string | null {
    if (!inMemoryAccessToken && typeof window !== "undefined") {
      if (ACCESS_TOKEN_IN_MEMORY) {
        removePersisted(); // never read back a token persisted by an older build
      } else {
        try {
          // Tab-scoped only; a token left in localStorage by old builds is never read and is deleted.
          inMemoryAccessToken = sessionStorage.getItem(STORAGE_KEY);
          localStorage.removeItem(STORAGE_KEY);
        } catch {
          inMemoryAccessToken = null;
        }
      }
    }
    return inMemoryAccessToken;
  },

  setAccessToken(token: string | null): void {
    inMemoryAccessToken = token;
    if (typeof window === "undefined") return;
    if (!token || ACCESS_TOKEN_IN_MEMORY) {
      removePersisted();
      return;
    }
    try {
      sessionStorage.setItem(STORAGE_KEY, token);
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
  },

  clear(): void {
    inMemoryAccessToken = null;
    if (typeof window !== "undefined") removePersisted();
  },
};
