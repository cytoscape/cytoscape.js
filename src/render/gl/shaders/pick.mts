import { EDGE_PICK_BIT } from '../../../contract.mjs';
import { glsl } from '../glsl.mjs';
import { HEADER } from './common.mjs';
import { edgeVaryings } from './edge.mjs';

/** The integer pick target and distance-ranked depth output. */
export const PICK_OUTPUT = glsl`
uniform float pickPadPx;
out uint pickId;

void writePick(uint slot, float distance) {
  pickId = (slot + 1u) | ${EDGE_PICK_BIT >>> 0}u;
  gl_FragDepth = clamp(distance / 16384.0, 0.0, 1.0);
}
`;

/** Dashes and casing leave the owning line's centerline pickable. */
export const EDGE_PICK_FRAGMENT = glsl`${HEADER}
${edgeVaryings('in')}
${PICK_OUTPUT}
void main() {
  float distance = abs(vAcrossPx);
  if (distance > vHalfWidth + pickPadPx) discard;
  writePick(vInstanceSlot, distance);
}
`;
