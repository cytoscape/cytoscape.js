import { familiesOf } from '../font-family.mjs';
import * as sans from './sans-metrics.mjs';
import * as mono from './mono-metrics.mjs';
interface FontMetricsInput {
  family: string;
  size: number;
}

export const SANS_FACE = 'cy-sans-serif';
export const MONO_FACE = 'cy-monospace';
export type BundledFace = typeof SANS_FACE | typeof MONO_FACE;

const fontMetrics = { [SANS_FACE]: sans, [MONO_FACE]: mono };
const fontData = {
  [SANS_FACE]: () => import('./sans-data.mjs').then(({ default: uri }) => uri),
  [MONO_FACE]: () => import('./mono-data.mjs').then(({ default: uri }) => uri),
};

const firstFamily = (family: string): string =>
  family === SANS_FACE || family === MONO_FACE
    ? family
    : (familiesOf(family)[0] ?? '');
const isBundledFace = (name: string): name is BundledFace =>
  name === SANS_FACE || name === MONO_FACE;

/** Recognize the primary face when it is one of the bundled fonts. */
export function bundledFace(family: string): BundledFace | undefined {
  const first = firstFamily(family);
  return isBundledFace(first) ? first : undefined;
}

/** List the bundled faces explicitly named in a CSS stack. */
export function bundledFaces(family: string): BundledFace[] {
  return Array.from(new Set(familiesOf(family).filter(isBundledFace)));
}

/** Append a generic fallback to an unqualified bundled family. */
export function fontStack(family: string): string {
  const face = bundledFace(family);
  if (face == null || family.includes(',')) return family;
  return face === MONO_FACE ? `${family}, monospace` : `${family}, sans-serif`;
}

/** Look up a bundled glyph advance in model pixels. */
export function builtinAdvance(
  character: string,
  font: FontMetricsInput,
): number | undefined {
  const face = bundledFace(font.family);
  return face == null
    ? undefined
    : fontMetrics[face].advanceOf(character, font);
}

/** Estimate a missing advance from the nearest bundled profile. */
export function estimateAdvance(
  character: string,
  font: FontMetricsInput,
): number {
  const metrics = firstFamily(font.family) === 'monospace' ? mono : sans;
  return metrics.advanceOf(character, font) ?? font.size * 0.54;
}

/** Return the headless alphabetic baseline for the selected family. */
export function builtinAscent(font: FontMetricsInput): number {
  const face = bundledFace(font.family) ?? SANS_FACE;
  return fontMetrics[face].ascent * font.size;
}

const loadedUris = new Map<BundledFace, string>();

/** Read the data URL of a face whose bytes are already available. */
export function readyBundledUri(face: BundledFace): string | undefined {
  return loadedUris.get(face);
}

/** Load the data URL for a bundled face. */
export async function bundledFontUri(face: BundledFace): Promise<string> {
  const ready = readyBundledUri(face);
  if (ready != null) return ready;
  const uri = await fontData[face]();
  loadedUris.set(face, uri);
  return uri;
}

/** Return the current page or worker font set. */
export function availableFonts(): FontFaceSet | undefined {
  if (typeof document !== 'undefined') return document.fonts;
  return (globalThis as typeof globalThis & { fonts?: FontFaceSet }).fonts;
}

const loadedBySet = new WeakMap<FontFaceSet, Map<BundledFace, Promise<void>>>();

/** Register a bundled face once per font set and wait until it loads. */
export function loadBundledFont(face: BundledFace): Promise<void> | undefined {
  const fonts = availableFonts();
  if (fonts == null || typeof FontFace === 'undefined') return undefined;

  let loaded = loadedBySet.get(fonts);
  if (loaded == null) {
    loaded = new Map();
    loadedBySet.set(fonts, loaded);
  }

  let pending = loaded.get(face);
  if (pending == null) {
    pending = bundledFontUri(face).then(async (uri) => {
      const fontFace = new FontFace(face, `url("${uri}") format("woff2")`);
      fonts.add(fontFace);
      try {
        await fontFace.load();
      } catch (error) {
        fonts.delete(fontFace);
        throw error;
      }
    });
    loaded.set(face, pending);
  }

  return pending;
}
