import { persistentAnnotation } from './store/annotation-table.mjs';
import type { AnnotationDefinition } from './annotation-types.mjs';
import {
  isColumnarElements,
  isPackedIds,
  refCount,
  toColumnarElements,
} from './columnar.mjs';
import { isDictColumn } from './store/data-store.mjs';
import type {
  ColumnarEdges,
  ColumnarElements,
  ColumnarNodes,
  DataColumn,
  ElementDefinition,
  ElementsDefinition,
  PackedIds,
} from './public-types.mjs';

/*
Binary wire format for the columnar elements form: one little-endian
ArrayBuffer — a fixed header followed by the columns — so a graph can be
fetched as binary and passed straight to `options.elements`/`cy.add()`
with no JSON parse.  Numeric columns deserialize as zero-copy views into
the buffer; ids are a UTF-8 blob + prefix byte offsets, and stay packed
through deserialization — the store ingests the bytes directly and only
decodes an id string when the element is actually touched.

Header (6 × u32 LE): magic 'CYGE', version, nodeCount, edgeCount,
presence flags, total byte length (truncation check; trailing padding
beyond it is ignored).  Sections follow in a fixed order — node
positions, node parents (v3, round 14.8: u32 payload indices,
0xffffffff = orphan), edge sources, edge targets, node ids (offsets +
blob), edge ids, the u8 selection columns, the data() blocks, then the
graph-level data section (v4, round 39.2), then the node references
(round 103), then the miniature state columns (round 148, experimental) — each
multi-byte section aligned to its element width (f64 columns to 8).  Absent optional columns (see the flag bits) take zero
bytes.

The node-reference section (round 103, flag 2048) is u32 count, then
offsets + blob in the id encoding: the ids of nodes the payload indexes
but does not carry — edge endpoints and node parents at `nodeCount + i`
name reference `i` — resolved against the graph at ingest.  It is how a
chunk of a progressive `cy.load()` carries its cut edges without the
definition form.  Added under the eleventh sitting's rule for item 43:
the format is public but **experimental until 4.x**, the header (magic,
version 4, presence flags) stays, and a section is a new flag bit — so
this buffer's version is still 4, and a reader that predates the bit
does not know the section is there.

The graph-data section is **one JSON string** (u32 byte length + UTF-8),
not a column, and deliberately so: everything else here is per element
and scales with the graph, while `cy.data()` is a single small object
whose values are arbitrary.  Columnizing one row would cost the format
a kind-tagged block to say nothing a JSON object does not.

A data() block is: u32 keyCount, then per key — u32 name byte length,
the UTF-8 name, u32 kind, and the column: kind 0 numeric (f64 × count,
NaN = absent), kind 1 dictionary strings (u32 dictCount, dict offsets +
blob, u32 1-based indices × count, 0 = absent), kind 2 JSON fallback
(offsets + blob of JSON text per present element, zero length =
absent).  Numeric and index columns deserialize zero-copy; only the
small dictionaries and the rare JSON values decode.

Zero-length ids serialize as holes and deserialize to `undefined`
(auto-generated on ingest), so an explicitly empty-string id does not
round-trip — it becomes a generated id.
*/

const MAGIC = 0x45475943; // bytes 'C','Y','G','E' read as LE u32
// v4 added the graph-level data section (round 39.2); v3 added the node
// parent section (round 14.8); v2 added the data() blocks; v1 was never
// released.  The reader accepts every version from MIN_VERSION up: an
// older buffer simply lacks the later flag bits, so nothing branches on
// the version number itself — the presence flags carry it.
const VERSION = 4;
const MIN_VERSION = 2;
const HEADER_BYTES = 24;

const F_NODE_POSITIONS = 1;
const F_NODE_IDS = 2;
const F_NODE_SELECTED = 4;
const F_NODE_SELECTABLE = 8;
const F_EDGE_IDS = 16;
const F_EDGE_SELECTED = 32;
const F_EDGE_SELECTABLE = 64;
const F_NODE_DATA = 128;
const F_EDGE_DATA = 256;
const F_NODE_PARENT = 512; // round 14.8 (v3 buffers only)
const F_GRAPH_DATA = 1024; // round 39.2 (v4 buffers only)
const F_NODE_REFS = 2048; // round 103 (experimental, item 43's rule)
const F_ANNOTATIONS = 8192; // authored sidecar (experimental)
const F_NODE_MINIATURE = 4096; // round 148 (experimental)

