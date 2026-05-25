import { FlatCompat } from '@eslint/eslintrc';

const compat = new FlatCompat({ baseDirectory: import.meta.dirname });

const config = [
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      // No console.* — use the pino logger from src/lib/pino.ts.
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  { ignores: ['.next/', 'node_modules/', 'db/migrations/', 'next-env.d.ts'] },
];

export default config;
