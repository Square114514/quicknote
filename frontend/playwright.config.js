import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:43137'
export default defineConfig({
  testDir: './e2e',
  use: { baseURL },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { viewport: { width: 375, height: 812 } } },
  ],
  webServer: {
    command: 'node ../backend/scripts/browser-test.js',
    url: baseURL + '/api/health',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 3000 },
  },
})
