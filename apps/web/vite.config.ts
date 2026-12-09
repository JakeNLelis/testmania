import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      "/api": {
        target: process.env.TESTMANIA_API_URL ?? "http://127.0.0.1:43123",
        changeOrigin: true,
      },
    },
  },
});
