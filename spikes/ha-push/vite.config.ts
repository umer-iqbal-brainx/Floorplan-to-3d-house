import { defineConfig } from "vite";

// Fixed port: HA's http.cors_allowed_origins must list http://localhost:5180,
// and the HA login flow uses this origin as client_id.
export default defineConfig({
  server: { port: 5180, strictPort: true, host: "localhost" },
});
