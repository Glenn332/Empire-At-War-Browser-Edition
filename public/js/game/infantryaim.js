// Shot spread (radians) by stance, times `crouch` crouched and `zoom` aimed; firing adds `bloom` a second up to
// `max`, recovering `cool` a second. Tight, as in modern shooters: the first shots go where the reticle is, a long
// burst opens a little, and the view kick (KICK) is what sells the recoil.
export const SPREAD = { still: 0.004, walk: 0.01, run: 0.02, air: 0.032, crouch: 0.6, zoom: 0.5, bloom: 0.02, cool: 0.06, max: 0.008 };
// The reticle: its shapes, and colours with their CSS colour; drawn round the spread (at least `gap` px from the
// middle times the size setting, at most `gapMax`), arms `arm` px long, lines `line` px thick, the dot `dot` across.
export const RETICLE = {
  shapes: [
    ['cross', 'Cross'],
    ['crossdot', 'Cross with dot'],
    ['tcross', 'T'],
    ['ring', 'Ring'],
    ['ringdot', 'Ring with dot'],
    ['brackets', 'Brackets'],
    ['chevron', 'Chevron'],
    ['dot', 'Dot']
  ],
  colors: [
    ['white', 'White', '#ffffff'],
    ['green', 'Green', '#5cff72'],
    ['yellow', 'Yellow', '#ffe14a'],
    ['cyan', 'Cyan', '#52e6ff'],
    ['magenta', 'Magenta', '#ff5ce6'],
    ['red', 'Red', '#ff4a3a']
  ],
  hero: '#7cc7ff',
  gap: 3,
  gapMax: 46,
  arm: 6,
  line: 2,
  dot: 2.2
};
export const CFG_KEY = 'swr-shooter-settings',
  CFG_DEFAULT = {
    fov: 70,
    sens: 1,
    ads: 1,
    invert: false,
    view: 'third',
    crosshair: 'cross',
    crossColor: 'white',
    crossSize: 1,
    crossDot: true,
    mouseAssist: false,
    dmgNumbers: true,
    bob: true,
    rig: true,
    colorblind: false,
    assist: true,
    shuttle: true
  };
export function loadCfg() {
  let got = {};
  try {
    got = JSON.parse(localStorage.getItem(CFG_KEY) || '{}') || {};
  } catch {}
  return { ...CFG_DEFAULT, ...got };
}
export function updateSpread(actor, base, shooting, seconds) {
  actor.bloom = Math.max(0, Math.min(SPREAD.max, actor.bloom + (shooting ? SPREAD.bloom : -SPREAD.cool) * seconds));
  actor.spread += (base + actor.bloom - actor.spread) * Math.min(1, seconds * 8);
}

export function scatterShot(output, aim, spread, distance = 1) {
  const radius = distance * Math.tan(spread) * Math.sqrt(Math.random());
  const angle = Math.random() * Math.PI * 2;
  const pitch = Math.acos(2 * Math.random() - 1);
  output.x = aim.x + radius * Math.sin(pitch) * Math.cos(angle);
  output.y = aim.y + radius * Math.sin(pitch) * Math.sin(angle);
  output.z = aim.z + radius * Math.cos(pitch);
  return output;
}

export function pilotReticle(context, foot, height, fov) {
  const settings = foot.settings;
  const scale = Math.max(0.5, Math.min(2, +settings.crossSize || 1));
  const gap = Math.max(
    RETICLE.gap * scale,
    Math.min(RETICLE.gapMax, (Math.tan(foot.spread) * height) / 2 / Math.tan((fov * Math.PI) / 360))
  );
  const length = RETICLE.arm * scale;
  const shape = settings.crosshair;
  const radius = gap + (RETICLE.line * scale) / 2;
  const color = RETICLE.colors.find(entry => entry[0] === settings.crossColor)?.[2] || '#fff';
  for (const outline of [true, false]) {
    context.lineWidth = RETICLE.line * scale + (outline ? 2 : 0);
    context.strokeStyle = context.fillStyle = outline ? 'rgba(0,0,0,.55)' : color;
    context.beginPath();
    if (shape === 'ring' || shape === 'ringdot') context.arc(0, 0, radius, 0, Math.PI * 2);
    else if (shape === 'brackets') {
      for (let i = 0; i < 4; i++) {
        const angle = ((i + 0.5) * Math.PI) / 2;
        context.moveTo((radius + 1) * Math.cos(angle - 0.42), (radius + 1) * Math.sin(angle - 0.42));
        context.arc(0, 0, radius + 1, angle - 0.42, angle + 0.42);
      }
    } else if (shape === 'chevron') {
      context.moveTo(-length, radius + length * 0.8);
      context.lineTo(0, radius);
      context.lineTo(length, radius + length * 0.8);
    } else if (shape !== 'dot') {
      for (const side of [-1, 1]) {
        context.moveTo(side * gap, 0);
        context.lineTo(side * (gap + length), 0);
        if (side === -1 && shape === 'tcross') continue;
        context.moveTo(0, side * gap);
        context.lineTo(0, side * (gap + length));
      }
    }
    context.stroke();
    if (settings.crossDot !== false || shape.endsWith('dot')) {
      context.beginPath();
      context.arc(0, 0, RETICLE.dot * scale * (shape === 'dot' ? 0.75 : 0.5) + (outline ? 1 : 0), 0, Math.PI * 2);
      context.fill();
    }
  }
}
