import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  server: { port: 5173 },
  build: {
    rollupOptions: {
      output: {
        // three.js goes in a chunk of its own (ruling P2-R38), so the game's own code is a chunk apart from it.
        manualChunks: (id) => (/[\\/]node_modules[\\/]three[\\/]/.test(id) ? 'three' : null),
      },
    },
    // three.js alone, with the glTF loader and animation system the people bring in, minifies to about 670 kB, past the
    // default 500 kB warning; the game's own chunk is about 360 kB. Each stays under this limit, which is not to be
    // raised again: a chunk that outgrows it is split instead.
    chunkSizeWarningLimit: 1000,
  },
  // Worktrees inside the repo folder (.worktrees/) hold other branches' copies of the tests: never collect them.
  test: { environment: 'node', exclude: [...configDefaults.exclude, '.worktrees/**'] },
});
