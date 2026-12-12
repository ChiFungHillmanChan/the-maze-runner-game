// The player-facing strings of src, for the translation catalogs (src/i18n). Walks every .ts file the game ships (not
// src/dev, not src/i18n) with the same AST reader tests/ip-names.test.ts's playerText uses, and keeps the strings a
// player reads: string literals, template literals and `'…' + x` chains, as catalog keys. A template's `${…}` and a
// chain's non-string parts become named slots: `${d.name}` reads `{name}`, anything else `{0}`, `{1}`… The keys a
// script line carries itself (`{p}`, `{del:3}`, `{n}`) stay as written.
//
// What is code, not text, is left out: console calls, imports, object keys, the arguments of DOM, storage and event
// calls, comparisons and `case` labels, TypeScript types, thrown errors (a developer's), shader source, CSS, and
// anything without a letter. What the heuristic still lets through that no player reads is listed in
// src/i18n/not-text.json, by key.
//
// Usage: node scripts/i18n-extract.mjs            prints the counts, and the keys missing from either catalog
//        node scripts/i18n-extract.mjs --json     the inventory as JSON on stdout ([{ key, file, line }])

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAst } from 'vite';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');

/** Folders and files no player reads: the dev pages, the translations themselves, debug-only keys and panels. */
const SKIP_PATHS = [
  'src/dev/',
  'src/i18n/',
  'src/core/i18n.ts',
  'src/core/baked/',
  'src/people/baked/',
  'src/game/debugKeys.ts',
  'src/ui/debug.ts',
  'src/ui/fpsCounter.ts',
  'src/vite-env.d.ts',
];

/** Calls whose string arguments are names for code: DOM lookups, classes, events, storage, regexps, media queries. */
const CODE_CALLS = new Set([
  'querySelector', 'querySelectorAll', 'getElementById', 'getElementsByClassName', 'getElementsByTagName', 'closest', 'matches',
  'add', 'remove', 'toggle', 'contains', 'replace', 'addEventListener', 'removeEventListener', 'dispatchEvent',
  'createElement', 'createElementNS', 'getAttribute', 'hasAttribute', 'removeAttribute', 'toggleAttribute', 'setProperty',
  'getPropertyValue', 'removeProperty', 'matchMedia', 'getItem', 'setItem', 'removeItem', 'getContext', 'getExtension',
  'RegExp', 'fetch', 'URL', 'Symbol', 'require', 'supports', 'postMessage', 'getUniformLocation', 'importScripts',
  'startsWith', 'endsWith', 'includes', 'indexOf', 'split', 'join', 'padStart', 'padEnd', 'replaceAll', 'has', 'get', 'delete',
  'Error', 'TypeError', 'RangeError', 'Event', 'CustomEvent', 'KeyboardEvent', 'PointerEvent', 'MouseEvent', 'Blob', 'Worker',
  'getObjectByName', 'fault', 'assert',
]);
/** setAttribute's names whose values a player reads (or a screen reader says). */
const SHOWN_ATTRS = new Set(['aria-label', 'title', 'placeholder', 'alt', 'aria-description', 'aria-roledescription', 'aria-valuetext', 'data-label']);
/** Object keys whose string values are code. */
const CODE_KEYS = new Set([
  'className', 'class', 'id', 'type', 'role', 'key', 'code', 'cssText', 'src', 'href', 'inputMode', 'autocomplete', 'rel', 'kind',
  'tag', 'cls', 'url', 'path', 'file', 'mode', 'easing', 'font', 'color', 'background', 'transform', 'event', 'signal', 'flag',
  'notFlag', 'node', 'next', 'npc', 'icon', 'glyph', 'slot', 'mime', 'format', 'lang', 'dir', 'cursor', 'display', 'position',
  'fontFamily', 'fontWeight', 'textAlign', 'pointerEvents', 'zIndex', 'width', 'height', 'top', 'left', 'right', 'bottom',
  'fragmentShader', 'vertexShader', 'shader', 'vert', 'frag', 'name_', 'storageKey', 'sound', 'clip', 'anim', 'mesh', 'bone',
]);