const KIND_NUMBER = 0;
const KIND_DICT = 1;
const KIND_JSON = 2;

type Section = Float32Array | Float64Array | Uint32Array | Uint8Array;

const alignTo = (n: number, width: number): number =>
  (n + width - 1) & ~(width - 1);

const assertLittleEndian = (): void => {
  if (new Uint8Array(new Uint32Array([1]).buffer)[0] !== 1) {
    throw new Error(
      'Serialized elements buffers are little-endian; this platform is big-endian',
    );
  }
};

/**
 * Any binary input `add()`/`options.elements` should route through
 * `deserializeElements`.
 *
 * @param x — the candidate payload
 * @returns whether it is binary at all — a *shape* test, not a validity
 *   one, so an arbitrary ArrayBuffer passes here and then throws in
 *   `deserializeElements` on its header
 */
export const isSerializedElements = (
  x: unknown,
): x is ArrayBuffer | ArrayBufferView => {
  return x instanceof ArrayBuffer || ArrayBuffer.isView(x);
};

/**
 * Serialize elements (definition form or columnar form) into one
 * transferable/fetchable ArrayBuffer. `deserializeElements` (or passing the
 * buffer straight to `options.elements`/`cy.add()`) reverses it.
 *
 * @param elements — the elements to serialize, in either accepted form; a
 * definition-form payload is converted to columnar first. A columnar
 * payload's optional graph-level `data` rides along; the definition form has
 * nowhere to put it, so it carries none. Its node references (`refs`) ride
 * too — convert definitions with `toColumnarElements( defs, { refs: true })`
 * first to carry cut edges
 * @returns one little-endian ArrayBuffer holding the whole payload — fixed
 * header, columns, and ids as a UTF-8 blob with prefix offsets. Every section
 * starts at an offset aligned to its element width (8 for f64 columns), and
 * that alignment is the encoder's contract: `deserializeElements` returns
 * views over the buffer rather than copies because of it (census measured the
 * decode at zero copies), so a reader may rely on it and a future encoder
 * must keep it
 * @throws if the platform is big-endian, or if a definition-form payload
 * names an edge endpoint that is not a node in the same payload
 *
 * @example
 * const buffer = cytoscape.serializeElements([{ data: { id: 'new' } }]);
 * console.log(cy.add(buffer).length); // 1
 */
