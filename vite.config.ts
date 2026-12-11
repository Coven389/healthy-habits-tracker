import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

// Static-site build for Cloudflare Workers assets (see wrangler.jsonc).
// The original Replit plugins and the missing server/shared aliases were
// removed during the repair; the app is now fully client-side.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  // .env.local / .env.example live at the repo root, not in client/.
  envDir: import.meta.dirname,
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
});
