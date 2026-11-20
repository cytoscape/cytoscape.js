import cytoscape from '../../src/index.mjs';
import { COL, COLUMN_SPECS } from '../../src/contract.mjs';
import { ColumnMirror } from '../../src/render/column-mirror.mjs';
import type { MirrorDevice } from '../../src/render/column-mirror.mjs';
import type { DataTexture } from '../../src/render/gl/data-texture.mjs';
import { RecordTextures } from '../../src/render/gl/record-textures.mjs';
import { TextureMirror } from '../../src/render/gl/texture-mirror.mjs';
import { GLYPH_WORDS } from '../../src/render/glyph-buffer.mjs';

function program(
  gl: WebGL2RenderingContext,
  sampler: string,
  expression: string,
) {
  const program = gl.createProgram()!;
  const sources: [number, string][] = [
    [
      gl.VERTEX_SHADER,
      `#version 300 es
      void main() {
        vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
        gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
      }`,
    ],
    [
      gl.FRAGMENT_SHADER,
      `#version 300 es
      precision highp float;
      precision highp int;
      uniform highp ${sampler} source;
      layout(location = 0) out uvec4 result;
      void main() {
        result = ${expression};
      }`,
    ],
  ];
  for (const [type, source] of sources) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(
        gl.getShaderInfoLog(shader) ?? 'Unable to compile readback shader',
      );
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(
      gl.getProgramInfoLog(program) ?? 'Unable to link readback shader',
    );
  }
  return program;
}

/** Read floats via integer output without depending on EXT_color_buffer_float. */
function textureReader(gl: WebGL2RenderingContext) {
  const coordinate = 'texelFetch(source, ivec2(gl_FragCoord.xy), 0)';
  const integer = program(gl, 'usampler2D', coordinate);
  const float = program(gl, 'sampler2D', `floatBitsToUint(${coordinate})`);

  return (texture: DataTexture, words: number): Uint32Array => {
    const { width, height, components } = texture;
    const target = gl.createTexture();
    const framebuffer = gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      target,
      0,
    );
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('Incomplete integer readback framebuffer');
    }
    gl.bindTexture(gl.TEXTURE_2D, texture.texture);
    gl.useProgram(texture.isInteger ? integer : float);
    gl.viewport(0, 0, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const rgba = new Uint32Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA_INTEGER, gl.UNSIGNED_INT, rgba);
    const error = gl.getError();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(target);
    if (error !== gl.NO_ERROR) throw new Error(`Readback GL error ${error}`);
    return Uint32Array.from(
      { length: words },
      (_, i) => rgba[Math.floor(i / components) * 4 + (i % components)],
    );
  };
}

// Use the actual ColumnMirror span logic on every browser, including
// those without WebGPU, by giving its queue a byte-copying storage sink.
function storageSink() {
  const bytes = new Map<GPUBuffer, ArrayBuffer>();
  const device = {
    createBuffer({ size }) {
      const buffer = {
        destroy: () => bytes.delete(buffer),
      } as unknown as GPUBuffer;
      bytes.set(buffer, new ArrayBuffer(size));
      return buffer;
    },
    queue: {
      writeBuffer(buffer, offset, data, start = 0, size) {
        new Uint8Array(bytes.get(buffer)!).set(
          new Uint8Array(data as ArrayBuffer, start, size),
          offset,
        );
      },
      async onSubmittedWorkDone() {
        return undefined;
      },
    },
  } satisfies MirrorDevice;
  return { device, bytes };
}

function words(array: ArrayBufferView) {
  return new Uint32Array(array.buffer, array.byteOffset, array.byteLength / 4);
}

function identical(actual: Uint32Array, expected: Uint32Array, label: string) {
  if (actual.length !== expected.length)
    throw new Error(`${label} length differs`);
  for (let i = 0; i < expected.length; i++) {
    if (actual[i] !== expected[i]) {
      throw new Error(
        `${label} word ${i} is 0x${actual[i].toString(16)}, expected 0x${expected[i].toString(16)}`,
      );
    }
  }
}

