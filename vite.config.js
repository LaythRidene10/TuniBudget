// Vite config helper
import { defineConfig } from "vite";
// React plugin for Vite (JSX, fast refresh)
import react from "@vitejs/plugin-react";

// In development the browser only talks to Vite (port 5173); Vite forwards /api to the API
// server. One single address means the session cookie can stay SameSite=Strict, and no CORS is needed.
// Port of the API (4000 by default)
const API_PORT = process.env.PORT || 4000;

// Vite settings
export default defineConfig({
  // Use the React plugin
  plugins: [react()],
  // Development server settings
  server: {
    // Front-end on port 5173
    port: 5173,
    // Fail instead of using another port
    strictPort: true,
    // Send every /api request to the API server (same origin, no CORS)
    proxy: { "/api": { target: "http://localhost:" + API_PORT, changeOrigin: false } },
  },
});
