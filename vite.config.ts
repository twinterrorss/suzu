import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import fs from "fs";
import path from "path";

// The AI assistant proxy (scripts/assistant-proxy.mjs) reads the help center from the published
// dist, so a frontend release updates what the assistant knows.
const helpKnowledge = (): Plugin => ({
  name: "help-knowledge",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "help-knowledge.json", source: fs.readFileSync(path.resolve(__dirname, "src/content/help.json"), "utf8") });
  },
});

// Analytics relay, the same as in deploy/Caddyfile (see src/lib/analytics.ts).
const analyticsRelay = { "/relay/e/": { target: "https://eu.i.posthog.com", changeOrigin: true, rewrite: () => "/i/v0/e/" } };

// https://vitejs.dev/config/
export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: 8080,
    watch: { ignored: ['**/.local/**'] },
    proxy: analyticsRelay,
  },
  preview: { proxy: analyticsRelay },
  optimizeDeps: { entries: ['./index.html'] },
  plugins: [react(), helpKnowledge()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/@supabase/')) return 'supabase';
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
