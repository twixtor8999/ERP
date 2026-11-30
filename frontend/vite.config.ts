import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    chunkSizeWarningLimit: 1000,
    modulePreload: {
      resolveDependencies: (_filename, deps) =>
        deps.filter((dep) => !dep.includes('data-seed') && !dep.includes('realCustomers') && !dep.includes('realProducts')),
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('react-dom') || id.includes('react-router') || id.includes('/react/') || id.includes('scheduler')) {
              return 'vendor-react';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('recharts') || id.includes('d3-')) {
              return 'vendor-charts';
            }
            if (id.includes('@tanstack/react-table')) {
              return 'vendor-table';
            }
            if (id.includes('@tanstack') || id.includes('axios') || id.includes('zustand') || id.includes('zod')) {
              return 'vendor-data';
            }
            if (id.includes('@radix-ui') || id.includes('sonner')) {
              return 'vendor-ui';
            }
            if (id.includes('date-fns') || id.includes('react-hook-form') || id.includes('@hookform')) {
              return 'vendor-forms';
            }
          }
          if (
            id.includes('src/data/realCustomers') ||
            id.includes('src/data/realProducts') ||
            id.includes('mockCustomers') ||
            id.includes('mockPnlData') ||
            id.includes('mockProducts')
          ) {
            return 'data-seed';
          }
        },
      },
    },
  },
  server: {
    port: 5173,
    host: "0.0.0.0",
    proxy: {
      "/api": {
        target: process.env.VITE_API_BASE_URL || "http://localhost:8000",
        changeOrigin: true,
      },
      "/admin": {
        target: process.env.VITE_API_BASE_URL || "http://localhost:8000/api/v1",
        changeOrigin: true,
      },
    },
  },
});
