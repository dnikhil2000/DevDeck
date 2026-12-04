import { defineConfig } from '@playwright/test'

const hostedMock = process.env.DEVDECK_MOCK_TEST_URL

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: hostedMock ? '**/public-mock.pw.ts' : '**/*.pw.ts',
  use: {
    baseURL: hostedMock || 'http://127.0.0.1:4176',
    channel: process.env.DEVDECK_PLAYWRIGHT_CHANNEL || undefined,
  },
  webServer: hostedMock
    ? undefined
    : {
        command: 'node .output/server/index.mjs',
        env: { NITRO_HOST: '127.0.0.1', NITRO_PORT: '4176' },
        url: 'http://127.0.0.1:4176',
        reuseExistingServer: false,
        timeout: 60000,
      },
})
