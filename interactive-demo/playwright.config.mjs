import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [
    ['list'],
    ['json', { outputFile: process.env.MYTHIC_TEST_REPORT || 'test-results/browser-results.json' }],
  ],
  use: {
    browserName: 'chromium',
    channel: process.env.MYTHIC_BROWSER_CHANNEL || undefined,
    offline: true,
    contextOptions: { reducedMotion: 'reduce' },
    actionTimeout: 8_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
});
