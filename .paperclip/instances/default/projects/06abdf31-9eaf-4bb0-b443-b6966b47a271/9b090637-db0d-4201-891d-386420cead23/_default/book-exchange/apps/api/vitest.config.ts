import { defineConfig } from 'vitest/config'
import { config } from 'dotenv'

// Load .env.test first so env vars are available before any module imports env.ts
config({ path: '.env.test', override: false })

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./tests/setup.ts'],
    testTimeout: 15_000,
  },
})
