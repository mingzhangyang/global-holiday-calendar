import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { injectAnnualDiscovery } from './shared/seo-annual.js'

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: 'annual-holiday-discovery',
    transformIndexHtml(html) {
      return injectAnnualDiscovery(html)
    },
  }],
  server: {
    proxy: {
      '/api': 'http://localhost:8787',
    },
  },
  test: {
    // e2e/ belongs to Playwright; Vitest only runs the unit suites.
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
  },
})