export const serializeElements = (
  elements: ElementsDefinition | ElementDefinition | ColumnarElements,
): ArrayBuffer => {
  assertLittleEndian();

  const payload = isColumnarElements(elements)
    ? elements
    : toColumnarElements(elements);
  const nodes = payload.nodes;
  const edges = payload.edges;
  const nodeCount = nodes?.count ?? 0;
  const edgeCount = edges?.count ?? 0;

  let flags = 0;
  const sections: Section[] = [];
  const push = (bit: number, ...views: Section[]): void => {
    flags |= bit;
    sections.push(...views);
  };

  if (nodes?.positions != null && nodeCount > 0) {
    if (nodes.positions.length < nodeCount * 2) {
      throw new Error(
        `Columnar nodes must provide ${nodeCount * 2} position values (x,y per node)`,
      );
    }

    push(F_NODE_POSITIONS, nodes.positions.subarray(0, nodeCount * 2));
  }

  if (nodes?.parent != null && nodeCount > 0) {
    if (nodes.parent.length < nodeCount) {
      throw new Error(
        `Columnar node parent column must hold ${nodeCount} entries`,
      );
    }

    push(F_NODE_PARENT, nodes.parent.subarray(0, nodeCount));
  }

  if (edgeCount > 0) {
    if (
      edges!.sources == null ||
      edges!.targets == null ||
      edges!.sources.length < edgeCount ||
      edges!.targets.length < edgeCount
    ) {
      throw new Error(
        `Columnar edges must provide ${edgeCount} sources and targets`,
      );
    }

    sections.push(
      edges!.sources.subarray(0, edgeCount),
      edges!.targets.subarray(0, edgeCount),
    );
  }

  const nodeIds = encodeIds(nodes?.ids, nodeCount);
  const edgeIds = encodeIds(edges?.ids, edgeCount);

  if (nodeIds != null) {
    push(F_NODE_IDS, nodeIds.offsets, nodeIds.blob);
  }
  if (edgeIds != null) {
    push(F_EDGE_IDS, edgeIds.offsets, edgeIds.blob);
  }

  const u8 = (
    bit: number,
    column: Uint8Array | undefined,
    count: number,
    what: string,
  ): void => {
    if (column == null || count === 0) {
      return;
    }

    if (column.length < count) {
      throw new Error(`Columnar ${what} column must have ${count} entries`);
    }

    push(bit, column.subarray(0, count));
  };

  u8(F_NODE_SELECTED, nodes?.selected, nodeCount, 'node selected');
  u8(F_NODE_SELECTABLE, nodes?.selectable, nodeCount, 'node selectable');
  u8(F_EDGE_SELECTED, edges?.selected, edgeCount, 'edge selected');
  u8(F_EDGE_SELECTABLE, edges?.selectable, edgeCount, 'edge selectable');

  const nodeData = encodeDataBlock(nodes?.data, nodeCount);
  const edgeData = encodeDataBlock(edges?.data, edgeCount);

  if (nodeData != null) {
    push(F_NODE_DATA, ...nodeData);
  }
  if (edgeData != null) {
    push(F_EDGE_DATA, ...edgeData);
  }

  // graph-level data (round 39.2): one JSON string, written last so the
  // whole element payload keeps the byte layout v2/v3 readers expect
  const graphData = isColumnarElements(elements) ? elements.data : undefined;

  if (graphData != null && Object.keys(graphData).length > 0) {
    const json = new TextEncoder().encode(JSON.stringify(graphData));

    push(F_GRAPH_DATA, new Uint32Array([json.length]), json);
  }

  // node references (round 103): written before the latest optional section
  // so readers that predate either section can ignore trailing bytes
  const refs = isColumnarElements(elements) ? elements.refs : undefined;
  const count = refs == null ? 0 : refCount(elements as ColumnarElements);

  if (count > 0) {
    const packed = encodeIds(refs, count)!;

    push(F_NODE_REFS, Uint32Array.of(count), packed.offsets, packed.blob);
  }

  if (
    nodeCount > 0 &&
    (nodes?.collapsed != null || nodes?.appliedCollapseScale != null)
  ) {
    const collapsed = nodes.collapsed;
    const applied = nodes.appliedCollapseScale;

    if (collapsed != null && collapsed.length < nodeCount) {
      throw new Error(
        `Columnar node collapsed column must hold ${nodeCount} entries`,
      );
    }
    if (applied != null && applied.length < nodeCount) {
      throw new Error(
        `Columnar node applied collapse scale column must hold ${nodeCount} entries`,
      );
    }

    const flags = new Uint8Array(nodeCount);
    const scales = new Float64Array(nodeCount).fill(1);

    for (let i = 0; i < nodeCount; i++) {
      const on = collapsed?.[i] ?? 0;
      const scale = applied?.[i] ?? (on ? 0 : 1);

      if (on !== 0 && on !== 1) {
        throw new Error(`Columnar node collapsed value at ${i} must be 0 or 1`);
      }
      if (
        on === 1
          ? !Number.isFinite(scale) || scale < 0 || scale > 1
          : scale !== 1
      ) {
        throw new Error(
          `Invalid applied collapse scale at node ${i} (expected 0 for configured scale, or 0 < scale <= 1 when collapsed; expanded nodes use 1)`,
        );
      }

      flags[i] = on;
      scales[i] = scale;
    }

    push(F_NODE_MINIATURE, flags, scales);
  }

  if (payload.annotations != null) {
    const json = new TextEncoder().encode(
      JSON.stringify(payload.annotations.map(persistentAnnotation)),
    );
    push(F_ANNOTATIONS, new Uint32Array([json.length]), json);
  }

  let size = HEADER_BYTES;

  for (const s of sections) {
    size = alignTo(size, s.BYTES_PER_ELEMENT);
    size += s.byteLength;
  }

  const buffer = new ArrayBuffer(size);
  const dv = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  dv.setUint32(0, MAGIC, true);
  dv.setUint32(4, VERSION, true);
  dv.setUint32(8, nodeCount, true);
  dv.setUint32(12, edgeCount, true);
  dv.setUint32(16, flags, true);
  dv.setUint32(20, size, true);

  let off = HEADER_BYTES;

  for (const s of sections) {
    off = alignTo(off, s.BYTES_PER_ELEMENT);
    bytes.set(new Uint8Array(s.buffer, s.byteOffset, s.byteLength), off);
    off += s.byteLength;
  }

  return buffer;
};

