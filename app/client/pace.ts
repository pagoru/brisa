/**
 * Puts what moves on its own (spinners, the glow) on one clock. Each change makes the web view put the whole
 * window together again, so two spinners a little out of step would cost twice as much as one.
 */

/** All endless animations change 12 times a second, or a whole share of that. */
export const TICK = 1000 / 12;

/** The start nearest to `start` that is on the shared clock, so nothing seems to jump. */
export const onClock = (start: number) => Math.round(start / TICK) * TICK;

function align(animation: Animation) {
  if (animation.effect?.getTiming().iterations !== Infinity) return;
  void animation.ready.then(() => {
    if (animation.playState === "running" && typeof animation.startTime === "number") animation.startTime = onClock(animation.startTime);
  }, () => {});
}

/** Again after a pause too: an animation that goes on has a new start. */
export const alignAll = () => document.getAnimations().forEach(align);

/** Follows every animation that starts in the page. */
export const keepPace = () => document.addEventListener("animationstart", (e) => {
  if (e.target instanceof Element) e.target.getAnimations({ subtree: true }).forEach(align);
});
