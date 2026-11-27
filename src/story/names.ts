import { CONFIG } from '../config';

/** What a name may be: a letter, then letters, apostrophes, hyphens and spaces, up to CONFIG.NAME.max in all. */
export const NAME_PATTERN = /^[A-Za-z][A-Za-z' -]{0,15}$/;

/** The name as written, trimmed and with runs of spaces made one, or null if it is not a name. */
export function cleanName(raw: string): string | null {
  const name = raw.trim().replace(/ +/g, ' ');
  return name.length >= CONFIG.NAME.min && name.length <= CONFIG.NAME.max && NAME_PATTERN.test(name) ? name : null;
}

/** Text with `{name}` filled in: "newcomer" until there is a name. */
export function withName(text: string, name: string | null): string {
  return text.replaceAll('{name}', name ?? 'newcomer');
}
