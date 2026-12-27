import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { configDefaults, defineConfig } from 'vitest/config';

/** The game's named chunks, highest rank first (vite.config's codeSplitting groups: a higher one takes its modules first). */
export const CHUNKS = ['fflate', 'three', 'people', 'story', 'render'] as const;

/**
 * The chunk module `id` is named into, or null for one left to rolldown (it goes where it is imported from, index if
 * nowhere else). tests/build/chunks.test.ts holds each rule; the comments at codeSplitting below say why each is there.
 */
export function chunkOf(id: string): (typeof CHUNKS)[number] | null {
  return /[\\/]node_modules[\\/]three[\\/]examples[\\/]jsm[\\/]libs[\\/]fflate\.module\.js$/.test(id) ? 'fflate'
    : /[\\/]node_modules[\\/]three[\\/]/.test(id) ? 'three'
    : /[\\/]src[\\/]people[\\/]/.test(id) ? 'people'
    : /[\\/]src[\\/]story[\\/]/.test(id) && !/[\\/]src[\\/]story[\\/](?:ids|names|heard)\.ts$/.test(id) ? 'story'
    : /[\\/]src[\\/]render[\\/]/.test(id) ? 'render'
    : null;
}

/**
 * The commit the page is built from, in seven characters, for the title's build line and a problem report (src/ui/build.ts).
 * GitHub's own name for it where the build runs there, else git's; 'dev' with neither. The same commit gives the same
 * text wherever it is built, so a local build of a commit still names its files as the deployed one does.
 */
function buildId(): string {
  // The whole hash cut to seven both ways: git's own short form grows past seven where seven are not unique.
  const sha = process.env.GITHUB_SHA;
  if (sha) return sha.slice(0, 7);
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().slice(0, 7) || 'dev';
  } catch {
    return 'dev';
  }
}

export default defineConfig({
  server: { port: 5173 },
  define: { __BUILD__: JSON.stringify(buildId()) },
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
    {
      // Build only: the people's kit (src/render/baked/kit.bin, 4.04 MB) is emitted gzipped at rest, under 2 MB, so it travels
      // small whatever the host compresses (most hosts gzip JS but not .bin). The file keeps its name, assets/kit-<hash>.bin; the
      // asset is found by the file it came from, not by its name. The source file stays raw and the dev server serves it raw;
      // render/kitLoad inflates what starts with gzip's magic and takes anything else as it is. The config imports no game source.
      // The hand tools' props file (src/render/baked/props.bin, 5.07 MB) is gzipped the same way since 2026-12-17: though
      // mostly JPEG, it packs to 3.46 MB (32% less on every first visit; Cloudflare compresses no .bin), and render/propsLoad
      // inflates it with the kit's own inflateIfGzip.
      name: 'kit-gzip',
      apply: 'build',
      generateBundle(_options, bundle) {
        for (const item of Object.values(bundle)) {
          if (item.type !== 'asset' || !item.originalFileNames.some((f) => /(^|[\\/])src[\\/]render[\\/]baked[\\/](?:kit|props)\.bin$/.test(f))) continue;
          item.source = gzipSync(typeof item.source === 'string' ? Buffer.from(item.source) : item.source, { level: 9 });
        }
      },
    },
  ],
  build: {
    rollupOptions: {
      output: {
        // three.js goes in a chunk of its own (ruling P2-R38), so the game's own code is a chunk apart from it. The people's
        // words and routines (src/people, mostly its dialogue lines) go in a second one. Rolldown puts into that chunk the
        // modules src/people imports too (src/config, src/core's clock, grid, sectors, rng and layout, src/story's ids, names
        // and heard), and index imports them from it. The chunk imports nothing, so there is no circular chunk, and
        // index.html loads it at start with index and three, as all of it loaded inside index before.
        // (A chunk takes what its modules import along with it, so the groups are ranked: see the render chunk below.)
        // three's bundled fflate (render/kitLoad inflates the gzipped kit with it where DecompressionStream is missing) is a
        // chunk of its own, ahead of the three rule it sits under: it is imported dynamically, so only those browsers fetch it.
        // The story (src/story: its scenes, beats, missions and the endings' movies) is a third chunk of the game's own
        // code, since the redesign took index past its line. src/story is pure, so the chunk imports the people chunk and
        // nothing of index. The modules src/people itself imports from it (the ids, the names, what was heard) are left unnamed,
        // for rolldown to place with the people as before: named 'story', the two chunks would import each other
        // (tests/build/chunks.test.ts walks the imports and holds the list to them). The endings' table reads the script
        // (src/story/script) and src/people no longer reaches it (beta stage 01), so it is the story chunk's.
        // The renderer (src/render: the world's meshes, materials and shaders) is a fourth chunk of the game's own code
        // (beta build: the story's screens took index near its line). It imports three, the people, the story, the core
        // and the config, never index. Its group ranks below the others: a group takes what its modules import with it,
        // so ranked first it would swallow three (it did, as manualChunks); ranked last, three, the people and the story
        // are theirs before it reaches them.
        codeSplitting: {
          groups: CHUNKS.map((name, i) => ({ name, test: (id: string) => chunkOf(id) === name, priority: CHUNKS.length - i })),
        },
      },
    },
    // three.js alone minifies to about 663 kB, past the default 500 kB warning; the game's own code is split into index
    // (about 390 kB), render (about 470 kB), people (about 305 kB) and story (about 175 kB). Each stays under this limit, which is not to be
    // raised again: a chunk that outgrows it is split instead (and the graphics work's own line for index is 900 kB).
    chunkSizeWarningLimit: 1000,
  },
  // Worktrees inside the repo folder (.worktrees/) hold other branches' copies of the tests: never collect them.
  // On CI (GitHub's runners, about 3x slower than the M-series Macs the tests are timed on) a test gets 20 s rather than
  // vitest's 5 s default: several heavy tests take 2 s here and past 5 s there. A test that sets its own timeout keeps it.
  test: {
    environment: 'node',
    exclude: [...configDefaults.exclude, '.worktrees/**', '.claude/worktrees/**'],
    testTimeout: process.env.CI ? 20_000 : 5_000,
  },
});
