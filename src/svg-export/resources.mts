import { imageDataSize } from './image-size.mjs';
import { GROUP_NODES } from '../contract.mjs';
import type { Core } from '../core.mjs';
import { IMAGE_READY } from '../image-registry.mjs';
import type { ImageEntry } from '../image-registry.mjs';
import {
  availableFonts,
  bundledFaces,
  readyBundledUri,
  bundledFontUri,
  fontStack,
  loadBundledFont,
} from '../fonts/builtin.mjs';
import type { BundledFace } from '../fonts/builtin.mjs';
import { waitForResources } from '../export-resources.mjs';
import type { ExportWarning, SvgExportOptions } from '../public-types.mjs';

const IMAGE_DATA = /^data:image\/[a-z0-9.+-]+(?:[;,])/i;
const readyRasters = new WeakMap<object, string>();

function embeddedRaster(cy: Core, entry: ImageEntry): string | undefined {
  if (
    entry.status !== IMAGE_READY ||
    typeof ImageBitmap === 'undefined' ||
    !(entry.data instanceof ImageBitmap) ||
    cy.container() == null
  )
    return undefined;

  const cached = readyRasters.get(entry.data);
  if (cached != null) return cached;
  const canvas = cy.container()!.ownerDocument.createElement('canvas');
  canvas.width = entry.width;
  canvas.height = entry.height;
  const context = canvas.getContext('2d');
  if (context == null) return undefined;
  context.drawImage(entry.data, 0, 0);
  const uri = canvas.toDataURL();
  if (!IMAGE_DATA.test(uri)) return undefined;
  readyRasters.set(entry.data, uri);
  return uri;
}

/** Encode bytes without relying on a Node or DOM API. */
export function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 16384) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 16384));
  }
  return btoa(binary);
}

/** Enumerate distinct image sources referenced by visible graph content. */
export function imageEntries(cy: Core): Map<string, ImageEntry> {
  const store = cy._store;
  const entries = new Map<string, ImageEntry>();
  const add = (id: number) => {
    const entry = store.images.get(id);
    if (entry != null) entries.set(imageKey(entry), entry);
  };

  for (const slot of store.slotsOrdered(GROUP_NODES)) {
    if (!store.isDrawn(store.ref(GROUP_NODES, slot))) continue;
    for (const layer of store.nodeImagesAt(slot) ?? []) add(layer.entryId);
  }

  for (const row of store.annotations.list()) {
    if (row.imageId != null && row.definition.visible !== false)
      add(row.imageId);
  }

  return entries;
}

const imageKey = (entry: ImageEntry): string =>
  `${entry.crossOrigin}| ${entry.url}`;

export class SvgResources {
  private images = new Map<string, string>();
  private sizes = new Map<string, ReturnType<typeof imageDataSize>>();
  private missing = new Map<string, Set<string>>();
  private fonts = new Map<BundledFace, string>();
  private usedFaces = new Set<BundledFace>();
  private measuredFont = false;

  /** Create the per-export resource cache. */
  constructor(private options: SvgExportOptions) {}

  /** Load currently needed resources within the common deadline. */
  async settle(cy: Core): Promise<void> {
    const entries = imageEntries(cy);
    if (this.options.imageMode !== 'href') {
      for (const entry of entries.values()) {
        if (IMAGE_DATA.test(entry.url)) continue;
        const uri = embeddedRaster(cy, entry);
        if (uri != null) this.images.set(imageKey(entry), uri);
      }
    }

    const store = cy._store;
    const faces = bundledFaces(store.labelFont);
    for (const face of faces) {
      const uri = readyBundledUri(face);
      if (uri != null) this.fonts.set(face, uri);
    }

    await waitForResources(this.options, (signal) => {
      const tasks: Promise<unknown>[] = [];
      if (this.options.imageMode !== 'href') {
        for (const entry of entries.values()) {
          if (!IMAGE_DATA.test(entry.url) && !this.images.has(imageKey(entry)))
            tasks.push(this.fetchImage(cy, entry, signal));
        }
      }

      for (const face of faces) {
        if (this.options.fontMode !== 'reference' && !this.fonts.has(face)) {
          tasks.push(
            bundledFontUri(face).then((uri) => {
              if (!signal.aborted) this.fonts.set(face, uri);
            }),
          );
        }
      }

      if (cy.container() != null) {
        const context = `${store.labelFontStyle} ${store.labelFontWeight} 32px ${fontStack(store.labelFont)}`;
        const pendingFaces = faces.map(loadBundledFont);
        const fontLoad = Promise.all(pendingFaces).then(() =>
          availableFonts()?.load(context),
        );
        tasks.push(
          fontLoad.then(() => {
            if (!signal.aborted) this.measuredFont = true;
          }),
        );
      }

      return tasks;
    });
  }

