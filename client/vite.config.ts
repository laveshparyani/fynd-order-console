/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const API_TARGET = process.env.API_URL ?? `http://localhost:${process.env.PORT ?? 4000}`;

export default defineConfig({
  plugins: [react()],
  server: {
    // Listen on all interfaces so the dev server is reachable through
    // GitHub Codespaces / container port forwarding.
    host: true,
    port: 5173,
    strictPort: true,
    // Codespaces forwards ports on *.app.github.dev; allow those Host headers.
    allowedHosts: ['.app.github.dev', '.githubpreview.dev', 'localhost'],
    proxy: {
      // The browser only ever talks to Vite; Vite forwards /api to Express.
      // This means no CORS and no hard-coded server URL in the client.
      '/api': { target: API_TARGET, changeOrigin: true },
    },
  },
  preview: {
    host: true,
    port: 4173,
    proxy: { '/api': { target: API_TARGET, changeOrigin: true } },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
  },
});
