import axios, { type InternalAxiosRequestConfig, type AxiosError } from "axios";
import { tokenStorage } from "@/lib/auth/token-storage";

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "",
  withCredentials: true,
  timeout: 60000, // 60s timeout to allow cold-start container spin-up and remote DB connection checkout
  headers: {
    "Content-Type": "application/json",
  },
});

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (config.url && !config.url.startsWith("http://") && !config.url.startsWith("https://")) {
    // If URL does not already start with /api/v1, prepend it
    if (!config.url.startsWith("/api/v1") && !config.url.startsWith("api/v1")) {
      const cleanUrl = config.url.startsWith("/") ? config.url : `/${config.url}`;
      config.url = `/api/v1${cleanUrl}`;
    }
  }

  const token = tokenStorage.getAccessToken();
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

// Mutex / promise to deduplicate simultaneous refresh requests
let refreshPromise: Promise<string | null> | null = null;

apiClient.interceptors.response.use(
  (response) => response,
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
        if (!refreshPromise) {
          refreshPromise = (async () => {
            try {
              // Call refresh endpoint using raw axios to avoid interceptor recursion
              const res = await axios.post<{ access_token: string }>(
                `${import.meta.env.VITE_API_BASE_URL || ""}/api/v1/auth/refresh`,
                {},
                { withCredentials: true }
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

        const newToken = await refreshPromise;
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
