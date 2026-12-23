import { defineConfig } from 'vitest/config'

// Tests against the official Firestore emulator (npm run test:emulator)
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/tests/emulator/**/*.test.ts'],
    testTimeout: 60000,
    hookTimeout: 120000,
    // One file at a time: all of them share the same emulator database
    fileParallelism: false,
  },
})