  private async fetchImage(
    cy: Core,
    entry: ImageEntry,
    signal: AbortSignal,
  ): Promise<void> {
    const base =
      cy.container()?.ownerDocument.baseURI ??
      (typeof location === 'undefined' ? undefined : location.href);
    const url = new URL(entry.url, base);
    if (!['https:', 'http:', 'blob:'].includes(url.protocol)) return;
    const response = await fetch(url, {
      signal,
      mode: entry.crossOrigin === 'null' ? 'same-origin' : 'cors',
      credentials:
        entry.crossOrigin === 'use-credentials' ? 'include' : 'same-origin',
    });
    const type = response.headers.get('content-type')?.split(';')[0];
    if (!response.ok || type == null || !/^image\/[a-z0-9.+-]+$/i.test(type))
      return;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!signal.aborted)
      this.images.set(imageKey(entry), `data:${type};base64,${base64(bytes)}`);
  }

  /** Get an image href, or record the affected element if it is unavailable. */
  image(entry: ImageEntry, id: string): string | undefined {
    const href =
      this.options.imageMode === 'href'
        ? /^\s*(?:[\w+.-]+:)/i.test(entry.url) &&
          !/^(?:https?:|blob:)/i.test(entry.url) &&
          !IMAGE_DATA.test(entry.url)
          ? undefined
          : entry.url
        : IMAGE_DATA.test(entry.url)
          ? entry.url
          : this.images.get(imageKey(entry));

    if (href != null) return href;
    let ids = this.missing.get(entry.url);
    if (ids == null) {
      ids = new Set();
      this.missing.set(entry.url, ids);
    }
    ids.add(id);
    return undefined;
  }

  /** Prefer the decoded intrinsic size and cache headless metadata reads. */
  imageSize(entry: ImageEntry, href: string): ReturnType<typeof imageDataSize> {
    if (entry.width > 0 && entry.height > 0)
      return { width: entry.width, height: entry.height };
    if (!this.sizes.has(href)) this.sizes.set(href, imageDataSize(href));
    return this.sizes.get(href);
  }

  /** Remember a bundled face referenced by an emitted label. */
  useFont(family: string): void {
    for (const face of bundledFaces(family)) this.usedFaces.add(face);
  }

  /** Write one font rule for each embedded face in use. */
  embeddedFonts(): string {
    if (this.options.fontMode === 'reference') return '';
    const rules: string[] = [];
    for (const face of this.usedFaces) {
      const uri = this.fonts.get(face);
      if (uri != null)
        rules.push(
          `@font-face{font-family:${face};src:url(${uri}) format("woff2");}`,
        );
    }
    return rules.join('');
  }

  /** Return omissions and fallbacks observed during resource loading. */
  warnings(family: string, mounted: boolean): ExportWarning[] {
    const warnings: ExportWarning[] = [];
    for (const [resource, ids] of this.missing) {
      warnings.push({
        code: 'image-unavailable',
        resource,
        elementIds: [...ids],
        message: `Image could not be included: ${resource}`,
      });
    }
    for (const resource of this.usedFaces) {
      if (this.options.fontMode !== 'reference' && !this.fonts.has(resource)) {
        warnings.push({
          code: 'font-unavailable',
          resource,
          message: `Font could not be embedded: ${resource}`,
        });
      }
    }
    if (
      mounted &&
      !this.measuredFont &&
      this.options.resourceTimeout !== 0 &&
      this.usedFaces.size > 0
    ) {
      warnings.push({
        code: 'font-unavailable',
        resource: family,
        message: `Font could not be loaded for measurement: ${family}`,
      });
    }
    return warnings;
  }
}
