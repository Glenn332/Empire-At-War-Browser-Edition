// The look of a starfighter whose engines an ion cannon has knocked out: lightning over its hull (seen from outside),
// and lightning round the edges of the pilot's view with a warning and the time left (chase view and cockpit alike).
// Drawing only: the simulation decides who is hit (sim.js damage, ionStun). It follows the slowdown itself, so it shows
// exactly while the craft is slowed.

// The seconds an ion hit will keep slowing a unit, or 0. A shot that drains its power cuts its engines (ENGINES_OFF); a
// stunning one slows it (ION).
export function ionLeft(u) {
  if (!u || u.dead || !u.statuses?.length) return 0;
  const now = u.world?.time ?? 0;
  let left = 0;
  for (const s of u.statuses) if (s.kind === 'ENGINES_OFF' || s.kind === 'ION') left = Math.max(left, s.until - now);
  return left;
}

// Whether the dials show a craft's shields as knocked out by an ion storm: while they are (sfStormed: the shield keeps
// its value, but takes no hits), and until they have been back for half a second. Along a storm's edge they can go and
// come back several times a second in a mod whose shields recharge in short steps, and the number would flicker.
const stormedAt = new WeakMap();
const BACK = 0.5;
export function shieldsJammed(u) {
  if (!u) return false;
  const now = u.world?.time ?? 0;
  if (u.sfStormed) stormedAt.set(u, now);
  const back = now - (stormedAt.get(u) ?? -Infinity);
  return back >= 0 && back < BACK;
}

// How strong the first burst of the last hit still is (1 to 0 over its first 0.9 s).
export function ionBurst(u) {
  const now = u?.world?.time ?? 0;
  let k = 0;
  for (const s of u?.statuses || [])
    if ((s.kind === 'ENGINES_OFF' || s.kind === 'ION') && s.until > now) k = Math.max(k, 1 - (now - (s.until - s.dur)) / 0.9);
  return Math.min(1, Math.max(0, k));
}

// A steady random number from a seed: the lightning holds its shape for a moment, then jumps to another.
const noise = n => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const ARCS_PER_SECOND = 14;
const FAR = 5000;

// Lightning over the hull of `u`, into the renderer's beam and glow batches.
export function drawIonHull(u, bolts, sprites, camera) {
  const left = ionLeft(u);
  if (!(left > 0)) return false;
  const z = u.z || 0,
    dist = Math.hypot(camera.x - u.x, camera.y - u.y, camera.z - z);
  if (dist > FAR) return false;
  const burst = ionBurst(u),
    slot = Math.floor((u.world?.time ?? 0) * ARCS_PER_SECOND),
    r = Math.max(5, (u.visualRadius || 10) * 0.75),
    fade = Math.min(1, left / 1.5),
    // Wide enough to see from afar.
    width = Math.max(r * 0.018, dist * 0.0007) * (1 + 0.6 * burst),
    arcs = dist < 1500 ? 4 + Math.round(burst * 6) : 2 + Math.round(burst * 2);
  for (let i = 0; i < arcs; i++) {
    const seed = u.id * 13.7 + slot * 7.3 + i * 31.1;
    if (burst < 0.05 && noise(seed) < 0.3) continue; // it crackles
    let a = noise(seed + 1) * Math.PI * 2,
      b = (noise(seed + 2) - 0.5) * 2.4,
      px = 0,
      py = 0,
      pz = 0;
    for (let k = 0; k < 4; k++) {
      const q = r * (0.7 + 0.45 * noise(seed + 3 + k));
      const x = u.x + Math.cos(a) * Math.cos(b) * q,
        y = u.y + Math.sin(a) * Math.cos(b) * q,
        h = z + Math.sin(b) * q * 0.6;
      if (k) {
        bolts.add(px, py, pz, x, y, h, width * 3, 0.1 * fade, 0.28 * fade, 0.75 * fade);
        bolts.add(px, py, pz, x, y, h, width, 0.65 * fade, 0.88 * fade, fade);
      }
      px = x;
      py = y;
      pz = h;
      a += (noise(seed + 10 + k) - 0.5) * 1.8;
      b += (noise(seed + 20 + k) - 0.5) * 1.3;
    }
    sprites.add(px, py, pz, width * 5, 0.5, 0.8, 1, 0.8 * fade);
  }
  sprites.add(u.x, u.y, z, r * (1.5 + 1.8 * burst), 0.2, 0.5, 1, (0.14 + 0.06 * noise(slot) + 0.6 * burst) * fade);
  return true;
}

