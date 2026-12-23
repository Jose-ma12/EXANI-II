import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/tests/**/*.test.ts'],
    // Emulator tests need the Firestore emulator: they run with npm run test:emulator
    exclude: ['src/tests/emulator/**'],
    testTimeout: 20000,
  },
})