/**
 * Deserialize a `serializeElements` buffer (or a view over one) back into
 * the columnar elements form.  Numeric columns are zero-copy views into
 * the given buffer; a misaligned view is copied once to realign.
 *
 * @param input — a `serializeElements` buffer, or a view over one
 * @returns the columnar form, whose numeric columns are **views into the
 *   input** rather than copies — so the buffer must outlive the result,
 *   and writing into either is visible through the other.  Graph-level
 *   `data` is the exception in two ways: it is decoded from JSON rather
 *   than viewed, and `cy.add()` deliberately ignores it (see
 *   `ColumnarElements.data`)
 * @throws if the platform is big-endian, or the buffer is too short,
 *   truncated or of an unsupported format version
 *
 * @example
 * const payload = cytoscape.deserializeElements(cy.serialize());
 * console.log(payload.nodes.count); // 3
 */
export const deserializeElements = (
  input: ArrayBuffer | ArrayBufferView,
): ColumnarElements => {
  assertLittleEndian();

  let buffer: ArrayBuffer;
  let base: number;
  let byteLength: number;

  if (ArrayBuffer.isView(input)) {
    buffer = input.buffer as ArrayBuffer;
    base = input.byteOffset;
    byteLength = input.byteLength;
  } else {
    buffer = input;
    base = 0;
    byteLength = input.byteLength;
  }

  if (base % 8 !== 0) {
    // typed-array views need element-aligned byte offsets (f64 columns need 8)
    const copy = new Uint8Array(byteLength);

    copy.set(new Uint8Array(buffer, base, byteLength));
    buffer = copy.buffer;
    base = 0;
  }

  const dv = new DataView(buffer, base, byteLength);

  if (byteLength < HEADER_BYTES || dv.getUint32(0, true) !== MAGIC) {
    throw new Error(
      'Not a serialized elements buffer (see cytoscape.serializeElements)',
    );
  }

  const version = dv.getUint32(4, true);

  if (version < MIN_VERSION || version > VERSION) {
    throw new Error(
      `Unsupported serialized elements version ${version} ` +
        `(this build reads versions ${MIN_VERSION}-${VERSION})`,
    );
  }

  const nodeCount = dv.getUint32(8, true);
  const edgeCount = dv.getUint32(12, true);
  const flags = dv.getUint32(16, true);
  const total = dv.getUint32(20, true);

  if (byteLength < total) {
    throw new Error(
      `Serialized elements buffer is truncated: expected ${total} bytes, got ${byteLength}`,
    );
  }

  let off = HEADER_BYTES;

  const readU8 = (len: number): Uint8Array => {
    const view = new Uint8Array(buffer, base + off, len);

    off += len;

    return view;
  };
  const read4 = <T extends Float32Array | Float64Array | Uint32Array>(
    Ctor: (new (b: ArrayBuffer, o: number, l: number) => T) & {
      BYTES_PER_ELEMENT: number;
    },
    len: number,
  ): T => {
    off = alignTo(off, Ctor.BYTES_PER_ELEMENT);

    const view = new Ctor(buffer, base + off, len);

    off += len * Ctor.BYTES_PER_ELEMENT;

    return view;
  };
  const readScalar = (): number => read4(Uint32Array, 1)[0];

  /**
   * : bound a count read *out of the payload* against the bytes that are
   * actually left.
   *
   * Found by fuzzing. Section lengths are self-describing here, so a single
   * corrupt byte in the flags word or a data block turns a count into an
   * arbitrary u32 — and the reader would then allocate for it (`new Array(
   * dictCount)`) or loop over it before running off the end and throwing. Two
   * cases took 5.7 and 25.4 seconds to fail; one (a dictionary index, guarded
   * in `DataStore.ingestColumn`) never finished at all.
   *
   * Every count has a floor on what one item costs in bytes — a data key is
   * at least its `u32 nameLen` plus its `u32 kind`, a dictionary entry at
   * least its `u32` offset — so `count * floor > remaining` is a payload that
   * cannot be describing this buffer. That check is O(1) per count and turns
   * "allocate two billion and find out" into an immediate error.
   */
  const bounded = (
    count: number,
    bytesPerItem: number,
    what: string,
  ): number => {
    const remaining = byteLength - off;

    if (count * bytesPerItem > remaining) {
      throw new Error(
        `Serialized elements buffer declares ${count} ${what} but has only ` +
          `${remaining} bytes left — the payload is corrupt`,
      );
    }

    return count;
  };

  const nodes: ColumnarNodes = { count: nodeCount };
  let sources: Uint32Array | null = null;
  let targets: Uint32Array | null = null;

  if (flags & F_NODE_POSITIONS) {
    nodes.positions = read4(Float32Array, nodeCount * 2);
  }
  if (flags & F_NODE_PARENT) {
    nodes.parent = read4(Uint32Array, nodeCount);
  }

  if (edgeCount > 0) {
    sources = read4(Uint32Array, edgeCount);
    targets = read4(Uint32Array, edgeCount);
  }

  // ids stay packed (blob + offsets): the store ingests the bytes
  // directly and decodes id strings lazily, per element touched
  const readPacked = (count: number): PackedIds => {
    const offsets = read4(Uint32Array, count + 1);

    return { offsets, blob: readU8(offsets[count]) };
  };

  if (flags & F_NODE_IDS) {
    nodes.ids = readPacked(nodeCount);
  }

  const edgeIds = flags & F_EDGE_IDS ? readPacked(edgeCount) : undefined;

  if (flags & F_NODE_SELECTED) {
    nodes.selected = readU8(nodeCount);
  }
  if (flags & F_NODE_SELECTABLE) {
    nodes.selectable = readU8(nodeCount);
  }

  const edgeSelected = flags & F_EDGE_SELECTED ? readU8(edgeCount) : undefined;
  const edgeSelectable =
    flags & F_EDGE_SELECTABLE ? readU8(edgeCount) : undefined;

  const readDataBlock = (count: number): Record<string, DataColumn> => {
    // a key costs at least its u32 name length and its u32 kind
    const keyCount = bounded(readScalar(), 8, 'data keys');
    const data: Record<string, DataColumn> = {};
    const decoder = new TextDecoder();

    for (let k = 0; k < keyCount; k++) {
      const name = decoder.decode(
        readU8(bounded(readScalar(), 1, 'key name bytes')),
      );
      const kind = readScalar();

      if (kind === KIND_NUMBER) {
        data[name] = read4(Float64Array, count); // zero-copy; NaN = absent
      } else if (kind === KIND_DICT) {
        // a dictionary entry costs at least its u32 offset
        const dictCount = bounded(
          readScalar(),
          4,
          `entries in dictionary '${name}'`,
        );
        const dictOffsets = read4(Uint32Array, dictCount + 1);
        const dictBlob = readU8(dictOffsets[dictCount]);
        const dict = new Array<string>(dictCount);

        for (let i = 0; i < dictCount; i++) {
          dict[i] = decoder.decode(
            dictBlob.subarray(dictOffsets[i], dictOffsets[i + 1]),
          );
        }

        data[name] = { dict, indices: read4(Uint32Array, count) }; // indices zero-copy
      } else if (kind === KIND_JSON) {
        const offsets = read4(Uint32Array, count + 1);
        const blob = readU8(offsets[count]);
        const values = new Array<unknown>(count);

        for (let i = 0; i < count; i++) {
          if (offsets[i + 1] > offsets[i]) {
            values[i] = JSON.parse(
              decoder.decode(blob.subarray(offsets[i], offsets[i + 1])),
            );
          }
        }

        data[name] = values;
      } else {
        throw new Error(`Unknown serialized data column kind ${kind}`);
      }
    }

    return data;
  };

  if (flags & F_NODE_DATA) {
    nodes.data = readDataBlock(nodeCount);
  }

  const edgeData = flags & F_EDGE_DATA ? readDataBlock(edgeCount) : undefined;

  const out: ColumnarElements = { columnar: true, nodes };

  // graph-level data (round 39.2).  A pre-v4 buffer simply lacks the
  // flag, so nothing here reads the version number.
  if (flags & F_GRAPH_DATA) {
    out.data = JSON.parse(
      new TextDecoder().decode(readU8(readScalar())),
    ) as Record<string, unknown>;
  }

  // node references (round 103): packed, as the id sections are — the
  // ingest resolves the bytes against the id index, decoding nothing
  if (flags & F_NODE_REFS) {
    // a reference costs at least its u32 offset
    out.refs = readPacked(bounded(readScalar(), 4, 'node references'));
  }

  if (flags & F_NODE_MINIATURE) {
    const collapsed = readU8(nodeCount);
    const appliedCollapseScale = read4(Float64Array, nodeCount);

    for (let i = 0; i < nodeCount; i++) {
      const on = collapsed[i];
      const scale = appliedCollapseScale[i];

      if (
        on > 1 ||
        (on === 1
          ? !Number.isFinite(scale) || scale < 0 || scale > 1
          : scale !== 1)
      ) {
        throw new Error(`Serialized node miniature state at ${i} is corrupt`);
      }
    }

    nodes.collapsed = collapsed;
    nodes.appliedCollapseScale = appliedCollapseScale;
  }

  if (flags & F_ANNOTATIONS) {
    const annotations = JSON.parse(
      new TextDecoder().decode(readU8(readScalar())),
    ) as unknown;
    if (!Array.isArray(annotations))
      throw new Error('Serialized annotations section must be an array');
    out.annotations = annotations as AnnotationDefinition[];
  }

  if (edgeCount > 0) {
    const edges: ColumnarEdges = {
      count: edgeCount,
      sources: sources!,
      targets: targets!,
    };

    if (edgeIds != null) {
      edges.ids = edgeIds;
    }
    if (edgeSelected != null) {
      edges.selected = edgeSelected;
    }
    if (edgeSelectable != null) {
      edges.selectable = edgeSelectable;
    }
    if (edgeData != null) {
      edges.data = edgeData;
    }

    out.edges = edges;
  }

  return out;
};

