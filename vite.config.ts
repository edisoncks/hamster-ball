import { defineConfig } from 'vitest/config';
import pkg from './package.json';

declare const process: { env: Record<string, string | undefined> };

const commit = process.env.GITHUB_SHA?.trim();
const buildId = commit ? commit.slice(0, 7) : new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 12);

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_ID__: JSON.stringify(buildId),
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1600,
  },
  server: {
    host: '127.0.0.1',
  },
  preview: {
    host: '127.0.0.1',
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
