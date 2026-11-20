// Read just the intrinsic size needed to lay out an image in headless SVG.

interface ImageSize {
  width: number;
  height: number;
}

function jpegSize(bytes: Uint8Array, view: DataView): ImageSize | undefined {
  for (let i = 2; i + 8 < bytes.length && bytes[i] === 255;) {
    const marker = bytes[i + 1];
    if (marker === 255) {
      i++;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break;
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      return { width: view.getUint16(i + 7), height: view.getUint16(i + 5) };
    }
    const length = view.getUint16(i + 2);
    if (length < 2) break;
    i += 2 + length;
  }
}

function dimensions(type: string, bytes: Uint8Array): ImageSize | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    type === 'png' &&
    view.byteLength >= 24 &&
    view.getUint32(0) === 0x89504e47
  ) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (type === 'gif' && view.byteLength >= 10) {
    return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
  }
  if (type === 'jpeg') return jpegSize(bytes, view);
  if (type === 'svg+xml') {
    const text = new TextDecoder().decode(bytes);
    const markup = text.match(/<svg\b[^>]*>/i)?.[0] ?? '';
    const axis = (name: string) =>
      Number(
        markup.match(
          new RegExp(`\\s${name}=["']([\\d.]+)(?:px)?["']`, 'i'),
        )?.[1],
      );
    const box = markup
      .match(/\sviewbox=["']([^"']+)["']/i)?.[1]
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const width = axis('width') || box?.[2];
    const height = axis('height') || box?.[3];
    return width == null || height == null ? undefined : { width, height };
  }
}

/** Read common intrinsic dimensions from a data URL's header. */
export function imageDataSize(href: string): ImageSize | undefined {
  const data = href.match(/^data:image\/([a-z0-9.+-]+)([^,]*),/i);
  if (data == null) return undefined;
  const header = href.slice(data[0].length, data[0].length + 65536);
  try {
    const bytes = /;base64$/i.test(data[2])
      ? Uint8Array.from(atob(header), (ch) => ch.charCodeAt(0))
      : new TextEncoder().encode(decodeURIComponent(header));
    const size = dimensions(data[1].toLowerCase(), bytes);
    if (size != null && size.width > 0 && size.height > 0) return size;
  } catch {
    // A partial or unsupported header has no intrinsic dimensions here.
  }
}
