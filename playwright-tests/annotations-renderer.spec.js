import { test, expect } from './lib/shared-page.mjs';
import { workerWebgl2Reach } from './lib/webgl-parity.mjs';
const PAGE = 'http://127.0.0.1:3333/playwright-page/index.html';
const webgl2Project = () => test.info().project.name.startsWith('webgl2-');
const setup = async (page, worker = false) => {
  const backend = webgl2Project() ? 'webgl2' : 'webgpu';
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto(PAGE);
  const available = await page.evaluate(async () => ({
    adapter: (await navigator.gpu?.requestAdapter()) != null,
    workerCanvas:
      typeof Worker !== 'undefined' &&
      typeof OffscreenCanvas !== 'undefined' &&
      HTMLCanvasElement.prototype.transferControlToOffscreen != null,
  }));
  test.skip(
    backend === 'webgpu' && !available.adapter,
    'no WebGPU adapter available',
  );
  test.skip(worker && !available.workerCanvas, 'no OffscreenCanvas workers');
  if (worker && backend === 'webgl2')
    test.skip(
      !(await workerWebgl2Reach(page)),
      'OffscreenCanvas WebGL2 context unavailable in this worker',
    );
  await page.evaluate(
    async ({ backend, worker }) => {
      const cy = window.makeCy({
        renderer: { worker, backend },
        elements: [
          { data: { id: 'n' }, position: { x: 150, y: 150 } },
          { data: { id: 'm' }, position: { x: 400, y: 150 } },
          { data: { id: 'e', source: 'n', target: 'm' } },
        ],
        annotations: [
          {
            kind: 'shape',
            data: { id: 'box' },
            position: { x: 550, y: 400 },
            width: 80,
            height: 40,
            text: 'box',
            style: { backgroundColor: '#90c3ff' },
          },
          {
            kind: 'text',
            data: { id: 'overflow' },
            position: { x: 120, y: 380 },
            width: 90,
            height: 10,
            text: 'Visible overflow caption belongs to its annotation',
            style: { fontSize: 22 },
          },
        ],
        zoom: 1,
        pan: { x: 0, y: 0 },
      });
      await cy.ready;
      if (cy.stats().backend !== backend)
        throw new Error(`Expected ${backend}`);
      await new Promise((r) => {
        cy.one('render', r);
        cy.panBy({ x: 1, y: 0 });
      });
      cy.panBy({ x: -1, y: 0 });
    },
    { backend, worker },
  );
};
const state = (page) =>
  page.evaluate(() => {
    const a = cy.annotations({ data: { id: 'box' } });
    return {
      position: a.position(),
      attachment: a.attachment() ?? null,
      selected: a.selected(),
      node: cy.$id('n').position(),
      part: window.hitPart ?? null,
    };
  });
const drag = async (page, from, to) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
};

