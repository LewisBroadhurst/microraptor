import { defineConfig, devices } from '@playwright/test';
import { KINDS, NEXT, PORTS, siteOf } from './test/sites.mjs';

const CI = !!process.env.CI;

export default defineConfig({
  testDir: 'test',
  fullyParallel: true,
  forbidOnly: CI,
  // A test that needs its second go still shows as flaky.
  retries: CI ? 1 : 0,
  workers: CI ? 2 : 3,
  timeout: 60_000,
  reporter: CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure' },
  webServer: KINDS.map((kind, i) => ({
    command: `node ${NEXT} start --port ${PORTS[i]}`, cwd: siteOf(kind), url: `http://localhost:${PORTS[i]}`, reuseExistingServer: false,
    stderr: 'ignore', // Some tests make the server fail on purpose.
  })),
  projects: [
    { name: 'install', testMatch: 'install.spec.mjs', use: devices['Desktop Chrome'] },
    { name: 'chromium', testMatch: 'features.spec.mjs', use: devices['Desktop Chrome'] },
    { name: 'webkit', testMatch: 'features.spec.mjs', use: devices['Desktop Safari'] },
  ],
});
