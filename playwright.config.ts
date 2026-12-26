import { defineConfig } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Only the config process starts servers. Workers inherit this path.
if (!process.env.TEST_WORKER_INDEX) {
  const root = mkdtempSync(join(tmpdir(), 'olla-e2e-'))
  process.env.OLLA_TEST_DATA = root
  process.on('exit', () => rmSync(root, { recursive: true, force: true }))
}
const modes = [
  'local',
  'browser',
  'temporary',
  'accounts --guests temporary',
  'accounts --guests browser',
  'accounts --account-storage browser',
  'accounts --account-storage temporary',
  'accounts --registration invite --guests temporary',
  'accounts --registration closed',
]
const chrome = process.env.OLLA_CHROME
export default defineConfig({
  testDir: './e2e',
  workers: 2,
  timeout: 30000,
  use: {
    baseURL: 'http://127.0.0.1:4291',
    channel: chrome,
    viewport: { width: 1366, height: 830 },
    trace: 'retain-on-failure',
  },
  webServer: modes.map((mode, index) => {
    const port = 4291 + index
    return {
      command:
        'target/debug/olla --port ' +
        port +
        ' --mode ' +
        mode +
        ' --data-dir "' +
        join(process.env.OLLA_TEST_DATA!, String(port)) +
        '"',
      url: 'http://127.0.0.1:' + port + '/api/session',
      timeout: 15000,
      reuseExistingServer: false,
    }
  }),
})
