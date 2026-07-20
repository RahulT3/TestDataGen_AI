// @ts-check
const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests/playwright',
  timeout: 60000,
  retries: 1,
  workers: 2,
  reporter: [
    ['list'],
    ['html', { outputFolder: './reports/playwright-report', open: 'never' }],
    ['json', { outputFile: './reports/playwright-results.json' }],
  ],
  use: {
    baseURL: process.env.TEST_BASE_URL || 'http://localhost:4000',
    extraHTTPHeaders: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  },
  projects: [
    {
      name: 'API Tests (chromium)',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  // Start the server before tests run
  webServer: {
    command: 'node src/api/server.js',
    port: 4000,
    timeout: 30000,
    reuseExistingServer: true,
    env: {
      NODE_ENV: 'test',
      LLM_PROVIDER: 'mock',
      PORT: '4000',
      LOG_LEVEL: 'warn',
      LOG_FILE: 'false',
    },
  },
});