// The same for the pilot: a blue edge to the view with lightning crawling in from it, stronger in the cockpit, where
// the hull itself is out of sight, and a warning with the time left unless the HUD is off.
export function drawIonView(ctx, u, { width, height, scale = 1, cockpit = 0, label = true, font = 'sans-serif' }) {
  const left = ionLeft(u);
  if (!(left > 0)) return false;
  const burst = ionBurst(u),
    now = u.world?.time ?? 0,
    slot = Math.floor(now * ARCS_PER_SECOND),
    fade = Math.min(1, left / 1.5),
    strength = (0.55 + 0.45 * cockpit) * fade,
    cx = width / 2,
    cy = height / 2;
  ctx.save();
  const g = ctx.createRadialGradient(cx, cy, Math.min(width, height) * 0.4, cx, cy, Math.max(width, height) * 0.68);
  const edge = Math.min(0.75, (0.2 + 0.07 * noise(slot) + 0.4 * burst) * strength);
  g.addColorStop(0, 'rgba(30, 120, 255, 0)');
  g.addColorStop(1, `rgba(50, 150, 255, ${edge.toFixed(3)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);

  ctx.lineJoin = 'round';
  const arcs = 5 + Math.round(3 * cockpit + 8 * burst);
  for (let i = 0; i < arcs; i++) {
    const seed = slot * 5.9 + i * 17.3;
    if (burst < 0.05 && noise(seed) < 0.35) continue;
    // From somewhere on the edge of the view, part of the way in: the middle stays clear to fly and aim by.
    const side = Math.floor(noise(seed + 1) * 4),
      along = noise(seed + 2);
    let x = side === 0 ? 0 : side === 1 ? width : along * width,
      y = side === 2 ? 0 : side === 3 ? height : along * height;
    const inward = Math.atan2(cy - y, cx - x),
      step = Math.min(width, height) * (0.022 + 0.014 * cockpit + 0.014 * burst);
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      const a = inward + (noise(seed + 5 + k) - 0.5) * 2.3;
      x += Math.cos(a) * step;
      y += Math.sin(a) * step;
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(70, 160, 255, ${(0.38 * strength).toFixed(3)})`;
    ctx.lineWidth = 7 * scale;
    ctx.stroke();
    ctx.strokeStyle = `rgba(215, 242, 255, ${(0.9 * strength).toFixed(3)})`;
    ctx.lineWidth = 1.8 * scale;
    ctx.stroke();
  }

  if (label) {
    const w = 250 * scale,
      h = 36 * scale,
      x = cx - w / 2,
      y = cy + 128 * scale,
      pulse = 0.75 + 0.25 * Math.sin(now * 9);
    let total = left;
    for (const s of u.statuses) if (s.kind === 'ENGINES_OFF' || s.kind === 'ION') total = Math.max(total, s.dur);
    ctx.fillStyle = 'rgba(6, 22, 48, 0.82)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = `rgba(95, 185, 255, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x, y, w, h);
    ctx.textAlign = 'center';
    ctx.font = `bold ${Math.round(12 * scale)}px ${font}`;
    ctx.fillStyle = `rgba(200, 236, 255, ${pulse.toFixed(2)})`;
    ctx.fillText(`ION HIT: SPEED REDUCED ${Math.ceil(left)}s`, cx, y + h * 0.52);
    ctx.fillStyle = 'rgba(95, 185, 255, 0.95)';
    ctx.fillRect(x + 8 * scale, y + h - 9 * scale, (w - 16 * scale) * Math.min(1, left / total), 4 * scale);
  }
  ctx.restore();
  return true;
}
