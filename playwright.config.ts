import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  timeout: 120000,
  workers: 1,
  fullyParallel: false,
  use: {
    baseURL: 'http://127.0.0.1:5188',
    channel: 'msedge',
    headless: true,
    trace: 'retain-on-failure',
  },
  reporter: [['list']],
  outputDir: 'test-results',
});
