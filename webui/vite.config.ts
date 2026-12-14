import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  base: "/web/",
  plugins: [react(), tailwindcss()],
  server: {
    port: 5178,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8742",
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
