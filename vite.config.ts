import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  server: { port: 5173 },
  plugins: [
    {
      // Dev only (it is not in the build): a shots URL with look=1 is served by the base look page (baselook.html), look=maze by the maze's (mazelook.html),
      // so scripts/shots.mjs, which opens the front page, shoots it unchanged. The rule is src/dev/look.ts's lookRoute,
      // loaded by the server when a look= request comes (the config itself imports no source).
      name: 'look-page',
      apply: 'serve',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (!req.url?.includes('look=')) return next();
          server.ssrLoadModule('/src/dev/look.ts').then(
            (m) => {
              const to = (m.lookRoute as (url: string) => string | null)(req.url!);
              if (to) req.url = to;
              next();
            },
            next,
          );
        });
      },
    },
  ],
  build: {
    rollupOptions: {
      output: {
        // three.js goes in a chunk of its own (ruling P2-R38), so the game's own code is a chunk apart from it.
        manualChunks: (id) => (/[\\/]node_modules[\\/]three[\\/]/.test(id) ? 'three' : null),
      },
    },
    // three.js alone minifies to about 606 kB, past the default 500 kB warning; the game's own chunk (the people now come
    // from a baked kit, not glTF files) is about 669 kB. Each stays under this limit, which is not to be raised again:
    // a chunk that outgrows it is split instead.
    chunkSizeWarningLimit: 1000,
  },
  // Worktrees inside the repo folder (.worktrees/) hold other branches' copies of the tests: never collect them.
  test: { environment: 'node', exclude: [...configDefaults.exclude, '.worktrees/**'] },
});
