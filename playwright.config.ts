import { defineConfig } from '@playwright/test';

// Runs against the built site (npm run build first). Port 4442 is this project's local range.
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: { baseURL: 'http://localhost:4442/', locale: 'en-GB' },
  webServer: {
    command: 'npx vite preview --port 4442 --strictPort',
    url: 'http://localhost:4442/',
    reuseExistingServer: !process.env.CI,
  },
});
