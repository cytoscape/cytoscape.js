// Vector export is a serialization of CPU geometry, with no rendered canvas.

import { annotationViews } from './annotation-view.mjs';
import { COL, GROUP_EDGES, GROUP_NODES } from './contract.mjs';
import { clone } from './core/clone.mjs';
import type { Core } from './core.mjs';
import { checkExportSignal } from './export-resources.mjs';
import { resolveExportView } from './export-view.mjs';
import { bundledFace } from './fonts/builtin.mjs';
import type { ExportResult, SvgExportOptions } from './public-types.mjs';
import { svgAnnotation } from './svg-export/annotations.mjs';
import { svgEdge } from './svg-export/edges.mjs';
import { along, SvgLabels } from './svg-export/labels.mjs';
import { svgNode } from './svg-export/nodes.mjs';
import { base64, SvgResources } from './svg-export/resources.mjs';
import { num, paint, svgElement as tag, SvgDefs } from './svg-export/xml.mjs';

const MIME = 'image/svg+xml';

/** Settle resources, capture a CPU scene and encode its SVG. */
export async function exportSvg(
  cy: Core,
  options: SvgExportOptions,
): Promise<ExportResult> {
  const mode = options.output ?? 'string';
  if (
    mode !== 'string' &&
    mode !== 'base64uri' &&
    mode !== 'base64' &&
    mode !== 'blob'
  ) {
    throw new Error(`Invalid SVG export output '${String(mode)}'`);
  }
  if (
    options.imageMode != null &&
    options.imageMode !== 'embed' &&
    options.imageMode !== 'href'
  ) {
    throw new Error(`Invalid SVG imageMode '${String(options.imageMode)}'`);
  }
  if (
    options.fontMode != null &&
    options.fontMode !== 'embed' &&
    options.fontMode !== 'reference'
  ) {
    throw new Error(`Invalid SVG fontMode '${String(options.fontMode)}'`);
  }
  if (options.advanceOf != null && typeof options.advanceOf !== 'function') {
    throw new Error('SVG advanceOf must be a function');
  }

  checkExportSignal(options.signal);
  cy._store.flushDerived();
  const resources = new SvgResources(options);
  await resources.settle(cy);
  checkExportSignal(options.signal);

  if (cy.destroyed())
    throw new Error('Cannot export SVG from a destroyed instance');

  const mounted = cy.container() != null;
  const selected =
    options.includeSelection === false &&
    (cy.elements({ selected: true }).nonempty() ||
      !cy.annotations({ selected: true }).empty());
  const store = cy._store;
  const metricBounds =
    options.full === true &&
    !mounted &&
    (options.advanceOf != null || bundledFace(store.labelFont) == null) &&
    Object.values(store.labels).some((stream) => stream.some(Boolean));
  const scene = selected || metricBounds ? clone(cy, {}, !selected, true) : cy;
  try {
    const { svg, warnings } = serialize(
      scene,
      cy,
      options,
      resources,
      mounted,
      metricBounds,
    );
    if (cy._animations.active() || cy._renderer?.forceActive())
      warnings.push({
        code: 'animation-active',
        message:
          'Active animations may differ from the CPU geometry used for SVG.',
      });
    checkExportSignal(options.signal);
    let output: string | Blob = svg;
    if (mode === 'blob') output = new Blob([svg], { type: MIME });
    if (mode === 'base64' || mode === 'base64uri') {
      const encoded = base64(new TextEncoder().encode(svg));
      output =
        mode === 'base64uri' ? `data:${MIME};base64,${encoded}` : encoded;
    }

    return { output, warnings };
  } finally {
    if (scene !== cy) scene.destroy();
  }
}

