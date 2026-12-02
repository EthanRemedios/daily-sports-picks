import { defineConfig } from '@playwright/test';

/**
 * End-to-end checks run against the production build in dist/, served by the
 * plain static server in scripts/serve.mjs. Run `npm run build` first
 * (`npm run test:e2e` does it for you).
 */
const PORT = 4173;

const phone = { browserName: 'chromium' as const, viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [['list']],
  timeout: 30_000,
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `node scripts/serve.mjs dist ${PORT}`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: 'phone', use: phone, testIgnore: /keyboard\.spec\.ts/ },
    { name: 'small-phone', use: { ...phone, viewport: { width: 320, height: 568 } }, testMatch: /layout\.spec\.ts/ },
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } }, testMatch: /keyboard\.spec\.ts/ },
  ],
});
