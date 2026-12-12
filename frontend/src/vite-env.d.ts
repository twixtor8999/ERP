/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string;
  readonly VITE_APP_NAME: string;
  readonly VITE_APP_ENV: string;
  /** "true": keep the access token in memory only (needs the API on the same site as the app). */
  readonly VITE_ACCESS_TOKEN_IN_MEMORY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

