import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    // Vite serves the page; anything under /api goes to the Express server
    proxy: { "/api": "http://localhost:3000" },
  },
});
