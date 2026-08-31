import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GitHub Pages 项目站：https://<user>.github.io/<repo>/
// 本地开发保持 base = "/"
const base = process.env.VITE_BASE || "/";

export default defineConfig({
  plugins: [react()],
  base,
  server: {
    // Bind to loopback IPv4 for deterministic local access on Windows.
    host: "127.0.0.1",
    // VITE_PORT can override the fallback when another local service uses this port.
    port: Number(process.env.VITE_PORT) || 18080,
    proxy: {
      "/api": "http://127.0.0.1:8003",
      "/health": "http://127.0.0.1:8003",
    },
  },
});
