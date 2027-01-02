import { defineConfig } from "@playwright/test";
import { SESSION } from "./e2e/giris.ts";

/** Uçtan uca testler docker-compose.yml kurulumunda, iki simülatörle çalışır. */
export default defineConfig({
  testDir: "e2e",
  workers: 1, // hepsi aynı simülatörleri kullanıyor
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.NETWATCH_URL ?? "http://localhost:8090",
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "giriş", testMatch: "giris.setup.ts" },
    { name: "panel", dependencies: ["giriş"], use: { storageState: SESSION } },
  ],
});
