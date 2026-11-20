/** The scene or pick target's pixel dimensions and model transform. */
export interface FrameView {
  width: number;
  height: number;
  panX: number;
  panY: number;
  zoomDpr: number;
  /** 0 admits all elements, 1 the dimmed tier, 2 the emphasized tier. */
  emphasisPass: number;
}