for (const worker of [false, true])
  test.describe(`annotation bodies (${worker ? 'worker' : 'same thread'})`, () => {
    test('picks overflow on its owner and ordinary bodies select and drag', async ({
      page,
    }) => {
      await setup(page, worker);
      await page.evaluate(() =>
        cy
          .annotations()
          .on('annotationtap', (e) => (window.hitPart = e.annotationPart)),
      );
      await page.mouse.click(120, 410);
      expect((await state(page)).part).toBe('label');
      await page.mouse.click(550, 400);
      expect((await state(page)).selected).toBe(true);
      await drag(page, { x: 550, y: 400 }, { x: 610, y: 450 });
      expect((await state(page)).position).toEqual({ x: 610, y: 450 });
    });
    test('every authored kind drags in both tiers', async ({ page }) => {
      await setup(page, worker);
      const kinds = ['shape', 'text', 'image', 'line', 'arrow'];
      for (const layer of ['background', 'foreground'])
        for (const kind of kinds) {
          await page.evaluate(
            ({ kind, layer }) => {
              cy.annotations().remove();
              cy.addAnnotation({
                kind,
                layer,
                data: { id: 'subject' },
                position: { x: 550, y: 400 },
                width: 80,
                height: 40,
                ...(kind === 'shape' || kind === 'text'
                  ? { text: 'caption' }
                  : {}),
                ...(kind === 'image'
                  ? {
                      image:
                        'data:image/svg+xml,' +
                        encodeURIComponent(
                          '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="red"/></svg>',
                        ),
                    }
                  : {}),
                ...(kind === 'line' || kind === 'arrow'
                  ? { start: { x: 510, y: 400 }, end: { x: 590, y: 400 } }
                  : {}),
              });
            },
            { kind, layer },
          );
          await drag(page, { x: 550, y: 400 }, { x: 600, y: 450 });
          expect(
            await page.evaluate(() => cy.annotations().position()),
          ).toEqual({ x: 600, y: 450 });
        }
    });
    test('full exports include offscreen image and caption bounds', async ({
      page,
    }) => {
      await setup(page, worker);
      const exported = await page.evaluate(async () => {
        cy.addAnnotation({
          kind: 'image',
          data: { id: 'offscreen' },
          position: { x: 1100, y: 800 },
          width: 100,
          height: 80,
          image:
            'data:image/svg+xml,' +
            encodeURIComponent(
              '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="red"/></svg>',
            ),
        });
        cy.addAnnotation({
          kind: 'text',
          position: { x: 900, y: 880 },
          width: 70,
          height: 5,
          text: 'overflow caption extends the raster bounds',
          style: { fontSize: 30, color: '#6c22a7' },
        });
        const bounds = cy.boundingBox(),
          graph = cy.boundingBox({ includeAnnotations: false });
        const blob = (await cy.png({ full: true, output: 'blob' })).output,
          image = await createImageBitmap(blob);
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let red = 0,
          purple = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (
            pixels[i] > 200 &&
            pixels[i + 1] < 50 &&
            pixels[i + 2] < 50 &&
            pixels[i + 3] > 200
          )
            red++;
          if (
            pixels[i] > 90 &&
            pixels[i] < 130 &&
            pixels[i + 1] < 60 &&
            pixels[i + 2] > 140 &&
            pixels[i + 3] > 200
          )
            purple++;
        }
        return {
          bounds,
          graph,
          width: image.width,
          height: image.height,
          red,
          purple,
        };
      });
      expect(exported.bounds.x2).toBeGreaterThan(1100);
      expect(exported.bounds.y2).toBeGreaterThan(900);
      expect(exported.graph.x2).toBeLessThan(500);
      expect(exported.width).toBeGreaterThan(900);
      expect(exported.height).toBeGreaterThan(600);
      expect(exported.red).toBeGreaterThan(1000);
      expect(exported.purple).toBeGreaterThan(100);
    });
    test('box selection includes annotations, and cancel after target removal cannot restore the link', async ({
      page,
    }) => {
      await setup(page, worker);
      await page.keyboard.down('Shift');
      await drag(page, { x: 490, y: 350 }, { x: 610, y: 450 });
      await page.keyboard.up('Shift');
      expect((await state(page)).selected).toBe(true);
      await page.evaluate(() => {
        const a = cy.annotations({ data: { id: 'box' } });
        a.attachment({
          targetId: 'n',
          targetPoint: 'center',
          ownPoint: 'center',
        });
      });
      await page.mouse.move(150, 150);
      await page.mouse.down();
      await page.mouse.move(200, 200);
      await page.evaluate(() => {
        const pointer = cy._pointer;
        const pointerId =
          pointer.annotationDown?.pointerId ?? pointer.down?.pointerId;
        cy.$id('n').remove();
        pointer.canvas.dispatchEvent(
          new PointerEvent('pointercancel', {
            pointerId,
            clientX: 200,
            clientY: 200,
            pointerType: 'mouse',
            bubbles: true,
          }),
        );
      });
      await page.mouse.up();
      expect((await state(page)).attachment).toBe(null);
    });
    test('uses CSS snap radius, threshold detachment, release recheck and cancel rollback', async ({
      page,
    }) => {
      await setup(page, worker);
      await page.evaluate(() =>
        cy.annotations({ data: { id: 'box' } }).position({ x: 550, y: 400 }),
      );
      await drag(page, { x: 550, y: 400 }, { x: 154, y: 150 });
      expect((await state(page)).attachment?.targetId).toBe('n');
      await page.mouse.move(150, 150);
      await page.mouse.down();
      await page.mouse.move(152, 150);
      expect((await state(page)).attachment?.targetId).toBe('n');
      await page.mouse.move(185, 190);
      expect((await state(page)).attachment).toBe(null);
      await page.mouse.up();
      expect((await state(page)).attachment).toBe(null);
      await page.evaluate(() => {
        const a = cy.annotations({ data: { id: 'box' } });
        a.attachment({
          targetId: 'n',
          targetPoint: 'center',
          ownPoint: 'center',
        });
      });
      await page.mouse.move(150, 150);
      await page.mouse.down();
      await page.mouse.move(220, 230);
      await page.evaluate(() => {
        const pointer = cy._pointer;
        pointer.canvas.dispatchEvent(
          new PointerEvent('pointercancel', {
            pointerId: pointer.annotationDown.pointerId,
            clientX: 220,
            clientY: 230,
            pointerType: 'mouse',
            bubbles: true,
          }),
        );
      });
      await page.mouse.up();
      expect((await state(page)).attachment?.targetId).toBe('n');
      expect((await state(page)).position).toEqual({ x: 150, y: 150 });
    });
    test('moves joint targets and followers once, preserving the live attachment', async ({
      page,
    }) => {
      await setup(page, worker);
      await page.evaluate(() => {
        const a = cy.annotations({ data: { id: 'box' } });
        a.attachment({
          targetId: 'n',
          targetPoint: 'center',
          ownPoint: 'center',
        }).select();
        cy.$id('n').select();
      });
      await drag(page, { x: 150, y: 150 }, { x: 210, y: 190 });
      const result = await state(page);
      expect(result.attachment?.targetId).toBe('n');
      expect(result.position).toEqual({ x: 210, y: 190 });
      expect(result.node).toEqual({ x: 210, y: 190 });
    });
    test('touch threshold is eight CSS pixels and cancellation restores a detached link', async ({
      page,
    }) => {
      await setup(page, worker);
      await page.evaluate(() => {
        const a = cy.annotations({ data: { id: 'box' } });
        a.attachment({
          targetId: 'n',
          targetPoint: 'center',
          ownPoint: 'center',
        });
        const canvas = cy._pointer.canvas;
        for (const [type, x, y] of [
          ['pointerdown', 150, 150],
          ['pointermove', 157, 150],
        ])
          canvas.dispatchEvent(
            new PointerEvent(type, {
              pointerId: 77,
              pointerType: 'touch',
              button: 0,
              clientX: x,
              clientY: y,
              bubbles: true,
            }),
          );
      });
      expect((await state(page)).attachment?.targetId).toBe('n');
      await page.evaluate(() => {
        const c = cy._pointer.canvas;
        c.dispatchEvent(
          new PointerEvent('pointermove', {
            pointerId: 77,
            pointerType: 'touch',
            clientX: 170,
            clientY: 190,
            bubbles: true,
          }),
        );
      });
      expect((await state(page)).attachment).toBe(null);
      await page.evaluate(() =>
        cy._pointer.canvas.dispatchEvent(
          new PointerEvent('pointercancel', {
            pointerId: 77,
            pointerType: 'touch',
            clientX: 170,
            clientY: 190,
            bubbles: true,
          }),
        ),
      );
      expect((await state(page)).attachment?.targetId).toBe('n');
      expect((await state(page)).position).toEqual({ x: 150, y: 150 });
    });
  });
