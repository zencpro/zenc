import { defineConfig, devices } from "@playwright/test";

import { getE2EWebBaseUrl } from "./src/lib/testing/e2e-web";

// CI (.github/workflows/verify.yml, job `e2e`) runs the default Chromium project against the static export. PLAYWRIGHT_ENGINES=all runs the
// three engines (a manual pre-deploy check, not part of CI); the default stays one project.
// Needs the engines: `npx playwright install firefox webkit` (WebKit also needs the `libavif16` system package on Ubuntu).
// Run it as: static export served on 4173 (`CI=1 npm run e2e:export`, `node scripts/serve-web-static.mjs .e2e-dist 4173`), `.env.local` moved
// aside (its LAN Supabase URL is inlined by Expo and breaks every signed-in spec), and NO PLAYWRIGHT_TEST_BASE_URL: the shop is the first
// label of the host (shop-a.localhost); a bare `localhost` shows the "open your business's link" gate.
//   PLAYWRIGHT_ENGINES=all npx playwright test --project=webkit    (or --project=firefox)
const engines = process.env.PLAYWRIGHT_ENGINES === "all";

export default defineConfig({
  projects: engines
    ? [
        { name: "chromium", use: { ...devices["Desktop Chrome"] } },
        { name: "firefox", use: { ...devices["Desktop Firefox"] } },
        { name: "webkit", use: { ...devices["Desktop Safari"] } },
      ]
    : undefined,
  testDir: "./tests/e2e",
  retries: 0,
  // CI uploads the HTML report and the traces of failed tests as an artifact.
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_TEST_BASE_URL ?? getE2EWebBaseUrl(),
    // The app follows the browser language; pin English so the existing specs stay deterministic.
    locale: "en-US",
    // A registered service worker can interfere with the page.route mocks every spec relies on; only pwa.web.spec.ts opts in.
    serviceWorkers: "block",
    trace: "retain-on-failure",
  },
});
