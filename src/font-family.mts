/**
 * Normalize one CSS font-family name for comparison: trimmed, one level
 * of matching quotes removed, inner whitespace collapsed, lower-cased
 * (family matching is ASCII case-insensitive in CSS).
 *
 * @param name — a family name as CSS or a FontFace spells it
 * @returns the comparable form
 */
export function normalizeFamily(name: string): string {
  let s = name.trim();

  if (
    s.length >= 2 &&
    (s[0] === '"' || s[0] === "'") &&
    s[s.length - 1] === s[0]
  ) {
    s = s.slice(1, -1);
  }

  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Split a CSS font-family list into normalized family names, honouring
 * quotes (a quoted name may hold a comma).
 *
 * @param list — e.g. `'"Open Sans", Helvetica, sans-serif'`
 * @returns the normalized names, in order, empties dropped
 */
export function familiesOf(list: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote = '';

  for (const ch of list) {
    if (quote !== '') {
      cur += ch;

      if (ch === quote) {
        quote = '';
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }

  out.push(cur);

  return out.map(normalizeFamily).filter((f) => f !== '');
}
