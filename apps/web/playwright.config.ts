import { defineConfig } from '@playwright/test';

/** Runs the built site against the real API and database, with a scripted model. */
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  use: { baseURL: 'http://127.0.0.1:3100', channel: process.env.CI ? undefined : 'chrome', trace: 'retain-on-failure' },
  webServer: {
    command: 'node ../api/dist/main.js',
    url: 'http://127.0.0.1:3100/api/health',
    reuseExistingServer: !process.env.CI,
    env: { LLM_SCRIPTED: '1', API_PORT: '3100', LIVE_REQUESTS_PER_DAY: '1000000' },
    timeout: 180_000,
  },
});
