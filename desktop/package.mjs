import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import metadata from './package.json' with { type: 'json' };
import checksums from 'electron/checksums.json' with { type: 'json' };

const { values } = parseArgs({ options: {
  dist: { type: 'string' }, platform: { type: 'string' }, arch: { type: 'string' }, 'steam-app-id': { type: 'string' },
} });
const root = import.meta.dirname;
const dist = resolve(values.dist ?? join(root, '..', 'dist'));
const platform = values.platform ?? process.platform;
const arch = values.arch ?? (platform === process.platform ? process.arch : 'x64');
const steamAppId = values['steam-app-id'] === undefined ? undefined : Number(values['steam-app-id']);
if (steamAppId !== undefined && (!Number.isInteger(steamAppId) || steamAppId < 1 || steamAppId > 0xffffffff)) {
  throw Error('Supply the assigned positive Steam AppID or omit --steam-app-id for standalone play.');
}
const binding = { win32: 'win64', darwin: 'osx', linux: 'linux64' }[platform];
if (!['win32', 'linux', 'darwin'].includes(platform) || !(arch === 'x64' || (platform === 'darwin' && arch === 'arm64'))) {
  throw Error('Supported targets are Windows x64, macOS arm64/x64 and Linux x64.');
}
if (platform === 'darwin' && process.platform !== 'darwin') throw Error('Build the macOS app on a Mac.');
const html = readFileSync(join(dist, 'index.html'), 'utf8');
if (!/src="\/assets\/index-[\w-]+\.js"/.test(html) || html.includes('/src/')) {
  throw Error('Build the production game before packaging.');
}

function stage({ buildPath }) {
  // Copy only runtime assets. Raw character models, dev pages and project files stay out of the bundle.
  const web = join(buildPath, 'web');
  function copy(relative) {
    const from = join(dist, relative);
    if (!lstatSync(from).isFile()) throw Error('Expected a regular asset at ' + relative);
    copyFileSync(from, join(web, relative));
  }
  mkdirSync(web);
  copy('index.html');
  copy('manifest.webmanifest');
  for (const folder of ['assets', 'voice/dev']) {
    mkdirSync(join(web, folder), { recursive: true });
    for (const name of readdirSync(join(dist, folder))) {
      if (/^[\w-]+\.(js|css|bin|m4a|mp3|mp4|webp|woff2|json)$/.test(name)) copy(join(folder, name));
    }
  }
  writeFileSync(join(buildPath, 'package.json'), JSON.stringify({ ...metadata, bundled: true, steamAppId }));
  if (!steamAppId) return;
  const module = 'node_modules/steamworks.js';
  const target = join(module, 'dist', binding);
  mkdirSync(join(buildPath, target), { recursive: true });
  for (const file of ['index.js', 'package.json', 'LICENSE']) {
    copyFileSync(join(root, module, file), join(buildPath, module, file));
  }
  for (const file of readdirSync(join(root, target))) {
    if (file.endsWith('.node') ? file.includes('-' + arch) : /\.(dll|dylib|so)$/.test(file)) {
      copyFileSync(join(root, target, file), join(buildPath, target, file));
    }
  }
}

// Unique output and staging root keep previous builds intact, including concurrent verification runs.
mkdirSync(join(root, 'dist'), { recursive: true });
const out = mkdtempSync(join(root, 'dist', 'build-'));
const [bundle] = await packager({
  dir: root, out, tmpdir: out, platform, arch, name: metadata.productName, appBundleId: 'game.unsupervised.desktop',
  electronVersion: metadata.devDependencies.electron, download: { checksums },
  prune: false, asar: steamAppId ? { unpackDir: 'node_modules/steamworks.js' } : true,
  ignore: file => !['', '/package.json', '/main.cjs', '/preload.cjs', '/saves.cjs', '/steam.cjs'].includes(file),
  afterCopy: [stage],
  extraResource: ['LICENSE', 'CREDITS.md'].map(file => join(root, '..', file)),
});
if (steamAppId && platform === 'win32') {
  copyFileSync(join(root, 'node_modules/steamworks.js/dist/win64/steam_api64.dll'), join(bundle, 'steam_api64.dll'));
}
if (platform === 'darwin') {
  // Renaming Electron's helpers changes their bundle metadata. Seal the generated bundles inside-out
  // for local execution with an ad hoc signature only. No identity, credentials or timestamp service.
  const app = join(bundle, metadata.productName + '.app');
  const frameworks = join(app, 'Contents', 'Frameworks');
  const sign = file => execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', '--timestamp=none', file]);
  for (const file of readdirSync(frameworks)) {
    if (/\.(app|framework)$/.test(file)) sign(join(frameworks, file));
  }
  sign(app);
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
}
console.log(bundle);