/** UTF-8 blob + prefix byte offsets; holes (and empty strings) get zero length. */
const encodeIds = (
  ids: (string | undefined)[] | PackedIds | undefined,
  count: number,
): { offsets: Uint32Array; blob: Uint8Array } | null => {
  if (ids == null || count === 0) {
    return null;
  }

  if (isPackedIds(ids)) {
    // already the wire representation
    if (ids.offsets.length < count + 1) {
      throw new Error(`Packed ids must have ${count + 1} offsets`);
    }

    const offsets = ids.offsets.subarray(0, count + 1);

    return { offsets, blob: ids.blob.subarray(0, offsets[count]) };
  }

  const encoder = new TextEncoder();
  const offsets = new Uint32Array(count + 1);
  const joined = ids.join(''); // holes join as ''
  const blob = encoder.encode(joined);

  if (blob.length === joined.length) {
    // ASCII: per-id byte length === string length
    let end = 0;

    for (let i = 0; i < count; i++) {
      end += ids[i]?.length ?? 0;
      offsets[i + 1] = end;
    }
  } else {
    // non-ASCII: measure each id's UTF-8 length for exact byte offsets
    let end = 0;

    for (let i = 0; i < count; i++) {
      const id = ids[i];

      if (id != null && id.length > 0) {
        end += encoder.encode(id).length;
      }

      offsets[i + 1] = end;
    }
  }

  return { offsets, blob };
};

