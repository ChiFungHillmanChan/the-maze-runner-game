// A source file's code without its comments, for the tests that read src as text (tests/purity.test.ts,
// tests/render/kitLoad.test.ts).

/**
 * Comments, then string literals, in one left-to-right pass, so a quote inside a comment or `//` inside a string is
 * read for what it is. A template literal keeps only its `${…}` parts, which are code. Regex literals are read as code,
 * so one holding a quote (none in these folders) would need this pass taught about them.
 */
export const TOKENS = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\[\s\S]|[^'\\\n])*'|"(?:\\[\s\S]|[^"\\\n])*"|`(?:\\[\s\S]|[^`\\])*`/g;
export const isComment = (t: string) => t.startsWith('/*') || t.startsWith('//');
export const codeOnly = (text: string, keepStrings: boolean) =>
  text.replace(TOKENS, (t) => {
    if (isComment(t)) return ' ';
    if (keepStrings) return t;
    return t.startsWith('`') ? ` ${(t.match(/\$\{[^}]*\}/g) ?? []).join(' ')} ` : '""';
  });
