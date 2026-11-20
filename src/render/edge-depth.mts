// Window depth bands shared by the WebGPU and WebGL2 drawing passes.
export const EDGE_DEPTH = 0.6875;

export const CURVED_STROKE_DEPTH = 0.94921875;
export const CURVED_STROKE_DEPTH_STEP = 2 ** -24;
export const CURVED_STROKE_DEPTH_SPAN = 4_000_000;

export const CURVED_UNDERLAY_DEPTH = 0.999;
export const CURVED_OVERLAY_DEPTH = 0.625;
export const CURVED_LAYER_DEPTH_STEP = 2 ** -22;
export const CURVED_LAYER_DEPTH_FRINGE = 2 ** -23;
export const CURVED_LAYER_DEPTH_SPAN = 200_000;
