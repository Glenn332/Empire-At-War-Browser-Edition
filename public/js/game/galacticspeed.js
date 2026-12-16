export const STRATEGIC_FRAMES = [10, 20, 30, 45, 60];
export const STRATEGIC_DEFAULT = 2;
const KEY = 'swr-strategic-game-speed';

export function strategicIndex() {
  try {
    const n = parseInt(localStorage.getItem(KEY), 10);
    if (n >= 0 && n < STRATEGIC_FRAMES.length) return n;
  } catch {}
  return STRATEGIC_DEFAULT;
}
export function saveStrategicIndex(index) {
  try {
    localStorage.setItem(KEY, String(index));
  } catch {}
}
// Battle game speed, as the engine's Game Speed slider: the same five logic rates as the galaxy (10, 20, 30, 45 and 60
// frames a second against 30 for normal), so the slowest is a third of normal speed. The step is saved with the
// profile, starts at normal, and each battle opens at it. The speed keys step through the same five rates (ours: the
// engine has no keys for it) and fast forward is 2x, the top step.
export const FAST_FORWARD = 2;
export const TACTICAL_DEFAULT = 2;
const TACTICAL_KEY = 'swr-tactical-speed-step';
export function tacticalIndex() {
  try {
    // a free speed from older builds (0.5 to 2), cleared once
    localStorage.removeItem('swr-tactical-game-speed');
    const n = parseInt(localStorage.getItem(TACTICAL_KEY), 10);
    if (n >= 0 && n < STRATEGIC_FRAMES.length) return n;
  } catch {}
  return TACTICAL_DEFAULT;
}
export function saveTacticalIndex(index) {
  try {
    localStorage.setItem(TACTICAL_KEY, String(index));
  } catch {}
}
export const tacticalSpeed = () => STRATEGIC_FRAMES[tacticalIndex()] / 30;
// The next speed step up (dir 1) or down (dir -1) from a speed, held at the ends.
export function stepSpeed(speed, dir) {
  const i = Math.max(0, Math.min(STRATEGIC_FRAMES.length - 1, strategicIndexOf(speed) + dir));
  return STRATEGIC_FRAMES[i] / 30;
}
// The fast forward button: 2x, and back to the slider's speed (normal when the slider is at 2x itself).
export function fastForwardToggle(speed) {
  const base = tacticalSpeed();
  if (speed < FAST_FORWARD) return FAST_FORWARD;
  return base < FAST_FORWARD ? base : 1;
}
export const strategicMultiplier = index => STRATEGIC_FRAMES[index] / 30;
export const strategicIndexOf = speed => {
  let best = STRATEGIC_DEFAULT;
  STRATEGIC_FRAMES.forEach((f, i) => {
    if (Math.abs(f / 30 - speed) < Math.abs(STRATEGIC_FRAMES[best] / 30 - speed)) best = i;
  });
  return best;
};