export function verifyMirror(gl: WebGL2RenderingContext, omitUpdate: boolean) {
  const read = textureReader(gl);
  const cy = cytoscape({
    elements: [{ data: { id: 'a' } }],
    style: {
      nodes: {
        shape: 'polygon',
        'shape-polygon-points': '-1 -1 1 -1 0 1',
        'background-image': 'data:image/png;base64,test',
        chart: 'pie',
        'chart-values': [1, 2, 3],
        'chart-colors': ['#f00', '#0f0', '#00f'],
        'background-fill': 'linear-gradient',
        'background-gradient-stop-colors': '#000 #fff',
      },
      edges: {
        'curve-style': 'segments',
        'segment-distances': '29',
        'segment-weights': '0.5',
        'line-fill': 'linear-gradient',
        'line-gradient-stop-colors': '#000 #fff',
      },
    },
  });
  const store = cy._store;
  const makeNodes = (start: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      data: { id: `n${i + start}` },
      position: { x: i + start + 0.25, y: i - 19.5 },
    }));
  cy.add(makeNodes(0, 24));
  cy.add([
    { data: { id: 'e0', source: 'n0', target: 'n1' } },
    { data: { id: 'e1', source: 'n2', target: 'n3' } },
  ]);
  // Preload chart words containing bit patterns that float upload can
  // canonicalize. The real chart heap is declared Float32Array.
  const chart = words(store.chartBlob());
  chart.set([0xffffffff, 0x7fc01234, 0x80000000, 0x00ff0180]);
  store.flushDerived();
  store.takeDelta();

  const glMirror = new TextureMirror(gl, store, {
    rowWidth: 8,
    rowShift: 3,
    maxTexels: 8 * (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number),
  });
  const { device, bytes } = storageSink();
  const columnMirror = new ColumnMirror(device, store);
  const blobs = [
    ['curve', () => store.curveBlob(), () => columnMirror.blobBuffer()],
    ['poly', () => store.polyBlob(), () => columnMirror.polyBlobBuffer()],
    ['image', () => store.imageBlob(), () => columnMirror.imageBlobBuffer()],
    ['chart', () => store.chartBlob(), () => columnMirror.chartBlobBuffer()],
  ] as const;

  let checked = 0;
  const compare = (stage: string) => {
    for (const { id } of COLUMN_SPECS) {
      const expected = words(store.column(id));
      const actual = read(glMirror.column(id), expected.length);
      identical(actual, expected, `${stage} ${id}`);
      identical(
        actual,
        new Uint32Array(bytes.get(columnMirror.buffer(id))!),
        `${stage} buffer ${id}`,
      );
      checked++;
    }
    for (const [name, backing, buffer] of blobs) {
      const expected = words(backing());
      const actual = read(glMirror.blob(name), expected.length);
      identical(actual, expected, `${stage} ${name}`);
      identical(
        actual,
        new Uint32Array(bytes.get(buffer())!),
        `${stage} buffer ${name}`,
      );
      checked++;
    }
  };
  compare('initial');

  const update = store.column(COL.NODE_POSITION) as Float32Array;
  for (let slot = 5; slot < 20; slot++) {
    update[slot * 2] = -slot - 0.25;
    update[slot * 2 + 1] = slot + 19.5;
  }
  store.dirty.mark(COL.NODE_POSITION, 5, 20);
  const span = store.takeDelta();
  const counters = {
    version: glMirror.version,
    uploaded: glMirror.uploadedBytes,
  };
  if (!omitUpdate) glMirror.sync(span);
  columnMirror.sync(span);
  compare('partial rows');
  if (
    glMirror.version !== counters.version ||
    glMirror.uploadedBytes - counters.uploaded !== 15 * 8
  ) {
    throw new Error(
      'Dirty span replaced storage or uploaded words outside its range',
    );
  }

  cy.add(makeNodes(24, 70));
  const grown = store.takeDelta();
  if (!grown.resized.nodes)
    throw new Error('Growth fixture did not resize node storage');
  glMirror.sync(grown);
  columnMirror.sync(grown);
  compare('growth');

  cy.$id('n0').remove();
  cy.$id('n5').remove();
  const compacted = store.compact();
  if (compacted.nodes == null || compacted.edges == null)
    throw new Error('Both groups must compact');
  const delta = store.takeDelta();
  glMirror.sync(delta);
  columnMirror.sync(delta);
  compare('compaction');

  const records = new RecordTextures(gl, glMirror.layout);
  const glyphs = Uint32Array.from(
    { length: 3 * GLYPH_WORDS },
    (_, i) => (0x7fc00001 + i) >>> 0,
  );
  const gates = Float32Array.from({ length: 11 }, (_, i) => i % 2);
  const images = Uint32Array.from(
    { length: 9 * 4 },
    (_, i) => (0xffffffff - i) >>> 0,
  );
  records.syncGlyphs(glyphs);
  records.syncLabelGate(gates);
  records.syncImageTable(images);
  glyphs.fill(0xffffffff, GLYPH_WORDS, 2 * GLYPH_WORDS);
  gates.fill(1, 7, 11);
  images.fill(0x80000000, 7 * 4, 9 * 4);
  records.syncGlyphs(glyphs, 1, 2);
  records.syncLabelGate(gates, 7, 11);
  records.syncImageTable(images, 7, 9);
  identical(read(records.glyphs, glyphs.length), glyphs, 'glyphs');
  identical(read(records.labelGate, gates.length), words(gates), 'label gate');
  identical(read(records.imageTable, images.length), images, 'image table');
  records.destroy();
  glMirror.destroy();
  columnMirror.destroy();
  cy.destroy();
  return { checked, recordStreams: 3 };
}
