/**
 * Puts what moves on its own (spinners, the glow) on one clock. Each change makes the web view put the whole
 * window together again, so two spinners a little out of step would cost twice as much as one.
 */

import { inUse, onUse } from "./inUse";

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

/** The keyframes of the spinners, which turn smoothly. The rest moves in steps by itself. */
const SMOOTH = ["spin", "rail-ring-sweep"];
/** One turn takes 1.5 s, so this is one step for each tick. */
const STEPS = "steps(18)";

/**
 * Turns a spinner in steps while the mouse or the keyboard is in use. On the animation and not with a style, which
 * would have the whole page styled again each time.
 */
function giveWay(animation: Animation) {
  if (!SMOOTH.includes((animation as CSSAnimation).animationName)) return;
  const easing = inUse() ? STEPS : "linear";
  if (animation.effect && animation.effect.getTiming().easing !== easing) animation.effect.updateTiming({ easing });
}

/** Follows every animation that starts in the page. */
export function keepPace() {
  document.addEventListener("animationstart", (e) => {
    if (!(e.target instanceof Element)) return;
    for (const animation of e.target.getAnimations({ subtree: true })) {
      align(animation);
      giveWay(animation);
    }
  });
  onUse(() => document.getAnimations().forEach(giveWay));
}
