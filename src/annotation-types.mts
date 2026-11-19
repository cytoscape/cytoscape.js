import type { Position } from './types.mjs';

/** The two structural annotation paint tiers. */
export type AnnotationLayer = 'background' | 'foreground';
/** Nine points on authored geometry, excluding caption overflow. */
export type AnnotationPoint =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center-left'
  | 'center'
  | 'center-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';
/** Edge anchors are the existing endpoint and midpoint geometry. */
export type AnnotationTargetPoint =
  | AnnotationPoint
  | 'source'
  | 'midpoint'
  | 'target';
/** A live attachment, shared by declarations, reads and saved definitions. */
export interface AnnotationAttachment {
  targetId: string;
  targetPoint: AnnotationTargetPoint;
  ownPoint: AnnotationPoint;
  /** Model pixels, scaled together with the graph. Defaults to zero. */
  offset?: Position;
}
/** Constants or state conditionals, without application-data mappings. */
export type AnnotationStyleValue =
  | string
  | number
  | boolean
  | {
      case: {
        when: { selected?: boolean; locked?: boolean; active?: boolean };
        then: string | number | boolean;
      }[];
      else: string | number | boolean;
    };
/** Applicable element style names, in dash case or camel case. */
export type AnnotationStyle = Record<string, AnnotationStyleValue>;
/** Common defaults followed by kind rules; each annotation's style wins last. */
export interface AnnotationStylesheet {
  defaults?: AnnotationStyle;
  shape?: AnnotationStyle;
  text?: AnnotationStyle;
  line?: AnnotationStyle;
  arrow?: AnnotationStyle;
  image?: AnnotationStyle;
}
/** Persisted authored annotation properties; identity is exclusively data.id. */
export interface AnnotationBase {
  data?: { id?: string; [key: string]: unknown };
  layer?: AnnotationLayer;
  position?: Position;
  width?: number;
  height?: number;
  style?: AnnotationStyle;
  selectable?: boolean;
  grabbable?: boolean;
  locked?: boolean;
  visible?: boolean;
  /** Preserved Desktop properties unsupported by this renderer. */
  foreign?: Record<string, string>;
}
/** The serializable declaration union, separate from graph elements. */
export type AnnotationDefinition = AnnotationBase &
  (
    | {
        kind: 'shape';
        shape?: string;
        text?: string;
        attachment?: AnnotationAttachment;
      }
    | { kind: 'text'; text?: string; attachment?: AnnotationAttachment }
    | { kind: 'image'; image?: string; attachment?: AnnotationAttachment }
    | {
        kind: 'line' | 'arrow';
        start?: Position;
        end?: Position;
        bends?: Position[];
        attachments?: {
          start?: AnnotationAttachment;
          end?: AnnotationAttachment;
        };
      }
  );
/** Authored-property updates never convert kind or identity. */
export type AnnotationPatch = Partial<AnnotationBase> & {
  kind?: AnnotationDefinition['kind'];
  shape?: string;
  text?: string;
  image?: string;
  start?: Position;
  end?: Position;
  bends?: Position[];
  attachment?: AnnotationAttachment | null;
  attachments?: {
    start?: AnnotationAttachment | null;
    end?: AnnotationAttachment | null;
  };
};
/** Structured annotation filtering; graph selectors remain graph-only. */
export interface AnnotationQuery {
  kind?: AnnotationDefinition['kind'];
  layer?: AnnotationLayer;
  selected?: boolean;
  selectable?: boolean;
  locked?: boolean;
  visible?: boolean;
  data?: Record<string, unknown>;
}
/** Resize geometry uses corners or a top-left corner and dimensions. */
export type AnnotationResize = { x1: number; y1: number } & (
  | { x2: number; y2: number }
  | { w: number; h: number }
);
