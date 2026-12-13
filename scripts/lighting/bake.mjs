// Run node scripts/lighting/bake.mjs after changing house forms, major furniture, lights or the solver.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const { module } = await runnerImport(fileURLToPath(new URL('rooms.ts', import.meta.url)), { configFile: false, root });
const data = JSON.stringify(module.bakeIrradiance(), null, 2) + '\n';
writeFileSync(new URL('../../src/render/base/irradiance.json', import.meta.url), data);
console.log('Baked interior probes (' + data.length + ' bytes)');
