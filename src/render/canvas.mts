/** Mount an absolutely positioned canvas in the container's CSS box. */
export function mountCanvas(container: HTMLElement): HTMLCanvasElement {
  const doc = container.ownerDocument;
  const canvas = doc.createElement('canvas');
  canvas.style.position = 'absolute';
  canvas.style.top = '0';
  canvas.style.left = '0';
  canvas.style.display = 'block';

  if (doc.defaultView?.getComputedStyle(container).position === 'static') {
    container.style.position = 'relative';
  }

  container.appendChild(canvas);
  return canvas;
}

/** Fit a canvas to the container in fixed CSS pixels and device pixels. */
export function sizeCanvas(
  container: HTMLElement,
  canvas: HTMLCanvasElement,
  dpr: number,
): void {
  const cssW = container.clientWidth;
  const cssH = container.clientHeight;
  const width = Math.max(1, Math.round(cssW * dpr));
  const height = Math.max(1, Math.round(cssH * dpr));

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const style = canvas.style;
  const wPx = `${cssW}px`;
  const hPx = `${cssH}px`;

  if (style.width !== wPx || style.height !== hPx) {
    style.width = wPx;
    style.height = hPx;
  }
}
