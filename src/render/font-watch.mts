/*
Which web-font events concern the glyph atlas (round 75.2).

The atlas rasters every label glyph with one CSS font list (the sheet's
`font-family`, via the store's `labelFont`).  A glyph rastered before its
face finished loading was drawn from the fallback face and stays cached,
so the renderer re-rasters when a face loads — and since a re-raster
clears the atlas, the shaping memo and every glyph run, it should happen
only for a face the atlas actually names.  These are the pure halves of
that decision, exported for `test/modules/font-watch.test.mjs`; the wiring
lives in `renderer/fonts.mts`.

Measured in Chromium (2026-09-28): a `loadingdone` event's `fontfaces`
report `family` *quoted* (`"Late Font"`), and `document.fonts.check()`
answers true for a family the set does not hold at all — so a face
loaded with `face.load()` before `document.fonts.add( face )` is
invisible to `check()` until it is added, and its add fires no event.
*/

import { familiesOf, normalizeFamily } from '../font-family.mjs';
export { familiesOf, normalizeFamily } from '../font-family.mjs';

/**
 * Whether a set of loaded faces touches the atlas font list — the
 * `loadingdone` filter.  **Conservative**: a missing, non-array or empty
 * face list answers true (re-raster as before round 75), so a browser
 * whose event carries no readable payload loses nothing but the saving.
 *
 * @param faces — the event's `fontfaces`, or whatever stands in for it
 * @param fontList — the atlas's CSS font-family list
 * @returns true when a re-raster is warranted
 */
export function facesTouchFont(faces: unknown, fontList: string): boolean {
  if (!Array.isArray(faces) || faces.length === 0) {
    return true;
  }

  const wanted = new Set(familiesOf(fontList));

  for (const face of faces) {
    const family = (face as { family?: unknown } | null)?.family;

    if (typeof family !== 'string' || wanted.has(normalizeFamily(family))) {
      return true; // an unreadable entry is treated like no payload
    }
  }

  return false;
}

/**
 * Whether a font string is settled for rastering — every face it names
 * that the page's FontFaceSet holds has loaded.  True where there is no
 * FontFaceSet to ask (a worker, Node) and for a string `check()` refuses,
 * so a caller that marks the atlas provisional on false never does so on
 * a guess.
 *
 * @param font — a CSS `font` shorthand, as the atlas canvas is set to
 * @returns false only when the set says a named face is still unloaded
 */
export function fontSettled(font: string): boolean {
  const fonts = typeof document !== 'undefined' ? document.fonts : undefined;

  if (fonts == null || typeof fonts.check !== 'function') {
    return true;
  }

  try {
    return fonts.check(font);
  } catch {
    return true;
  }
}
