import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: { port: 5173 },
  build: {
    // three.js is the cause: alone it minifies to about 580 kB, so even split into its own chunk it trips the default
    // 500 kB warning, and the people bring in its glTF loader and animation system. The one bundle is about 890 kB
    // (250 kB gzipped).
    chunkSizeWarningLimit: 1000,
  },
  test: { environment: 'node' },
});
