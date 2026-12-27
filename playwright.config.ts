import { defineConfig } from '@playwright/test';

const PORT = 4329;
const SITE = 'node_modules/.tmp/e2e-site';

/**
 * Runs the main path in an installed Chrome. The site is built without the
 * cloud variables, so it works on local demo data and never reaches the cloud.
 */
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'node_modules/.tmp/e2e-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  workers: 2,
  timeout: 40_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: 'chrome',
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 10_000,
    // Software rendering for the 3D watch on machines without a graphics card
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    {
      name: 'phone',
      use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    },
  ],
  webServer: {
    command: `npx vite build --outDir ${SITE} --emptyOutDir && npx vite preview --port ${PORT} --strictPort --outDir ${SITE}`,
    url: `http://localhost:${PORT}`,
    timeout: 90_000,
    env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_PUBLISHABLE_KEY: '', BASE_PATH: '/' },
  },
});
