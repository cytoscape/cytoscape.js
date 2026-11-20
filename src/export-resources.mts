import { CancelledError } from './algorithms/cancel.mjs';
import type { ImageRegistry } from './image-registry.mjs';
import type { ExportResourceOptions } from './public-types.mjs';

/** Validate the export resource budget and fill in its default. */
export function resourceTimeout(options: ExportResourceOptions): number {
  const timeout = options.resourceTimeout ?? 10000;
  if (!Number.isFinite(timeout) || timeout < 0) {
    throw new Error(
      'resourceTimeout must be a finite non-negative number of milliseconds',
    );
  }

  return timeout;
}

/** Reject an export when its signal has been aborted. */
export function checkExportSignal(signal: AbortSignal | undefined): void {
  if (signal?.aborted)
    throw new CancelledError('the figure export was cancelled');
}

/** Wait for all resources concurrently, with one deadline. */
export async function waitForResources(
  options: ExportResourceOptions,
  load: (signal: AbortSignal) => Promise<unknown>[],
): Promise<void> {
  const timeout = resourceTimeout(options);
  checkExportSignal(options.signal);

  if (timeout === 0) return;

  const controller = new AbortController();
  const stop = () => controller.abort();
  options.signal?.addEventListener('abort', stop, { once: true });

  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const tasks = load(controller.signal);
    const ended = new Promise<void>((resolve) => {
      if (controller.signal.aborted) {
        resolve();
        return;
      }
      controller.signal.addEventListener('abort', () => resolve(), {
        once: true,
      });
      timer = setTimeout(stop, Math.min(timeout, 2147483647));
    });
    await Promise.race([Promise.allSettled(tasks), ended]);
    checkExportSignal(options.signal);
  } finally {
    stop();
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', stop);
  }
}

/** Cancel the caller's wait even if the backend's submitted work cannot be withdrawn. */
export async function abortable<T>(
  start: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  checkExportSignal(signal);
  if (signal == null) return start();

  let rejectOnAbort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    rejectOnAbort = () =>
      reject(new CancelledError('the figure export was cancelled'));
  });
  signal.addEventListener('abort', rejectOnAbort, { once: true });
  try {
    return await Promise.race([start(), aborted]);
  } finally {
    signal.removeEventListener('abort', rejectOnAbort);
  }
}

/** Share the raster budget between initial image decodes and vector promotion. */
export async function settleRasterImages(
  images: ImageRegistry,
  timeout: number,
  promote: () => void,
): Promise<void> {
  const deadline = Date.now() + timeout;
  const settle = () =>
    images.busy()
      ? waitForResources(
          { resourceTimeout: Math.max(0, deadline - Date.now()) },
          () => [images.whenSettled()],
        )
      : undefined;

  await settle();
  promote();
  await settle();
}
