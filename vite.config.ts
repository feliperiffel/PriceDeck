import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: 'src/web',
  base: './', // ingress serves the app under a path that is not known in advance
  plugins: [
    react(),
    {
      name: 'sql-as-text',
      enforce: 'pre',
      load: (id) => (id.endsWith('.sql') ? `export default ${JSON.stringify(readFileSync(id, 'utf8'))}` : null),
    },
  ],
  build: { outDir: '../../dist/web', emptyOutDir: true, assetsInlineLimit: 0 },
  test: { root: '.', include: ['tests/**/*.test.ts'] },
});
