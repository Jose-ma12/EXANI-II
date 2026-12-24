import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

// Frontend unit tests in a simulated browser (jsdom); they never call the real API
export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    include: ['src/tests/**/*.test.ts'],
    css: false,
  },
})