function serialize(
  scene: Core,
  source: Core,
  options: SvgExportOptions,
  resources: SvgResources,
  mounted: boolean,
  metricBounds: boolean,
) {
  const store = scene._store;
  store.flushDerived();
  const labels = new SvgLabels(
    resources,
    mounted,
    options.advanceOf,
    metricBounds,
  );
  if (metricBounds) {
    labels.measureBounds(store);
    store.flushDerived();
  }
  const container = source.container();
  const { wPx, hPx, zoom, panX, panY, bg } = resolveExportView(
    options,
    container?.clientWidth ?? source.width(),
    container?.clientHeight ?? source.height(),
    () => scene.boundingBox(),
    scene._viewport,
    true,
  );
  const x = -panX / zoom;
  const y = -panY / zoom;
  const width = wPx / zoom;
  const height = hPx / zoom;

  const defs = new SvgDefs();
  const nodeSlots = Array.from(store.slotsOrdered(GROUP_NODES))
    .sort((a, b) => a - b)
    .filter((slot) => store.isDrawn(store.ref(GROUP_NODES, slot)));
  const edgeSlots = Array.from(store.slotsOrdered(GROUP_EDGES))
    .sort((a, b) => a - b)
    .filter((slot) => store.isDrawn(store.ref(GROUP_EDGES, slot)));
  const nodes = new Map(
    nodeSlots.map((slot) => [
      slot,
      svgNode(store, scene._styleEngine, defs, resources, slot),
    ]),
  );
  const edges = edgeSlots.map((slot) => ({
    slot,
    ...svgEdge(scene, defs, slot, zoom),
  }));
  edges.sort((a, b) => Number(a.curved) - Number(b.curved));
  const parents = Array.from(store.parentOrder())
    .map((slot) => nodes.get(slot))
    .filter((n) => n != null);
  const leaves = Array.from(nodes.values()).filter((n) => !n.parent);
  const nodeLayer = (
    items: typeof leaves,
    layer: keyof (typeof leaves)[number],
  ) => items.map((n) => n[layer]).join('');
  const edgeLayer = (layer: 'underlay' | 'body' | 'heads' | 'overlay') =>
    edges.map((e) => e[layer]).join('');

  const views = annotationViews(scene);
  const annotationLayer = (layer: 'background' | 'foreground') =>
    views
      .filter((view) => (view.definition.layer ?? 'foreground') === layer)
      .map((view) => svgAnnotation(view, store, labels, resources))
      .join('');

  const font = {
    family: store.labelFont,
    style: store.labelFontStyle,
    weight: store.labelFontWeight,
  };
  const nodeOpacity = store.column(COL.NODE_OPACITY) as Float32Array;
  const edgeOpacity = store.column(COL.EDGE_OPACITY) as Float32Array;
  const minPx = source._options.renderer?.labelMinPx ?? 0;
  const nodeLabels = nodeSlots
    .map((slot) => {
      const entry = store.labelAt(slot, GROUP_NODES);
      return entry == null
        ? ''
        : labels.element(
            store.idAt(GROUP_NODES, slot)!,
            'main',
            entry,
            font,
            { x: store.getX(slot), y: store.getY(slot) },
            { x: 1, y: 0 },
            nodeOpacity[slot],
            zoom,
            minPx,
            store.labelDimsAt(slot, GROUP_NODES)?.layout,
          );
    })
    .join('');
  const edgeLabels = ([GROUP_EDGES, 'edgeSource', 'edgeTarget'] as const)
    .map((stream) =>
      edges
        .map((edge) => {
          const entry = store.labelAt(edge.slot, stream);
          if (entry == null) return '';
          const { anchor, tangent } =
            stream === GROUP_EDGES
              ? { anchor: edge.middle, tangent: edge.tangent }
              : along(edge.points!, stream === 'edgeSource', entry.endOffset);
          return labels.element(
            store.idAt(GROUP_EDGES, edge.slot)!,
            stream === GROUP_EDGES
              ? 'main'
              : stream === 'edgeSource'
                ? 'source'
                : 'target',
            entry,
            font,
            anchor,
            tangent,
            edgeOpacity[edge.slot],
            zoom,
            minPx,
            store.labelDimsAt(edge.slot, stream)?.layout,
          );
        })
        .join(''),
    )
    .join('');

  const background =
    bg == null ? '' : tag('rect', { x, y, width, height, fill: paint(...bg) });
  const layers =
    background +
    annotationLayer('background') +
    nodeLayer(parents, 'body') +
    nodeLayer(parents, 'images') +
    nodeLayer(parents, 'chart') +
    edgeLayer('underlay') +
    edgeLayer('body') +
    edgeLayer('heads') +
    edgeLayer('overlay') +
    nodeLayer(leaves, 'ghost') +
    nodeLayer([...parents, ...leaves], 'underlay') +
    nodeLayer(leaves, 'body') +
    nodeLayer(leaves, 'images') +
    nodeLayer(leaves, 'chart') +
    nodeLayer([...parents, ...leaves], 'overlay') +
    nodeLabels +
    edgeLabels +
    annotationLayer('foreground');

  const svg = tag(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      width: wPx,
      height: hPx,
      overflow: 'hidden',
      viewBox: [x, y, width, height].map(num).join(' '),
    },
    defs.build(resources.embeddedFonts()) + layers,
  );
  return {
    svg,
    warnings: [
      ...resources.warnings(font.family, mounted),
      ...labels.warnings(),
    ],
  };
}
