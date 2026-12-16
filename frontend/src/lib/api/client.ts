import axios, { type InternalAxiosRequestConfig, type AxiosError, type AxiosRequestConfig, type AxiosResponse } from "axios";
import { tokenStorage } from "@/lib/auth/token-storage";
import { useBranchStore } from "@/stores/branch.store";

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "",
  withCredentials: true,
  timeout: 60000, // 60s timeout to allow cold-start container spin-up and remote DB connection checkout
  headers: {
    "Content-Type": "application/json",
  },
});

// RAM-only GET cache (zero localStorage): capped at 60 entries, 90s TTL (auto-cleared on mutations)
const RAM_CACHE_MAX_ENTRIES = 60;
const RAM_CACHE_TTL_MS = 90_000;
const ramGetCache = new Map<string, { ts: number; response: AxiosResponse<any> }>();
const inflightGetRequests = new Map<string, Promise<AxiosResponse<any>>>();

export function clearApiRamCache(): void {
  ramGetCache.clear();
}

if (typeof window !== "undefined") {
  window.addEventListener("crm_order_placed", clearApiRamCache);
  window.addEventListener("orders_updated", clearApiRamCache);
}

function buildGetCacheKey(url: string, config?: AxiosRequestConfig): string {
  const cleanUrl = url.startsWith("/") ? url : `/${url}`;
  const paramsStr = config?.params ? JSON.stringify(config.params) : "";
  const branchHdr =
    (config?.headers as Record<string, any> | undefined)?.["X-Branch-ID"] ||
    useBranchStore.getState().activeBranch?.id ||
    "";
  return `${cleanUrl}?${paramsStr}#${branchHdr}`;
}

function shouldCacheGet(url: string, config?: AxiosRequestConfig): boolean {
  if (!url) return false;
  if (url.includes("/auth/") || url.includes("/health")) return false;
  if (config?.responseType === "blob" || config?.responseType === "arraybuffer") return false;
  const cc = (config?.headers as Record<string, any> | undefined)?.["Cache-Control"];
  if (cc === "no-cache" || cc === "no-store") return false;
  return true;
}

const rawGet = apiClient.get.bind(apiClient);
apiClient.get = function cachedGet<T = any, R = AxiosResponse<T>, D = any>(
  url: string,
  config?: AxiosRequestConfig<D>
): Promise<R> {
  if (!shouldCacheGet(url, config)) {
    return rawGet<T, R, D>(url, config) as unknown as Promise<R>;
  }
  const key = buildGetCacheKey(url, config);
  const hit = ramGetCache.get(key);
  if (hit && Date.now() - hit.ts < RAM_CACHE_TTL_MS) {
    // Refresh LRU order
    ramGetCache.delete(key);
    ramGetCache.set(key, hit);
    return Promise.resolve(hit.response as unknown as R);
  }
  if (hit) {
    ramGetCache.delete(key);
  }
  const existingInflight = inflightGetRequests.get(key);
  if (existingInflight) {
    return existingInflight as Promise<R>;
  }
  const reqPromise = rawGet<T, R, D>(url, config)
    .then((res) => {
      if (ramGetCache.size >= RAM_CACHE_MAX_ENTRIES) {
        const oldestKey = ramGetCache.keys().next().value;
        if (oldestKey !== undefined) ramGetCache.delete(oldestKey);
      }
      ramGetCache.set(key, { ts: Date.now(), response: res as unknown as AxiosResponse<any> });
      return res;
    })
    .finally(() => {
      inflightGetRequests.delete(key);
    });
  inflightGetRequests.set(key, reqPromise as unknown as Promise<AxiosResponse<any>>);
  return reqPromise as unknown as Promise<R>;
} as typeof apiClient.get;

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (config.url && !config.url.startsWith("http://") && !config.url.startsWith("https://")) {
    // If URL does not already start with /api/v1, prepend it
    if (!config.url.startsWith("/api/v1") && !config.url.startsWith("api/v1")) {
      const cleanUrl = config.url.startsWith("/") ? config.url : `/${config.url}`;
      config.url = `/api/v1${cleanUrl}`;
    }
  }

  // Names this tab's refresh cookie on the server (each tab keeps its own login)
  config.headers["X-Tab-Id"] = tokenStorage.getTabId();

  const token = tokenStorage.getAccessToken();
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  const activeBranchId = useBranchStore.getState().activeBranch?.id;
  if (activeBranchId && !config.headers["X-Branch-ID"]) {
    config.headers["X-Branch-ID"] = activeBranchId;
  }

  return config;
});

// Mutex / promise to deduplicate simultaneous refresh requests
let refreshPromise: Promise<string | null> | null = null;

/** Get a new access token from this tab's httpOnly refresh cookie (deduplicated). */
export function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        // Raw axios to avoid interceptor recursion
        const res = await axios.post<{ access_token: string }>(
          `${import.meta.env.VITE_API_BASE_URL || ""}/api/v1/auth/refresh`,
          {},
          { withCredentials: true, headers: { "X-Tab-Id": tokenStorage.getTabId() } }
        );
        const newToken = res.data?.access_token;
        if (newToken) {
          tokenStorage.setAccessToken(newToken);
          return newToken;
        }
        return null;
      } catch {
        tokenStorage.clear();
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

apiClient.interceptors.response.use(
  (response) => {
    const method = (response.config?.method || "get").toLowerCase();
    if (method !== "get" && method !== "head" && method !== "options") {
      clearApiRamCache();
    }
    return response;
  },
  async (error: AxiosError) => {
    const originalRequest = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;

    // If 401 Unauthorized occurs on an authenticated route (not login/refresh itself)
    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest.url?.includes("/auth/login") &&
      !originalRequest.url?.includes("/auth/refresh")
    ) {
      originalRequest._retry = true;

      try {
        const newToken = await refreshAccessToken();
        if (newToken && originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${newToken}`;
          return apiClient(originalRequest);
        }
        void import("@/stores/auth.store").then(({ useAuthStore }) => useAuthStore.getState().logout());
      } catch {
        void import("@/stores/auth.store").then(({ useAuthStore }) => useAuthStore.getState().logout());
      }
    }

    return Promise.reject(error);
  }
);
