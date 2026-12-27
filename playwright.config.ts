import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  timeout: 45_000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:3000', browserName: 'chromium', screenshot: 'only-on-failure',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: ['--disable-dev-shm-usage','--no-sandbox'] } : {} },
  webServer: { command: 'npm start', url: 'http://127.0.0.1:3000', timeout: 30_000, reuseExistingServer: false },
  reporter: 'list',
});
