// The animation handle a caller holds (round 130 split).

import { Animation } from './animation.mjs';
import { AnimationManager } from './manager.mjs';

export interface Position {
  x: number;
  y: number;
}

/** A handle to a built-but-controllable animation (from `animation()`). */
export interface AnimationHandle {
  /** Start immediately; resolves when it completes. */
  play(): Promise<void>;
  stop(jumpToEnd?: boolean): void;
  promise(): Promise<void>;
  playing(): boolean;
  /**
   * : freeze in place — values hold, the promise stays pending, and the
   * paused span is excluded from the timeline.
   */
  pause(): AnimationHandle;
  resume(): AnimationHandle;
  /** Swap the tween's ends, remapping elapsed so the current value is
   * continuous (exactly for point-symmetric easings — linear included). */
  reverse(): AnimationHandle;
  /** Elapsed fraction of the duration (read-only — no scrubbing). */
  progress(): number;
  paused(): boolean;
}

/**
 * Controls an animation created with `animation()`. Call `play()` to start,
 * then await `promise()` for completion. Pause, resume or stop it through the
 * same handle. Methods use `this`; bind a method before passing it as a
 * standalone callback.
 */
export class AnimationHandleImpl implements AnimationHandle {
  private mgr: AnimationManager;
  private ani: Animation;

  /**
   * @param mgr — the core's animation manager
   * @param ani — the built animation this handle controls
   */
  constructor(mgr: AnimationManager, ani: Animation) {
    this.mgr = mgr;
    this.ani = ani;
  }

  /** Start immediately.
   *
   * @returns resolves when the animation completes (or is stopped) */
  play(): Promise<void> {
    this.mgr.start(this.ani);

    return this.ani.promise();
  }

  /**
   * Stop in place, or at the targets with `jumpToEnd` — the whole animation,
   * whatever elements it spans. Through the manager, so a GPU-driven one
   * releases its batch.
   *
   * @param jumpToEnd — apply the final values instead of freezing
   */
  stop(jumpToEnd = false): void {
    this.mgr.stopAni(this.ani, jumpToEnd);
  }

  /** The completion promise.
   *
   * @returns resolves when the animation completes (or is stopped) */
  promise(): Promise<void> {
    return this.ani.promise();
  }

  /** Whether the animation is running and not paused.
   *
   * @returns true while playing */
  playing(): boolean {
    return this.ani.running && !this.ani.paused;
  }

  /**: freeze in place; the paused span leaves the timeline.
   *
   * @returns this handle, for chaining */
  pause(): AnimationHandle {
    this.mgr.pauseAni(this.ani);

    return this;
  }

  /** Resume a paused animation with the clock shifted.
   *
   * @returns this handle, for chaining */
  resume(): AnimationHandle {
    this.mgr.resumeAni(this.ani);

    return this;
  }

  /** Swap the tween's ends with elapsed remapped.
   *
   * @returns this handle, for chaining */
  reverse(): AnimationHandle {
    this.mgr.reverseAni(this.ani);

    return this;
  }

  /** Elapsed fraction of the duration (read-only — no scrubbing).
   *
   * @returns the fraction in [0, 1] */
  progress(): number {
    return this.ani.progress;
  }

  /** Whether the animation is paused.
   *
   * @returns true while paused */
  paused(): boolean {
    return this.ani.paused;
  }
}