/** A tag: `<div class="x">`, `</span>`, `<path d="…"/>`. */
const MARKUP = /<\/?[a-zA-Z][\w-]*(?:\s[^<>]*)?\/?>/;

const isNode = (v) => typeof v === 'object' && v !== null && typeof v.type === 'string';

/** Shader source, CSS, a selector, a path or an identifier: no player reads these. */
export function looksLikeCode(s) {
  if (!/[A-Za-z]/.test(s)) return true;
  if (/#include|#define|#ifdef|#endif|\bgl_\w|\b(?:vec[234]|mat[234]|uniform|varying|attribute|sampler2D|void main)\b|;\s*$|;\s*\n/.test(s)) return true;
  if (/^\s*[.#]?[a-z][\w-]*(?:\s*[:>+~,]\s*|\s+)?[.#[]?[\w-]*\s*\{\s*(?:$|[\w-]+\s*:)/.test(s) || /\b(?:px|rem|vh|vw|deg)\b.*[;:]|^[a-z-]+:\s*[^ ]+;?$/.test(s)) return true; // CSS
  const bare = s.replace(/\{\w+\}/g, 'x');
  if (/^[a-z][\w-]*(?:\s+[a-z][\w-]*)*$/.test(bare) && /[a-z]-[a-z{]/.test(s)) return true; // a class list: 'dialogue dialogue-touch', `menu-cap menu-cap-${kind}`
  if (/^[\w$.-]*[./_$][\w$./-]*$/.test(s) && !/\s/.test(s)) return true; // 'a.b', 'x_y', 'path/to', '$x'
  if (/^(?:[A-Z][a-z]+){2,}\d*$/.test(s) || /^(?:Key[A-Z]|Digit\d|Numpad|Arrow(?:Up|Down|Left|Right)$|Shift(?:Left|Right)$|Control(?:Left|Right)$|Alt(?:Left|Right)$|Meta(?:Left|Right)$)/.test(s)) return true; // KeyE, ShiftLeft, PascalCase ids
  if (/px\b.*\b(?:serif|monospace|sans-serif|Menlo|Georgia|system-ui)\b/.test(s) || /^"[^"]+"(?:,\s*"[^"]+")+$/.test(s)) return true; // a font
  if (/^(?:rgba?|hsla?|url|linear-gradient|radial-gradient|var|calc|translate|rotate|scale|cubic-bezier)\(/.test(s)) return true;
  if (/^\[[\w-]+\]|^\d/.test(s) && !/\s[a-z]{3,}/.test(s)) return true;
  return false;
}

/** The test playerText uses: a space, or a leading capital. */
const readable = (s) => /\s/.test(s) || /^[A-Z]/.test(s);

/** A slot's name for an expression: the identifier, or a member's last name; null for anything else. */
function slotName(e) {
  if (e.type === 'Identifier') return e.name;
  if (e.type === 'MemberExpression' && !e.computed && e.property.type === 'Identifier') return e.property.name;
  if (e.type === 'CallExpression') return slotName(e.callee);
  if (e.type === 'ChainExpression') return slotName(e.expression);
  if (e.type === 'TSNonNullExpression' || e.type === 'TSAsExpression') return slotName(e.expression);
  return null;
}

/** Slots from expressions: names where they read as one (and differ), else numbers. */
function slots(exprs) {
  const names = exprs.map(slotName);
  const out = [];
  exprs.forEach((_, i) => {
    let n = names[i];
    if (n === null || !/^[a-zA-Z]\w*$/.test(n) || out.includes(n) || /^(?:p|p2|del)$/.test(n)) n = String(i);
    out.push(n);
  });
  return out;
}

/** A `+` chain's parts, left to right, or null if it holds no string literal. */
function chainParts(n) {
  const parts = [];
  const flat = (x) => {
    if (x.type === 'BinaryExpression' && x.operator === '+') { flat(x.left); flat(x.right); }
    else parts.push(x);
  };
  flat(n);
  return parts.some((p) => (p.type === 'Literal' && typeof p.value === 'string') || p.type === 'TemplateLiteral') ? parts : null;
}

function lineOf(source, at) {
  let line = 1;
  for (let i = 0; i < at && i < source.length; i++) if (source.charCodeAt(i) === 10) line++;
  return line;
}

/** The player-facing strings of one source text: [{ key, at }] (at: the offset of the node). */
export function textsOf(source) {
  const out = [];
  const push = (key, at) => {
    // Markup built as a string (an innerHTML template): what a player reads is the text between its tags, each piece
    // a text node of its own on the page, so each piece is a key.
    if (MARKUP.test(key)) {
      for (const piece of key.split(/<[^>]*>/)) {
        const t = piece.trim();
        if (/[A-Za-z]/.test(t.replace(/\{\w+\}/g, '')) && !looksLikeCode(t) && readable(t)) out.push({ key: t, at });
      }
      return;
    }
    if (!looksLikeCode(key.trim()) && readable(key.trim())) out.push({ key, at });
  };
  const keyOfTemplate = (t) => {
    const names = slots(t.expressions);
    return t.quasis.map((q, i) => (q.value.cooked ?? '') + (i < names.length ? `{${names[i]}}` : '')).join('');
  };
  const walk = (n, parent, parentKey) => {
    if (n.type.startsWith('TS') && n.type !== 'TSAsExpression' && n.type !== 'TSNonNullExpression' && n.type !== 'TSSatisfiesExpression') return;
    if (n.type === 'ImportDeclaration' || n.type === 'ExportAllDeclaration' || n.type === 'ImportExpression') return;
    if (n.type === 'ExportNamedDeclaration' && n.source) return;
    if (n.type === 'TaggedTemplateExpression') return;
    if (n.type === 'ThrowStatement') return;
    if (n.type === 'CallExpression' || n.type === 'NewExpression') {
      const c = n.callee;
      const obj = c.type === 'MemberExpression' ? c.object : null;
      if (obj?.type === 'Identifier' && obj.name === 'console') return;
      const name = c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' && !c.computed ? c.property.name : null;
      if (name === 'setAttribute') {
        const a0 = n.arguments[0];
        if (!(a0?.type === 'Literal' && SHOWN_ATTRS.has(a0.value))) return;
        walk(n.arguments[1], n, 'arguments');
        return;
      }
      if (name && CODE_CALLS.has(name)) {
        // Only the callee and non-string arguments are walked: an argument that is itself a call may hold text.
        walk(c, n, 'callee');
        for (const a of n.arguments) if (!(a.type === 'Literal' || a.type === 'TemplateLiteral')) walk(a, n, 'arguments');
        return;
      }
    }
    if (n.type === 'BinaryExpression' && ['===', '!==', '==', '!=', 'in', 'instanceof'].includes(n.operator)) return;
    if (n.type === 'SwitchCase') { for (const s of n.consequent) walk(s, n, 'consequent'); return; }
    if (n.type === 'Property' || n.type === 'PropertyDefinition' || n.type === 'MethodDefinition') {
      const k = n.key;
      const kname = k.type === 'Identifier' ? k.name : k.type === 'Literal' ? String(k.value) : null;
      if (n.computed) walk(k, n, 'key');
      if (kname && CODE_KEYS.has(kname) && n.value && (n.value.type === 'Literal' || n.value.type === 'TemplateLiteral')) return;
      if (n.value) walk(n.value, n, 'value');
      return;
    }
    if (n.type === 'MemberExpression' && n.computed) { walk(n.object, n, 'object'); if (n.property.type !== 'Literal') walk(n.property, n, 'property'); return; }
    if (n.type === 'BinaryExpression' && n.operator === '+') {
      const parts = chainParts(n);
      if (parts) {
        const exprs = parts.filter((p) => !(p.type === 'Literal' && typeof p.value === 'string') && p.type !== 'TemplateLiteral');
        const names = slots(exprs);
        let i = 0;
        let key = '';
        for (const p of parts) {
          if (p.type === 'Literal' && typeof p.value === 'string') key += p.value;
          else if (p.type === 'TemplateLiteral') key += keyOfTemplate(p);
          else key += `{${names[i++]}}`;
        }
        if (exprs.length === 0 || /[A-Za-z]/.test(key.replace(/\{\w+\}/g, ''))) push(key, n.start);
        for (const p of exprs) walk(p, n, 'chain');
        for (const p of parts) if (p.type === 'TemplateLiteral') for (const e of p.expressions) walk(e, p, 'expressions');
        return;
      }
    }
    if (n.type === 'Literal' && typeof n.value === 'string') { push(n.value, n.start); return; }
    if (n.type === 'TemplateLiteral') {
      const key = keyOfTemplate(n);
      if (/[A-Za-z]/.test(n.quasis.map((q) => q.value.cooked ?? '').join(''))) push(key, n.start);
      for (const e of n.expressions) walk(e, n, 'expressions');
      return;
    }
    for (const [k, v] of Object.entries(n)) {
      if (Array.isArray(v)) { for (const c of v) if (isNode(c)) walk(c, n, k); }
      else if (isNode(v)) walk(v, n, k);
    }
  };
  walk(parseAst(source, { lang: 'ts' }), null, null);
  return out;
}

function allFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...allFiles(p));
    else out.push(p);
  }
  return out;
}

/** The keys src/i18n/not-text.json lists: strings the heuristic keeps that no player reads. */
export function notText(root = ROOT) {
  const f = join(root, 'src', 'i18n', 'not-text.json');
  return new Set(existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : []);
}

/**
 * Words the heuristic cannot tell from code (a lone lower-case word a label shows by itself: 'breathing', the key
 * tables' 'or'), listed by hand in src/i18n/extra.json.
 */
export function extra(root = ROOT) {
  const f = join(root, 'src', 'i18n', 'extra.json');
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : [];
}

/** Every player-facing string in src, once each, in file order: [{ key, file, line }]. */
export function extract(root = ROOT) {
  const skip = notText(root);
  const seen = new Map();
  for (const key of extra(root)) seen.set(key, { key, file: 'src/i18n/extra.json', line: 0 });
  const files = allFiles(join(root, 'src'))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts'))
    .map((f) => relative(root, f).split(sep).join('/'))
    .filter((f) => !SKIP_PATHS.some((p) => f === p || f.startsWith(p)))
    .sort();
  for (const file of files) {
    const source = readFileSync(join(root, file), 'utf8');
    for (const { key, at } of textsOf(source)) {
      const k = key.trim();
      if (k === '' || skip.has(k) || seen.has(k)) continue;
      seen.set(k, { key: k, file, line: lineOf(source, at) });
    }
  }
  return [...seen.values()];
}

/** The slot and markup marks of a key, sorted: `{name}`, `{p}`, `{del:3}` and so on. */
export function marks(s) {
  return [...s.matchAll(/\{[a-zA-Z0-9]+\}/g)].map((m) => m[0]).sort();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const inv = extract();
  if (process.argv.includes('--json')) {
    process.stdout.write(JSON.stringify(inv, null, 1) + '\n');
  } else {
    const byDir = {};
    for (const e of inv) {
      const d = e.file.split('/').slice(0, 3).join('/');
      byDir[d] = (byDir[d] ?? 0) + 1;
    }
    console.log(`${inv.length} strings, ${inv.reduce((a, e) => a + e.key.length, 0)} characters`);
    for (const [d, n] of Object.entries(byDir).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(5)}  ${d}`);
    const langs = readdirSync(join(ROOT, 'src', 'i18n', 'catalog')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
    for (const lang of langs) {
      const f = join(ROOT, 'src', 'i18n', 'catalog', `${lang}.json`);
      const cat = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
      const missing = inv.filter((e) => !(e.key in cat));
      const keys = new Set(inv.map((e) => e.key));
      const stale = Object.keys(cat).filter((k) => !keys.has(k));
      console.log(`${lang}: ${inv.length - missing.length}/${inv.length} translated, ${stale.length} stale`);
    }
  }
}
