// The model can still be fading after gameplay sight changes. Integrate in battle
// frames so render frequency and extra paints while paused do not change the curve.
const step = 1 / 30;
const frequency = 8;
const interval = frequency * step;
const damping = 1 / (1 + interval + 0.48 * interval ** 2 + 0.235 * interval ** 3);

// A craft put into the battle in full sight of `viewer`: drawn from its first frame, not faded in.
export function showAtOnce(unit, viewer, time) {
  unit.fogViewer = viewer;
  unit.fogA = 1;
  unit.fogV = 0;
  unit.fogFrame = Math.floor(time * 30 + 1e-6);
}

export function fogOpacity(unit, visible, frame, viewer) {
  const goal = visible ? 1 : 0;
  if (unit.fogA === undefined || unit.fogViewer !== viewer || frame < unit.fogFrame) {
    unit.fogViewer = viewer;
    unit.fogA = goal;
    unit.fogV = 0;
    unit.fogFrame = frame;
    return goal;
  }
  // Settled models poll once per second. During a fade every battle frame counts.
  const settled = unit.fogA === 0 || unit.fogA === 1;
  const next = unit.fogFrame + (settled ? 30 : 1);
  if (frame < next) return unit.fogA;
  if (unit.fogA === goal) {
    unit.fogFrame += 30 * Math.floor((frame - unit.fogFrame) / 30);
    return goal;
  }
  if (unit.type.bool('Last_State_Visible_Under_FOW')) {
    unit.fogA = goal;
    unit.fogV = 0;
  }
  for (let i = next; i <= frame && unit.fogA !== goal; i++) {
    const delta = unit.fogA - goal;
    const change = (unit.fogV + frequency * delta) * step;
    unit.fogA = goal + (delta + change) * damping;
    unit.fogV = (unit.fogV - frequency * change) * damping;
    if (Math.abs(unit.fogA - goal) < 0.0001) {
      unit.fogA = goal;
      unit.fogV = 0;
    }
  }
  unit.fogFrame = frame;
  return unit.fogA;
}
