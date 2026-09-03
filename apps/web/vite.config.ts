import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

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
  plugins: [react()],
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
