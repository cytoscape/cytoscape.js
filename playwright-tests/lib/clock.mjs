/*
Pin the page's animation clock.  Renderer ticks read performance.now(),
and the animation manager's own loop uses the rAF callback timestamp.
Both read the same pinned time so a tween stands still at the instant
the spec chooses.  rAF still schedules real frames, and timers
(setTimeout debounces) continue to run on real time.

The next spec's shared-page reset restores both methods.
`window.__clock.release()` restores them sooner.
*/

/** Hold both animation clocks at the current performance.now() value. */
export const pinClock = (page) =>
  page.evaluate(() => {
    let at = performance.now();
    const requestFrame = window.requestAnimationFrame;

    performance.now = () => at;
    window.requestAnimationFrame = (callback) =>
      requestFrame.call(window, () => callback(at));
    window.__clock = {
      advance: (ms) => {
        at += ms;
      },
      release: () => {
        delete performance.now;
        window.requestAnimationFrame = requestFrame;
      },
    };
  });

/**
 * Move the pinned clock on, between frames: two before, so an animation
 * just played has taken its start time (its first step reads the clock),
 * and two after, so the animations have stepped to the new instant.
 */
export const advanceClock = (page, ms) =>
  page.evaluate(async (ms) => {
    const frame = () => new Promise((r) => requestAnimationFrame(r));

    await frame();
    await frame();
    window.__clock.advance(ms);
    await frame();
    await frame();
  }, ms);
