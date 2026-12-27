import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';
const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
export default defineConfig({
  ...base,
  grep: /iPhone installation|responsive (375|430)|mobile map is lazy|opt-in, future forecast capture/,
  use: { ...base.use, ...iphone, browserName:'webkit', launchOptions:{} },
  outputDir: 'test-results/webkit',
});
