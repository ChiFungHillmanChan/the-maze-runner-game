import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: { port: 5173 },
  build: {
    // three.js is the cause: alone it minifies to about 580 kB, so even split into its own chunk it trips the default
    // 500 kB warning. The game itself is about 120 kB; the one bundle is about 700 kB (190 kB gzipped).
    chunkSizeWarningLimit: 800,
  },
  test: { environment: 'node' },
});
