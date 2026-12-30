import path from 'path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Standalone vitest config: the app's vite.config.ts requires workflow env
// vars (PORT, BASE_PATH) that are absent when running unit tests.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
    },
    dedupe: ['react', 'react-dom'],
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: ['src/pages/cafe-restaurant/menu-import/SpreadsheetImportWizard.browser.test.tsx', 'src/pages/marketing/repo-landing/restaurant-onboarding.browser.test.tsx', 'src/pages/marketing/repo-landing/landing-lower.browser.test.tsx', 'src/pages/marketing/repo-landing/landing-compact.browser.test.tsx'],
    css: false,
  },
});
