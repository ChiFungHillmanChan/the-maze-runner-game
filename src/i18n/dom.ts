import { lang, misses, onLangChange, tr, type Lang } from '../core/i18n';

// The interface's text, translated where it reaches the page: a MutationObserver over the page translates every text
// node and every read-aloud attribute (aria-label, title, placeholder, alt) the code writes in English, as it lands.
// Each node keeps its English, so a change of language puts every label on show into the new one at once, and back
// into English. Text that is typed out letter by letter (the dev's captions, a keepsake's hint) or that a player wrote
// (their name) sits under `translate="no"` and is left alone; such text is translated where it is made (tr).

/** The attributes a player reads or hears. */
const ATTRS = ['aria-label', 'title', 'placeholder', 'alt'] as const;
const LEAVE = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CODE', 'NOSCRIPT']);
/** Fields whose value is the player's own: left alone, but their placeholder and labels are translated. */
const FIELDS = new Set(['TEXTAREA', 'INPUT']);
const LATIN = /[A-Za-z]/;

interface Kept {
  en: string;
  shown: string;
}

const texts = new WeakMap<Text, Kept>();
const attrs = new WeakMap<Element, Map<string, Kept>>();

/** Whether the element (or what holds it) asks to be left as written. */
function leftAlone(el: Element | null): boolean {
  if (el === null) return false;
  if (LEAVE.has(el.tagName)) return true;
  return el.closest('[translate="no"],[contenteditable="true"]') !== null;
}

function doText(t: Text): void {
  const data = t.data;
  const kept = texts.get(t);
  if (kept !== undefined && data === kept.shown) return; // as we left it
  if (kept === undefined && (lang() === 'en' || !LATIN.test(data))) return; // nothing to do, nothing to keep
  if (leftAlone(t.parentElement)) return;
  const shown = tr(data);
  texts.set(t, { en: data, shown });
  if (shown !== data) t.data = shown;
}

function doAttr(el: Element, name: string): void {
  const value = el.getAttribute(name);
  if (value === null) return;
  let map = attrs.get(el);
  const kept = map?.get(name);
  if (kept !== undefined && value === kept.shown) return;
  if (kept === undefined && (lang() === 'en' || !LATIN.test(value))) return;
  if (leftAlone(FIELDS.has(el.tagName) ? el.parentElement : el)) return; // a field's own labels, not its value
  const shown = tr(value);
  if (!map) attrs.set(el, (map = new Map()));
  map.set(name, { en: value, shown });
  if (shown !== value) el.setAttribute(name, shown);
}

/** Every text node and attribute under `root`. */
function doTree(root: Node): void {
  if (root.nodeType === 3) {
    doText(root as Text);
    return;
  }
  if (root.nodeType !== 1 && root.nodeType !== 11) return;
  if (root.nodeType === 1 && leftAlone(root as Element)) return;
  const doc = root.ownerDocument ?? (root as Document);
  const walker = doc.createTreeWalker(root, 0x1 | 0x4, {
    acceptNode: (n) => {
      if (n.nodeType === 1 && FIELDS.has((n as Element).tagName)) for (const a of ATTRS) if ((n as Element).hasAttribute(a)) doAttr(n as Element, a);
      return (n.nodeType === 1 && LEAVE.has((n as Element).tagName)) || (n.nodeType === 1 && (n as Element).getAttribute('translate') === 'no') ? 2 : 1;
    },
  });
  for (let n: Node | null = walker.currentNode; n !== null; n = walker.nextNode()) {
    if (n.nodeType === 3) doText(n as Text);
    else if (n.nodeType === 1) for (const a of ATTRS) if ((n as Element).hasAttribute(a)) doAttr(n as Element, a);
  }
}

/** An element's read-aloud attributes back into their English, then into `l`. */
function redoAttrs(el: Element, l: Lang): void {
  for (const a of ATTRS) {
    const value = el.getAttribute(a);
    if (value === null) continue;
    let map = attrs.get(el);
    const kept = map?.get(a);
    const en = kept !== undefined && value === kept.shown ? kept.en : value;
    const shown = l === 'en' ? en : tr(en);
    if (!map) attrs.set(el, (map = new Map()));
    map.set(a, { en, shown });
    if (value !== shown) el.setAttribute(a, shown);
  }
}

/** Puts every kept node back into its English, then into `l` (a change of language). */
function redo(root: Node, l: Lang): void {
  const doc = root.ownerDocument ?? (root as Document);
  const walker = doc.createTreeWalker(root, 0x1 | 0x4, {
    acceptNode: (n) => {
      if (n.nodeType === 1 && FIELDS.has((n as Element).tagName)) redoAttrs(n as Element, l);
      return (n.nodeType === 1 && LEAVE.has((n as Element).tagName)) || (n.nodeType === 1 && (n as Element).getAttribute('translate') === 'no') ? 2 : 1;
    },
  });
  for (let n: Node | null = walker.currentNode; n !== null; n = walker.nextNode()) {
    if (n.nodeType === 3) {
      const t = n as Text;
      const kept = texts.get(t);
      const en = kept !== undefined && t.data === kept.shown ? kept.en : t.data;
      if (kept === undefined && !LATIN.test(en)) continue;
      const shown = l === 'en' ? en : tr(en);
      texts.set(t, { en, shown });
      if (t.data !== shown) t.data = shown;
    } else if (n.nodeType === 1) redoAttrs(n as Element, l);
  }
}

/** An element's text as the code wrote it, in English: each translated text node read as its kept English. */
export function englishText(el: Element): string {
  const walker = el.ownerDocument.createTreeWalker(el, 0x4);
  let out = '';
  for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
    const t = n as Text;
    const kept = texts.get(t);
    out += kept !== undefined && t.data === kept.shown ? kept.en : t.data;
  }
  return out;
}

/** The `lang` attribute for `l`: the CSS picks the Chinese fonts by it. */
export const htmlLang = (l: Lang): string => (l === 'en' ? 'en' : l);

/**
 * Starts translating `doc`'s page: what is there now, everything written from now on, and all of it again at each
 * change of language (the tab's title too, and <html lang>). Returns the stop.
 */
export function installDomTranslator(doc: Document): () => void {
  const root = doc.body;
  // A dev build shows what a play-through in Chinese still met in English (the browser checks read it).
  if (import.meta.env.DEV) {
    const g = globalThis as { __i18nMisses?: Set<string>; __i18nText?: (el: Element) => string };
    g.__i18nMisses = misses;
    g.__i18nText = englishText; // the smoke finds buttons by their English in any language
  }
  const title = doc.title;
  const apply = (l: Lang): void => {
    doc.documentElement.lang = htmlLang(l);
    doc.title = l === 'en' ? title : tr(title);
  };
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') doText(r.target as Text);
      else if (r.type === 'attributes') doAttr(r.target as Element, r.attributeName!);
      else for (const n of r.addedNodes) if (n.isConnected) doTree(n);
    }
  });
  observer.observe(root, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: [...ATTRS] });
  apply(lang());
  if (lang() !== 'en') doTree(root);
  // After the other listeners: a pane that rebuilds itself in the new language (Settings' key tables) has done so before
  // the page is walked, so its old English is not translated in pieces (nor logged as misses) on its way out.
  const off = onLangChange((l) => {
    apply(l);
    queueMicrotask(() => {
      if (lang() !== l) return;
      redo(root, l);
      observer.takeRecords(); // our own writes
    });
  });
  return () => {
    off();
    observer.disconnect();
  };
}
