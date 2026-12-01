import { readFileSync } from 'node:fs';

// The stylesheet's block structure, for the layout tests that read styles.css as text (Node has no CSS engine): how
// deep in blocks each character sits, so a test can tell a top-level rule from one inside a media query.

/** The entry stylesheet's imports, in order (`@import './styles/x.css';`), as paths relative to src/ui. */
export const STYLE_IMPORTS: readonly string[] = [
  ...readFileSync(new URL('../../src/ui/styles.css', import.meta.url), 'utf8').matchAll(/^@import '([^']+)';$/gm),
].map((m) => m[1]);

/** The game's stylesheet as the browser gets it: the entry with each import inlined, in order. */
export const STYLES = STYLE_IMPORTS.map((p) => readFileSync(new URL(`../../src/ui/${p}`, import.meta.url), 'utf8')).join('');

/**
 * `depth[i]` is how many blocks are open at character `i` (0 at the top level; a block's own braces count at the depth
 * outside it). Braces in comments and strings are not counted. `unclosed` is how many are still open at the end, and
 * `stray` how many closing braces came with none open: both 0 in a sound sheet.
 */
export function cssDepth(css: string): { depth: Int32Array; unclosed: number; stray: number } {
  const depth = new Int32Array(css.length);
  let d = 0, stray = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      const stop = end < 0 ? css.length : end + 2;
      depth.fill(d, i, stop);
      i = stop - 1;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c && css[j] !== '\n') j += css[j] === '\\' ? 2 : 1;
      const stop = Math.min(j + 1, css.length);
      depth.fill(d, i, stop);
      i = stop - 1;
    } else if (c === '{') {
      depth[i] = d++;
    } else if (c === '}') {
      if (d === 0) stray++;
      else d--;
      depth[i] = d;
    } else {
      depth[i] = d;
    }
  }
  return { depth, unclosed: d, stray };
}

/** Where each rule with exactly this selector starts (its selector at the start of a line, maybe indented). */
export function ruleHeads(css: string, selector: string): number[] {
  const head = new RegExp(`^ *${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{`, 'gm');
  return [...css.matchAll(head)].map((m) => m.index + m[0].length - 1); // at its opening brace
}

/** The head of the block that holds character `i` ("@media (max-height: 500px)"), or null at the top level. */
export function enclosingBlock(css: string, depth: Int32Array, i: number): string | null {
  const d = depth[i];
  if (d === 0) return null;
  for (let j = i - 1; j >= 0; j--) {
    if (css[j] === '{' && depth[j] === d - 1) return css.slice(css.lastIndexOf('\n', j) + 1, j).trim();
  }
  return null;
}

/**
 * The parts of the run's UI that a filming scene puts away, as the one rule that does it names them (14-scene-touch.css):
 * the class names in `.game-ui:has(> .cutscene.filming:not([hidden])) > :is(...)`, which must set `display: none`. Empty
 * when the sheet has no such rule. Only a scene's frame sets `filming` on the overlay (cutscene.test.ts); a line said in
 * play shows the overlay without it.
 */
export function filmedAway(css: string = STYLES): string[] {
  const rule = /^\.game-ui:has\(> \.cutscene\.filming:not\(\[hidden\]\)\) > :is\(([^)]*)\) \{\s*display: none;\s*\}/m.exec(css);
  return rule ? rule[1].split(',').map((c) => c.trim().replace(/^\./, '')) : [];
}
