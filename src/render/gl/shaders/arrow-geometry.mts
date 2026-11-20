import {
  ARROW_AXIAL_DEPTH,
  ARROW_BACK,
  ARROW_BAR_MIN_SIZE_RATIO,
  ARROW_GAP_CONST,
  ARROW_GAP_K,
  ARROW_GAP_K_DEFAULT,
  ARROW_TRIANGLE_TEE_BAR_FRONT,
} from '../../../shape-points.mjs';
import {
  ARROW_CIRCLE,
  ARROW_CIRCLE_TRIANGLE,
  ARROW_CIRCLE_TRIANGLE_RADIUS,
  ARROW_SHAPE_MASK,
  ARROW_SHIFT_SCALE,
  ARROW_SHIFT_SOURCE,
  ARROW_SHIFT_SRC_SHOWS_LINE,
  ARROW_SHIFT_TARGET,
  ARROW_SHIFT_TGT_SHOWS_LINE,
  ARROW_TEE,
  ARROW_TRIANGLE_TEE,
} from '../../../contract.mjs';
import { glsl } from '../glsl.mjs';

const fmtF32 = (value: number): string => value.toFixed(8);

const arrowGapFns = (): string => {
  let cases = '';

  for (const [id, k] of ARROW_GAP_K) {
    cases += `    case ${id}u: { return ${fmtF32(k)} * wModel * scale; }\n`;
  }

  for (const [id, c] of ARROW_GAP_CONST) {
    cases += `    case ${id}u: { return ${fmtF32(c)}; }\n`;
  }

  let depths = '';
  let backs = '';

  for (const [id, d] of ARROW_AXIAL_DEPTH) {
    depths += `    case ${id}u: { return ${fmtF32(d)}; }\n`;
  }

  for (const [id, back] of ARROW_BACK) {
    backs += `    case ${id}u: { return ${fmtF32(back)} * size; }\n`;
  }

  return glsl`
// v3's getArrowWidth: the arrow size unit, in *model* px (27.3 — the 29
// is a model-space floor, so this must not see a device width)
float arrowSizeW(float wModel, float scale) {
  return max(pow(wModel * 13.37, 0.9), 29.0) * scale;
}

// Width-aware tee bar thickness in model px, shared with shape-points.mts.
float arrowBarThicknessW(float wModel, float scale) {
  return max(${fmtF32(ARROW_BAR_MIN_SIZE_RATIO)} * arrowSizeW(wModel, scale), wModel);
}

// Furthest extent behind the tip, including the width-aware bars.
float arrowBackW(uint shape, float wModel, float scale) {
  float size = arrowSizeW(wModel, scale);
  if (shape == ${ARROW_TEE}u) { return arrowBarThicknessW(wModel, scale); }
  if (shape == ${ARROW_TRIANGLE_TEE}u) {
    return ${fmtF32(ARROW_TRIANGLE_TEE_BAR_FRONT)} * size + arrowBarThicknessW(wModel, scale);
  }
  switch (shape) {
${backs}    default: { return 0.0; }
  }
}

// v3's arrowShapes[shape].gap(edge): how far behind the node boundary
// the drawn line stops.  Generated from ARROW_GAP_K / ARROW_GAP_CONST.
float arrowGapW(uint shape, float wModel, float scale) {
  switch (shape) {
${cases}    default: { return ${fmtF32(ARROW_GAP_K_DEFAULT)} * wModel * scale; }
  }
}

// v3's arrowShapes[shape].spacing(edge): how far behind the node
// boundary the arrow *tip* sits.  Non-zero for three heads only.
float arrowSpacingW(uint shape, float wModel, float scale) {
  if (shape == ${ARROW_TEE}u) { return 1.0; }
  if (shape == ${ARROW_CIRCLE}u || shape == ${ARROW_CIRCLE_TRIANGLE}u) {
    return arrowSizeW(wModel, scale) * ${fmtF32(ARROW_CIRCLE_TRIANGLE_RADIUS)};
  }
  return 0.0;
}

// The shape ids for this edge's two ends, unpacked from edge.width's
// lane 1 (round 56 — the arrow word rides there so the vertex stages,
// which have no spare storage-buffer slot, can reach it).
uint arrowWordOf(uvec2 w) { return w.y; }
uint srcShapeOf(uint word) { return (word >> ${ARROW_SHIFT_SOURCE}u) & ${ARROW_SHAPE_MASK}u; }
uint tgtShapeOf(uint word) { return (word >> ${ARROW_SHIFT_TARGET}u) & ${ARROW_SHAPE_MASK}u; }
float scaleOfWord(uint word) {
  uint q = word >> ${ARROW_SHIFT_SCALE}u;
  return q == 0u ? 1.0 : float(q) / 16.0;
}

// How far back the head covers the edge's axis contiguously, in
// arrow-frame units.  Generated from ARROW_AXIAL_DEPTH — see the note
// there for why this is not ARROW_BACK.
float arrowAxialDepthW(uint shape, float wModel, float scale) {
  if (shape == ${ARROW_TEE}u) {
    return arrowBarThicknessW(wModel, scale) / arrowSizeW(wModel, scale);
  }
  switch (shape) {
${depths}    default: { return 0.0; }
  }
}

// Where the *drawn* line stops, in model px.
//
// v3 does not trim: it paints the line in full and then erases the
// head's footprint out of the canvas (destination-out), so the visible
// line ends wherever the head's shape ends.  v4 reproduces that with a
// trim, which costs no second pass, no extra pipeline and no change to
// how cy.png composites its background — but a trim is one distance, so
// it takes the deeper of v3's own gap and the head's contiguous axial
// depth.  Under the gap the line is inside the head either way; past the
// depth the head no longer covers the axis and v3 would show the line
// (a vee's notch is the case that makes this not simply ARROW_BACK).
float arrowDrawTrimW(uint shape, bool showsLine, float wModel, float scale) {
  float gap = arrowGapW(shape, wModel, scale);

  // An opaque filled head hides the line under it either way, so v3's
  // gap is exactly right and shortening further would cut the slivers v3
  // leaves where the head is narrower than the line.  A head that shows
  // the line — hollow, or translucent — is hidden by v3's *erase*
  // instead, which reaches the head's own depth.
  if (!showsLine) { return gap; }

  return max(gap, arrowAxialDepthW(shape, wModel, scale) * arrowSizeW(wModel, scale));
}

// The four shortenings for one edge, packed for the curve evaluators:
// (srcDrawTrim, tgtDrawTrim, srcSpacing, tgtSpacing).  The ArrowTrim
// twin — same order, same meaning.
vec4 arrowTrimOf(uvec2 w) {
  uint word = arrowWordOf(w);
  float scale = scaleOfWord(word);
  uint src = srcShapeOf(word);
  uint tgt = tgtShapeOf(word);
  // derived by the store, mirror-only: hollow or translucent
  bool srcShows = ((word >> ${ARROW_SHIFT_SRC_SHOWS_LINE}u) & 1u) == 1u;
  bool tgtShows = ((word >> ${ARROW_SHIFT_TGT_SHOWS_LINE}u) & 1u) == 1u;

  return vec4(
    arrowDrawTrimW(src, srcShows, uintBitsToFloat(w.x), scale),
    arrowDrawTrimW(tgt, tgtShows, uintBitsToFloat(w.x), scale),
    arrowSpacingW(src, uintBitsToFloat(w.x), scale),
    arrowSpacingW(tgt, uintBitsToFloat(w.x), scale));
}

// v3's shortenIntersection, verbatim including the degenerate clamp: the
// boundary point moved by 'amount' toward the far point, never past it.
vec2 shortenTowardW(vec2 pt, vec2 toward, float amount) {
  vec2 disp = pt - toward;
  float len = length(disp);
  float ratio = (len - amount) / max(len, 1e-6);
  if (ratio < 0.0) { ratio = 0.00001; }
  return toward + disp * ratio;
}

// The accessor-semantics trim (round 58): v3's plain gap/spacing per
// end, the exact twin of GraphStore.arrowTrimAt.  arrowTrimOf above
// extends hollow/translucent heads to their axial depth because it
// positions *ink* (the drawn line, the layer strokes); anchors — label
// midpoints, mid arrows, end-label walks — sit at the gap, because that
// is what midpoint() answers and where v3 builds rs.allpts.
vec4 arrowGapTrimOf(uvec2 w) {
  uint word = arrowWordOf(w);
  float scale = scaleOfWord(word);
  uint src = srcShapeOf(word);
  uint tgt = tgtShapeOf(word);

  return vec4(
    arrowGapW(src, uintBitsToFloat(w.x), scale),
    arrowGapW(tgt, uintBitsToFloat(w.x), scale),
    arrowSpacingW(src, uintBitsToFloat(w.x), scale),
    arrowSpacingW(tgt, uintBitsToFloat(w.x), scale));
}

// v3's straight-edge rs.mid (round 58): the mean of the two
// gap-shortened line ends and the two spacing-shortened arrow points —
// NOT the centre-chord midpoint, which it equals only when both ends
// carry the same head.  bs/bt are the resolved boundary points, ca/cb
// the node centres (v3 shortens toward the far *centre*).  The CPU
// twin is Collection.midpoint()'s straight branch.
vec2 straightMidW(vec2 bs, vec2 bt, vec2 ca, vec2 cb, uvec2 w) {
  vec4 t = arrowGapTrimOf(w);
  vec2 l0 = shortenTowardW(bs, cb, t.x);
  vec2 l1 = shortenTowardW(bt, ca, t.y);
  vec2 a0 = shortenTowardW(bs, cb, t.z);
  vec2 a1 = shortenTowardW(bt, ca, t.w);

  return (l0 + l1 + a0 + a1) * 0.25;
}
`;
};

/** Model-space arrow gaps, spacing, and trims generated from the shared shape tables. */
export const ARROW_GEOMETRY = arrowGapFns();
