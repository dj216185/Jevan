import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const DIRNAME = path.dirname(fileURLToPath(import.meta.url));

function syncRootDistPlugin() {
  return {
    name: "sync-root-dist",
    closeBundle() {
      const rootDist = path.resolve(DIRNAME, "../../dist");
      const localDist = path.resolve(DIRNAME, "dist");
      if (fs.existsSync(localDist)) {
        try {
          fs.mkdirSync(rootDist, { recursive: true });
          fs.cpSync(localDist, rootDist, { recursive: true });
          console.log(`[vite] Auto-synced build to root dist: ${rootDist}`);
        } catch (err) {
          console.warn(`[vite] Could not sync to root dist: ${err}`);
        }
      }
    },
  };
}

/**
 * Dev and prod are both same-origin, on purpose.
 *
 * In dev, Vite proxies /api to the Hono server. In prod, Hono serves this
 * build's static output from the same origin. That means there is no CORS
 * config anywhere in this repo, cookies and sessions behave identically in
 * both environments, and the SSE connection is never a cross-origin request.
 */
const SERVER_PORT = Number(process.env["PORT"] ?? 8787);

export default defineConfig(({ command }) => ({
  // Firebase's public web configuration lives in the monorepo-root .env.
  envDir: "../..",
  plugins: [react(), syncRootDistPlugin()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${SERVER_PORT}`,
        changeOrigin: false,
        // SSE must not be buffered by the dev proxy.
        ws: false,
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq) => {
            proxyReq.setHeader("accept-encoding", "identity");
          });
        },
      },
    },
  },
  build: {
    outDir: "dist",
    // Keep readable maps during local serving without publishing the complete
    // browser source tree in production artifacts.
    sourcemap: command === "serve",
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom"],
          motion: ["framer-motion"],
          markdown: ["react-markdown", "remark-gfm"],
        },
      },
    },
  },
}));
