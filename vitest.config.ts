import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [react(), tsconfigPaths()],
  test: {
    // Default env is Node (integration + unit). UI tests opt into jsdom
    // per-file with `// @vitest-environment jsdom`.
    environment: 'node',
    // Each integration test opens its own transaction and rolls back.
    // Serial-by-default keeps Neon connection use predictable while the
    // suite is small; flip to parallel later if test count grows.
    sequence: { concurrent: false },
    // Load .env so NEON_DEV_URL is available to integration tests.
    env: loadDotenvSync(),
    setupFiles: [],
    include: [
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'tests/**/*.test.ts',
    ],
  },
});

function loadDotenvSync(): Record<string, string> {
  // dotenv mutates process.env; we re-export only what the suite needs.
  // Keeping it inline avoids a separate test-bootstrap file.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('dotenv').config();
  return Object.fromEntries(
    Object.entries(process.env).filter(([, v]) => typeof v === 'string'),
  ) as Record<string, string>;
}
