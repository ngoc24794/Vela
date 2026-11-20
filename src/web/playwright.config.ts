import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  use: {
    baseURL: "http://127.0.0.1:4173",
    headless: true,
    channel: "msedge",
    viewport: { width: 1440, height: 900 }
  },
  webServer: {
    command: "npm run dev -- --port 4173 --host 127.0.0.1",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
    env: {
      VITE_USE_MOCK: process.env.VELA_E2E_LIVE === "true" ? "false" : "true",
      VELA_API_URL: process.env.VELA_API_URL || "http://localhost:8080"
    }
  }
});
