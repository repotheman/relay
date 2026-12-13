import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/browser',
  timeout: 45_000,
  use: {
    baseURL: 'http://localhost:3200',
    permissions: ['camera', 'microphone'],
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
  webServer: {
    command: 'node scripts/browser-test-server.cjs',
    url: 'http://localhost:3200',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
