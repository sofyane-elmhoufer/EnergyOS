
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const backend = { target: "http://127.0.0.1:8000", changeOrigin: true };

export default defineConfig({
  plugins: [react(), tailwindcss()],

  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,

    // Seules les routes utilisées par l'interface sont transmises à FastAPI
    // (les routes d'administration des datasets restent inaccessibles depuis le navigateur).
    proxy: {
      "^/api/analytics/(kpis|daily|filters|alerts|forecast)(\\?.*)?$": backend,
      // Espace Client : simulateur d'économies
      "^/api/simulation/(options|estimate|send-devis)(\\?.*)?$": backend,
      // Agent IA
      "^/api/agent/(chat|chat-file|advice)$": backend,
      // Page Settings : état du système
      "^/api/status$": backend,
      // Comptes, profils et dossiers clients
      "^/api/auth/(login|register|logout|me|password|roles)$": backend,
      "^/api/users(/technicians|/clients|/audit|/\\d+|/\\d+/(logout|overview))?(\\?.*)?$": backend,
      "^/api/projects(/mine(/\\d+(/study-request)?)?|/\\d+(/(detail|interactions|interventions))?)?$": backend,
      // Suivi client : espace client, interventions, échanges, relances, assistance, finances
      "^/api/client/space$": backend,
      "^/api/interventions(/\\d+(/confirm)?)?$": backend,
      "^/api/interactions/\\d+$": backend,
      "^/api/followups$": backend,
      "^/api/tickets(/\\d+)?$": backend,
      "^/api/admin/(finance|costs|performance)$": backend,
      // Modules Shelly du client (compte Shelly Cloud)
      "^/api/shelly(/connect|/devices/[A-Za-z0-9_-]+/(switch|stats|baseline))?(\\?.*)?$": backend,
    },
  },
});
