import { readFileSync } from 'node:fs';
import { expect } from 'vitest';

/** The text of `src/<path>`. */
export function source(path: string): string {
  return readFileSync(new URL(`../../src/${path}`, import.meta.url), 'utf8');
}

/** main.ts's body of `async function <name>`, up to the next top-level closing brace. */
export function pageBody(name: string): string {
  const main = source('main.ts');
  const start = main.indexOf(`async function ${name}(`);
  expect(start, name).toBeGreaterThan(-1);
  return main.slice(start, main.indexOf('\n}\n', start));
}