/** One data() block: keyCount, then (name, kind, column) per key. */
const encodeDataBlock = (
  data: Record<string, DataColumn> | undefined,
  count: number,
): Section[] | null => {
  if (data == null || count === 0) {
    return null;
  }

  const keys = Object.keys(data);

  if (keys.length === 0) {
    return null;
  }

  const encoder = new TextEncoder();
  const scalar = (n: number): Uint32Array => Uint32Array.of(n);
  const sections: Section[] = [scalar(keys.length)];

  for (const key of keys) {
    const name = encoder.encode(key);
    const column = data[key];

    sections.push(scalar(name.length), name);

    if (isDictColumn(column)) {
      if (column.indices.length < count) {
        throw new Error(
          `Columnar data column '${key}' must have ${count} entries`,
        );
      }

      sections.push(
        scalar(KIND_DICT),
        ...dictSections(column.dict, encoder),
        column.indices.subarray(0, count),
      );
      continue;
    }

    if (column instanceof Float64Array) {
      if (column.length < count) {
        throw new Error(
          `Columnar data column '${key}' must have ${count} entries`,
        );
      }

      sections.push(scalar(KIND_NUMBER), column.subarray(0, count));
      continue;
    }

    // plain column: classify by its present values
    let allNumber = true;
    let allString = true;

    for (let i = 0; i < count; i++) {
      const v = column[i];

      if (v == null || (typeof v === 'number' && Number.isNaN(v))) {
        continue;
      }
      if (typeof v !== 'number') {
        allNumber = false;
      }
      if (typeof v !== 'string') {
        allString = false;
      }
    }

    if (allNumber) {
      const values = new Float64Array(count).fill(NaN); // NaN = absent

      for (let i = 0; i < count; i++) {
        const v = column[i];

        if (typeof v === 'number' && !Number.isNaN(v)) {
          values[i] = v;
        }
      }

      sections.push(scalar(KIND_NUMBER), values);
    } else if (allString) {
      const dict: string[] = [];
      const index = new Map<string, number>();
      const indices = new Uint32Array(count);

      for (let i = 0; i < count; i++) {
        const v = column[i];

        if (v == null) {
          continue;
        }

        let at = index.get(v as string);

        if (at == null) {
          dict.push(v as string);
          at = dict.length;
          index.set(v as string, at);
        }

        indices[i] = at;
      }

      sections.push(scalar(KIND_DICT), ...dictSections(dict, encoder), indices);
    } else {
      // JSON fallback for booleans/objects/mixed; zero length = absent
      const offsets = new Uint32Array(count + 1);
      const parts: (Uint8Array | null)[] = new Array(count);
      let total = 0;

      for (let i = 0; i < count; i++) {
        const v = column[i];
        const json = v === undefined ? undefined : JSON.stringify(v);

        parts[i] = json === undefined ? null : encoder.encode(json);
        total += parts[i]?.length ?? 0;
        offsets[i + 1] = total;
      }

      const blob = new Uint8Array(total);

      for (let i = 0; i < count; i++) {
        if (parts[i] != null) {
          blob.set(parts[i]!, offsets[i]);
        }
      }

      sections.push(scalar(KIND_JSON), offsets, blob);
    }
  }

  return sections;
};

const dictSections = (dict: string[], encoder: TextEncoder): Section[] => {
  const offsets = new Uint32Array(dict.length + 1);
  const parts = dict.map((v) => encoder.encode(v));
  let total = 0;

  for (let i = 0; i < parts.length; i++) {
    total += parts[i].length;
    offsets[i + 1] = total;
  }

  const blob = new Uint8Array(total);

  for (let i = 0; i < parts.length; i++) {
    blob.set(parts[i], offsets[i]);
  }

  return [Uint32Array.of(dict.length), offsets, blob];
};
