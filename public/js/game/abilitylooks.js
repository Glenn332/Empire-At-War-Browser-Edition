// Draws the <Look> rows of the abilities of <Pilot_Abilities> (abilityfile.js) on each player's own page, from what the
// battle says is on (abilitymarks.js). Everything is made of the glows and lines the battle has anyway, and of dark spots
// that take light away. Part of flighteffects.js, so it is there in modes with <Battle_Effects>.
import * as THREE from 'three';
import { PLACE } from './abilitymarks.js';
import { AbilityShapes, MOST_POINTS } from './abilityshapes.js';
import { BoltBatch, SpriteBatch, glowTex } from './render.js';

const FULL = Math.PI * 2;
const FAR = 6000; // nothing of a craft's own is drawn past this
const AFTER = 2; // seconds something of an ability that is over is still drawn, at most
const LEAST_WIDE = 0.0009; // of how far off a line is
const MOST_DARK = 1500;
const MOST_LINES = 5000;
const FLICKER = 15; // times a second static and sparks change
const TRAIL_STEP = 0.04;
const BAND_PARTS = MOST_POINTS - 4; // a long band has its points further apart, so that it is drawn to its end
const RED = [1, 0.12, 0.08];
const SPARK = [1, 0.7, 0.3];
const PALE = [0.9, 0.96, 1];
const UP = { x: 0, y: 0, z: 1 };

const clamp = (value, least = 0, most = 1) => Math.min(most, Math.max(least, value));
const ease = share => 1 - (1 - clamp(share)) ** 3;
const mix = (one, other, share) => one + (other - one) * share;
// A steady number from 0 to 1 for two others.
const chance = (one, other = 0) => {
  const value = Math.sin(one * 127.1 + other * 311.7 + 74.7) * 43758.5453;
  return value - Math.floor(value);
};
// A steady way in any direction.
function wayFor(one, other = 0) {
  const turn = chance(one, other) * FULL,
    z = chance(one, other + 50) * 2 - 1,
    flat = Math.sqrt(1 - z * z);
  return { x: Math.cos(turn) * flat, y: Math.sin(turn) * flat, z };
}
const along = (point, way, far) => ({ x: point.x + way.x * far, y: point.y + way.y * far, z: point.z + way.z * far });
const between = (one, other, share) => ({ x: mix(one.x, other.x, share), y: mix(one.y, other.y, share), z: mix(one.z, other.z, share) });

const unitWay = (from, to) => {
  const [x, y, z] = [to.x - from.x, to.y - from.y, to.z - from.z],
    far = Math.hypot(x, y, z) || 1;
  return { x: x / far, y: y / far, z: z / far };
};

// Half the length, width and height of a hull, in sizes of the craft.
function halfOf({ model, scale }, size) {
  const { min, max } = model?.box || {};
  if (!min) return [1, 0.8, 0.35];
  return [max.y - min.y, max.x - min.x, max.z - min.z].map(long => Math.max(0.1, (long * (scale || 1)) / 2 / size));
}

// A craft as it is drawn: its middle, its size, the way it faces, and at(x ahead, y to its left, z up).
export function bodyOf(unit) {
  const view = unit.view || unit,
    ch = Math.cos(view.heading || 0),
    sh = Math.sin(view.heading || 0),
    cp = Math.cos(view.pitch || 0),
    sp = Math.sin(view.pitch || 0),
    cr = Math.cos(view.roll || 0),
    sr = Math.sin(view.roll || 0),
    middle = { x: unit.x, y: unit.y, z: unit.z || 0 };
  const at = (x, y, z) => {
    const side = y * cr + z * sr,
      up = z * cr - y * sr,
      ahead = x * cp - up * sp;
    return { x: middle.x + ch * ahead - sh * side, y: middle.y + sh * ahead + ch * side, z: middle.z + x * sp + up * cp };
  };
  const size = clamp(unit.visualRadius || unit.hitRadius || 8, 5, unit.isFighter ? 40 : 1500);
  return { ...middle, size, half: halfOf(unit, size), forward: { x: ch * cp, y: sh * cp, z: sp }, at };
}

function gunsOf(unit, size) {
  const own = unit.weapon?.muzzles?.length ? unit.weapon.muzzles : (unit.hardpoints || []).filter(({ isWeapon, fireLocal, proj }) => isWeapon && fireLocal?.length && !/TORP|MISSILE/i.test(proj?.name || '')).flatMap(({ fireLocal }) => fireLocal);
  return own.length ? own.slice(0, 4) : [-1, 1].map(side => ({ x: size * 0.7, y: side * size * 0.4, z: 0 }));
}

function wingsOf(unit, size) {
  const wide = Math.max(size * 0.55, ...gunsOf(unit, size).map(({ y }) => Math.abs(y)));
  return [-1, 1].map(side => ({ x: -size * 0.15, y: side * Math.min(wide * 1.1, size), z: 0 }));
}

// Where a look is drawn, by its On: one spot or several, each with the body it belongs to.
const SPOTS = {
  USER: ({ user }) => [bodyOf(user)],
  NOSE: ({ user }) => onHull(user, size => [{ x: size * 1.15, y: 0, z: 0 }]),
  TAIL: ({ user }) => onHull(user, size => [{ x: -size * 0.9, y: 0, z: 0 }]),
  GUNS: ({ user }) => onHull(user, size => gunsOf(user, size)),
  WINGS: ({ user }) => onHull(user, size => wingsOf(user, size)),
  TARGET: ({ targets }) => targets.slice(0, 1).filter(isThere).map(bodyOf),
  TARGETS: ({ targets }) => targets.filter(isThere).map(bodyOf),
  HELPERS: ({ targets }) => targets.slice(1).filter(isThere).flatMap(craft => onHull(craft, size => [{ x: size, y: 0, z: 0 }])),
  PLACE: ({ places }) => (places.length ? [{ x: places[0], y: places[1], z: places[2], size: 1, forward: UP }] : [])
};
const isThere = unit => !unit.dead;
function onHull(unit, spotsFor) {
  const body = bodyOf(unit);
  return spotsFor(body.size).map(({ x, y, z }) => ({ ...body, ...body.at(x, y, z) }));
}

// A line that is soft at its sides and has no white in its middle, so that it can fade out.
function softLine(size = 32) {
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const across = Math.max(0, 1 - Math.abs(x / (size - 1) - 0.5) * 2) ** 1.6,
        end = Math.max(0, 1 - (Math.abs(y / (size - 1) - 0.5) * 2) ** 6);
      pixels.fill(255 * across * end, (y * size + x) * 4, (y * size + x) * 4 + 3);
    }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// What this page knows of a mark: when its phase began here, and what its looks keep between two frames.
class Show {
  constructor(mark, skill) {
    this.mark = mark;
    this.skill = skill;
    this.phase = mark.phase;
    this.since = mark.since;
    this.endedAt = 0;
    this.seed = mark.user.id * 7 + mark.id;
    this.kept = new Map();
  }

  keep(row, make) {
    let value = this.kept.get(row);
    if (value === undefined) this.kept.set(row, (value = make()));
    return value;
  }
}

export class AbilityLooks {
  // effects: flighteffects.js, which knows the eye, the pilot and the batches
  constructor(effects) {
    this.effects = effects;
    this.renderer = effects.renderer;
    this.shows = new Map();
    this.now = 0;
    this.dark = new SpriteBatch(MOST_DARK, glowTex());
    // takes light away from what is behind it
    this.dark.mesh.material.blendSrc = THREE.ZeroFactor;
    this.dark.mesh.material.blendDst = THREE.OneMinusSrcColorFactor;
    this.dark.mesh.renderOrder = 4;
    this.lines = new BoltBatch(MOST_LINES, softLine());
    this.batches = [this.dark, this.lines];
    this.shapes = new AbilityShapes(this.renderer);
    for (const { mesh } of this.batches) this.renderer.scene.add(mesh);
  }

  dispose() {
    this.shapes.dispose();
    for (const { mesh } of this.batches) {
      this.renderer.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }

  // Each frame, after everything else of the battle's effects.
  draw(world, seconds) {
    const { pilotAbilities } = world;
    this.now = Math.max(world.time, Math.min(world.time + 0.1, this.now + seconds));
    for (const batch of this.batches) batch.begin();
    this.shapes.begin();
    this.follow(pilotAbilities);
    for (const [id, show] of this.shows) {
      if (show.endedAt && this.now - show.endedAt > AFTER) this.shows.delete(id);
      else this.drawShow(show, world);
    }
    for (const batch of this.batches) batch.end();
    this.shapes.end();
  }

  follow(abilities) {
    const there = new Set();
    for (const mark of abilities.marks) {
      there.add(mark.id);
      let show = this.shows.get(mark.id);
      const skill = show?.skill || abilities.skillOf(mark);
      if (!skill) continue;
      if (!show) this.shows.set(mark.id, (show = new Show(mark, skill)));
      if (show.phase !== mark.phase) {
        show.kept.clear();
        show.phase = mark.phase;
      }
      show.since = mark.since;
    }
    for (const [id, show] of this.shows)
      if (!there.has(id) && !show.endedAt) {
        show.endedAt = this.now;
        show.phase = 'End';
      }
  }

  drawShow(show, world) {
    const { mark, skill } = show,
      { user } = mark,
      phase = show.phase.toUpperCase(),
      isOver = phase === 'END',
      age = this.now - (isOver ? show.endedAt : show.since),
      own = user.player.team === world.viewer?.team,
      isPilot = user === this.effects.flown;
    for (const row of skill.looks) {
      if (isOver ? !row.during.includes('END') && !LASTS_ON.has(row.kind.toUpperCase()) : row.during.length && !row.during.includes(phase)) continue;
      if (!mayBeSeen(row, user, { own, isPilot })) continue;
      LOOKS[row.kind.toUpperCase()]?.call(this, { show, row, mark, skill, age, isOver, spots: this.spotsOf(row, mark) });
    }
  }

  spotsOf({ on }, mark) {
    const spots = (SPOTS[on.toUpperCase()] || SPOTS.USER)(mark);
    return spots.filter(spot => this.away(spot) < FAR || spot.size === 1);
  }

  // ---- what they are drawn with ----

  away({ x, y, z }) {
    const { eye } = this.effects;
    return Math.hypot(x - eye.x, y - eye.y, z - eye.z) || 1;
  }

  // Nothing bright right in the pilot's face.
  clear(point, near) {
    return clamp((this.away(point) - near * 0.35) / near);
  }

  glow(point, size, [r, g, b], strength) {
    const shown = strength * this.clear(point, Math.max(6, size * 0.8));
    if (shown > 0.004) this.renderer.sprites.add(point.x, point.y, point.z, size, r, g, b, shown);
  }

  shade(point, size, strength) {
    const shown = strength * this.clear(point, Math.max(6, size));
    if (shown > 0.01) this.dark.add(point.x, point.y, point.z, size, 1, 1, 1, shown);
  }

  line(one, other, width, [r, g, b], strength) {
    const shown = strength * this.clear(one, 14);
    if (shown > 0.01) this.lines.add(one.x, one.y, one.z, other.x, other.y, other.z, Math.max(width, this.away(one) * LEAST_WIDE), r * shown, g * shown, b * shown);
  }

  // A circle round a point that faces a way, or the eye without one. gaps: a function of the angle and the piece that says
  // how much of it is there.
  circle(point, radius, facing, width, tint, strength, gaps = null) {
    if (!(strength > 0.01) || !(radius > 0.2)) return;
    const { eye } = this.effects,
      away = this.away(point),
      way = facing || { x: (eye.x - point.x) / away, y: (eye.y - point.y) / away, z: (eye.z - point.z) / away },
      level = Math.hypot(way.x, way.y),
      side = level < 0.05 ? { x: 1, y: 0, z: 0 } : { x: -way.y / level, y: way.x / level, z: 0 },
      up = { x: way.y * side.z - way.z * side.y, y: way.z * side.x - way.x * side.z, z: way.x * side.y - way.y * side.x },
      pieces = Math.round(clamp(80 * Math.sqrt(radius / Math.max(away, radius * 0.6)), 14, 72));
    const at = piece => {
      const turn = (piece / pieces) * FULL,
        x = Math.cos(turn) * radius,
        y = Math.sin(turn) * radius;
      return { x: point.x + side.x * x + up.x * y, y: point.y + side.y * x + up.y * y, z: point.z + side.z * x + up.z * y };
    };
    let last = at(0);
    for (let piece = 1; piece <= pieces; piece++) {
      const next = at(piece),
        there = gaps ? gaps((piece / pieces) * FULL, piece) : 1;
      if (there > 0) this.line(last, next, width, tint, strength * there);
      last = next;
    }
  }

  // The ways a model at a spot faces, this far each: with the craft, stretched over its hull, to the eye, or level.
  axesOf(spot, facing, far) {
    if (facing === 'EYE') {
      const ahead = unitWay(spot, this.effects.eye),
        left = unitWay({ x: 0, y: 0, z: 0 }, Math.abs(ahead.z) > 0.99 ? { x: 0, y: 1, z: 0 } : { x: -ahead.y, y: ahead.x, z: 0 }),
        up = { x: ahead.y * left.z - ahead.z * left.y, y: ahead.z * left.x - ahead.x * left.z, z: ahead.x * left.y - ahead.y * left.x };
      return [ahead, left, up].map(way => along({ x: 0, y: 0, z: 0 }, way, far));
    }
    if (!spot.at || facing === 'LEVEL')
      return [
        { x: far, y: 0, z: 0 },
        { x: 0, y: far, z: 0 },
        { x: 0, y: 0, z: far }
      ];
    const [long, wide, high] = facing === 'HULL' ? spot.half : [1, 1, 1],
      middle = spot.at(0, 0, 0);
    return [spot.at(far * long, 0, 0), spot.at(0, far * wide, 0), spot.at(0, 0, far * high)].map(end => ({
      x: end.x - middle.x,
      y: end.y - middle.y,
      z: end.z - middle.z
    }));
  }

  // A crooked line from one point to another.
  crooked(one, other, width, tint, strength, seed, bends = 4, stray = 0.18) {
    const long = Math.hypot(other.x - one.x, other.y - one.y, other.z - one.z) * stray;
    let last = one;
    for (let bend = 1; bend <= bends; bend++) {
      const next = between(one, other, bend / bends);
      if (bend < bends) {
        next.x += (chance(seed, bend) - 0.5) * long;
        next.y += (chance(seed + 9, bend) - 0.5) * long;
        next.z += (chance(seed + 17, bend) - 0.5) * long;
      }
      this.line(last, next, width, tint, strength);
      last = next;
    }
  }
}

// What goes on by itself for a while when the ability is over.
const LASTS_ON = new Set(['TRAIL', 'FLARES', 'BAND']);

// A craft that hides is not given away, unless a look is for everyone or for its enemies.
function mayBeSeen({ seenBy }, user, { own, isPilot }) {
  const by = seenBy.toUpperCase();
  if (by === 'ALL') return true;
  if (by === 'ENEMY') return !own;
  if (by === 'PILOT') return isPilot;
  if (by === 'OTHERS') return !isPilot && (own || !user.cloaked);
  if (by === 'OWN_SIDE') return own;
  return own || !user.cloaked;
}

// How far a look that comes again and again, or only once, is: 0 to 1, or -1 when there is nothing to draw.
function stepOf({ Every, Seconds }, age) {
  const since = Every ? age % Every : age;
  return since >= 0 && since < Seconds ? since / Seconds : -1;
}
const fadeIn = age => clamp(age / 0.25);
const left = ({ until }, now) => until - now;

// How far a look with a shader of its own is, from 0 to 1 within its Seconds; below 0 in the time between two of them.
const shareOf = ({ row, age, isOver }) => (row.Every && !isOver ? stepOf(row, age) : clamp(age / row.Seconds));

// What the shader of a look reads: its colours and how strong it is, then its age in seconds, how far it is, a steady number of
// its own, and 1 when the ability is over.
function valuesOf(look, now) {
  const { row, age, isOver, show, mark } = look,
    step = shareOf(look);
  return {
    Look_Color: [...row.color, row.Strength * (isOver ? 1 - step : 1)],
    Look_Second_Color: [...(row.second || row.color), 1],
    Look_Time: [age, step, chance(show.seed), isOver ? 1 : 0],
    Look_Left: [Math.max(0, left(mark, now))],
    Look_Values: [0, 1, 2, 3].map(index => row.values[index] || 0)
  };
}
const keyOf = ({ show, skill, row }, index = 0) => `${show.mark.id} ${skill.looks.indexOf(row)} ${index}`;

// ---- the looks by name ----

export const LOOKS = {
  // A model of the mod, as large as the craft for each unit of its own size.
  MODEL(look) {
    const { row, spots } = look,
      step = shareOf(look);
    if (!row.model || step < 0) return;
    const size = row.grows === null ? row.Size : mix(row.Size, row.grows, step),
      values = valuesOf(look, this.now);
    for (const [index, spot] of spots.entries())
      this.shapes.model(keyOf(look, index), row.model, spot, this.axesOf(spot, row.facing.toUpperCase(), spot.size * size), values);
  },

  // The craft's own hull once more, drawn by a shader of the mod.
  HULL(look) {
    const { row, mark } = look,
      on = row.on.toUpperCase(),
      units = on === 'TARGET' ? mark.targets.slice(0, 1) : on === 'TARGETS' ? mark.targets : [mark.user];
    if (!row.shader || shareOf(look) < 0) return;
    for (const [index, unit] of units.entries()) {
      const body = bodyOf(unit);
      if (isThere(unit) && !(unit === this.effects.flown && unit.flownInside) && this.away(body) < FAR)
        this.shapes.hull(keyOf(look, index), unit, body, row, valuesOf(look, this.now));
    }
  },

  // A ribbon that stays behind it for Seconds.
  BAND(look) {
    const { row, isOver, spots, show } = look;
    if (!row.shader) return;
    const every = Math.max(TRAIL_STEP, row.Seconds / BAND_PARTS);
    const bands = show.keep(row, () => spots.map(spot => ({ points: [], size: spot.size }))),
      values = valuesOf(look, this.now);
    for (const [index, { points, size }] of bands.entries()) {
      const spot = spots[index],
        last = points.at(-1),
        newest =
          !isOver && spot
            ? {
                x: spot.x,
                y: spot.y,
                z: spot.z,
                time: this.now,
                along: last ? last.along + Math.hypot(spot.x - last.x, spot.y - last.y, spot.z - last.z) : 0
              }
            : null;
      if (newest && !(last && this.now - last.time <= every)) points.push(newest);
      while (points.length && this.now - points[0].time > row.Seconds) points.shift();
      const all = newest && points.length && points.at(-1) !== newest ? [...points, newest] : points;
      for (const point of all) {
        point.age = clamp((this.now - point.time) / row.Seconds);
        point.wide = size * mix(row.Size, row.grows ?? row.Size, point.age);
      }
      this.shapes.ribbon(keyOf(look, index), all, row, { ...values, Look_Color: [...row.color, row.Strength] }, this.effects.eye);
    }
  },

  // A ribbon from the user to its target.
  BEAM(look) {
    const { row, mark } = look,
      [target] = mark.targets;
    if (!row.shader || !target || target.dead || shareOf(look) < 0) return;
    const from = bodyOf(mark.user),
      nose = from.at(from.size, 0, 0),
      to = bodyOf(target),
      points = Array.from({ length: 17 }, (_, index) => ({
        ...between(nose, to, index / 16),
        age: index / 16,
        wide: mix(from.size * row.Size, to.size * (row.grows ?? row.Size), index / 16)
      }));
    this.shapes.ribbon(keyOf(look), points, row, valuesOf(look, this.now), this.effects.eye);
  },

  // A light that beats. With Every it is there for Seconds each time.
  GLOW({ row, mark, age, isOver, spots, show }) {
    const step = row.Every || isOver ? stepOf(row, age) : 0;
    if (step < 0) return;
    const beat = 0.8 + 0.2 * Math.sin(age * row.Pace * FULL),
      share = row.Every ? Math.sin(step * Math.PI) : isOver ? 1 - step : fadeIn(age);
    for (const [index, spot] of spots.entries()) {
      const at = row.Every && spot.at ? spot.at((chance(show.seed + Math.floor(age / row.Every), index) - 0.5) * spot.size, (chance(mark.id, index) - 0.5) * spot.size, 0) : spot;
      if (row.Dark) this.shade(at, spot.size * row.Size, row.Dark * share);
      this.glow(at, spot.size * row.Size, row.color, row.Strength * share * beat);
      if (row.second) this.glow(at, spot.size * row.Size * 0.4, row.second, row.Strength * share);
    }
  },

  // Rings that turn round it.
  RING({ row, mark, age, isOver, spots }) {
    const share = isOver ? 1 - age / row.Seconds : fadeIn(age) * (left(mark, this.now) < 1 ? 0.55 + 0.45 * Math.sin(age * 38) : 1);
    for (const spot of spots)
      for (let count = 0; count < row.Count; count++) {
        const turn = age * row.Pace + (count * Math.PI) / row.Count;
        this.circle(spot, spot.size * row.Size, { x: Math.cos(turn), y: Math.sin(turn), z: count % 2 ? -0.35 : 0.35 }, row.Width, row.color, row.Strength * share);
      }
  },

  // The edge of a ball of light round it.
  EDGE({ row, mark, age, isOver, spots }) {
    const share = isOver ? 1 - age / row.Seconds : fadeIn(age) * (left(mark, this.now) < 1 ? 0.6 + 0.4 * Math.sin(age * 30) : 1);
    for (const spot of spots) {
      this.circle(spot, spot.size * row.Size, null, row.Width, row.color, row.Strength * share);
      if (row.second) this.circle(spot, spot.size * row.Size * 1.03, null, row.Width * 0.3, row.second, row.Strength * share);
    }
  },

  // Rings that run out from it.
  SHOCK({ row, age, spots }) {
    for (const spot of spots)
      for (let count = 0; count < row.Count; count++) {
        const step = stepOf(row, age - count * 0.07);
        if (step >= 0) this.circle(spot, spot.size * mix(0.6, row.Size, ease(step)), count % 2 ? null : spot.forward, row.Width, row.color, row.Strength * (1 - step));
      }
  },

  // Rings that run along the hull, from the nose back or, with a Pace below 0, forward.
  RIPPLE({ row, age, spots }) {
    for (const spot of spots)
      for (let count = 0; count < row.Count; count++) {
        const step = stepOf(row, age - (count * (row.Every || row.Seconds * 0.3)) / row.Count);
        if (step < 0) continue;
        const x = mix(1.2, -1.2, row.Pace < 0 ? 1 - step : step);
        this.circle(spot.at(x * spot.size, 0, 0), spot.size * row.Size * Math.sqrt(Math.max(0.05, 1 - x * x * 0.6)), spot.forward, row.Width, row.color, row.Strength * Math.sin(step * Math.PI));
      }
  },

  // Sparks that fly off it.
  SPARKS({ row, age, spots, show }) {
    const step = stepOf(row, age);
    if (step < 0) return;
    const turn = show.seed + (row.Every ? Math.floor(age / row.Every) * 31 : 0);
    for (const spot of spots)
      for (let count = 0; count < row.Count; count++) {
        const way = wayFor(turn + count, 3),
          far = spot.size * mix(0.4, row.Size, ease(step) * (0.5 + 0.5 * chance(count, turn)));
        this.line(along(spot, way, far), along(spot, way, far + spot.size * 0.4), row.Width, row.color, row.Strength * (1 - step));
      }
  },

  // Light that is drawn in, in the last Seconds before it goes off. Size is how far from, in units.
  GATHER({ row, mark, spots, show }) {
    const rest = left(mark, this.now);
    if (rest > row.Seconds || rest < 0) return;
    const near = 1 - rest / row.Seconds;
    for (const spot of spots)
      for (let count = 0; count < row.Count; count++) {
        const way = wayFor(show.seed + count),
          step = (near * 1.35 + chance(count, 8) * 0.35) % 1,
          far = (1 - step) * row.Size * (0.4 + 0.6 * chance(count, 9)) + 2;
        this.line(along(spot, way, far), along(spot, way, far + 5 + 10 * (1 - step)), row.Width, row.color, row.Strength * step);
      }
  },

  // Static that jumps about the hull.
  STATIC({ row, age, isOver, spots, show }) {
    const slot = Math.floor(this.now * FLICKER) + show.seed,
      share = isOver ? 1 - age / row.Seconds : fadeIn(age);
    for (const spot of spots)
      for (let count = 0; count < row.Count; count++) {
        if (chance(slot + count, 4) < 0.35) continue;
        const from = along(spot, wayFor(slot * 3 + count, 7), spot.size * row.Size * (0.8 + 0.2 * chance(count, slot))),
          long = spot.size * row.Size * (0.3 + 0.4 * chance(count, 2));
        this.crooked(from, along(from, wayFor(slot + count * 5, 9), long), row.Width, row.color, row.Strength * share, slot + count, 3, 0.5);
      }
  },

  // Broken rings that go out as far as the ability jams or reaches.
  WAVES({ row, skill, age, isOver, spots, show }) {
    const reach = skill.values.Jam_Radius || skill.values.Range,
      slot = Math.floor(this.now * FLICKER) + show.seed,
      share = isOver ? 1 - age / row.Seconds : fadeIn(age);
    for (const spot of spots)
      for (let count = 0; count < row.Count; count++) {
        const step = (age * row.Pace + count / row.Count) % 1;
        this.circle(spot, reach * step, count % 2 ? null : UP, row.Width, row.color, row.Strength * share * (1 - step) * clamp(step * 8), (turn, piece) => (chance(slot + piece, count) > 0.3 ? 1 : 0.15));
      }
  },

  // Crooked bolts from the user to its target, for Seconds.
  BOLTS({ row, mark, age, show }) {
    const [target] = mark.targets,
      step = stepOf(row, age);
    if (!target || target.dead || step < 0) return;
    const from = bodyOf(mark.user),
      to = bodyOf(target),
      far = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1,
      slot = Math.floor(this.now * FLICKER) + show.seed;
    for (let count = 0; count < row.Count; count++) this.crooked(from, to, row.Width, row.color, row.Strength * (1 - step), slot * 5 + count, Math.round(clamp(far / 25, 6, 24)), (12 * row.Size) / far);
  },

  // Lines that wind from the user to its target, and rings that are drawn back along them.
  STRANDS({ row, mark, age, isOver }) {
    const [target] = mark.targets,
      share = isOver ? 1 - age / row.Seconds : fadeIn(age);
    if (!target || target.dead || share <= 0) return;
    const from = bodyOf(mark.user),
      to = bodyOf(target),
      far = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1,
      way = { x: (to.x - from.x) / far, y: (to.y - from.y) / far, z: (to.z - from.z) / far },
      steps = Math.round(clamp(far / 45, 5, 22));
    for (let count = 0; count < row.Count; count++) {
      let last = null;
      for (let step = 0; step <= steps; step++) {
        const part = step / steps,
          next = beside(between(from, to, part), way, part * 5 + (count * FULL) / row.Count - age * 5 * row.Pace, mix(from.size * 0.2, to.size * 0.95, part) * row.Size);
        if (last) this.line(last, next, row.Width, row.color, row.Strength * share);
        last = next;
      }
    }
    for (let count = 0; count < 5; count++) {
      const part = 1 - ((age * 1.3 * row.Pace + count / 5) % 1);
      this.circle(between(from, to, part), mix(from.size * 0.3, to.size * 1.1, part), way, row.Width * 0.7, row.second || row.color, 0.9 * row.Strength * share * clamp(part * 5));
    }
  },

  // A broken ring that closes on it in Seconds. Count: its pieces.
  BRACKETS({ row, age, isOver, spots }) {
    if (isOver) return;
    const step = ease(age / row.Seconds);
    for (const spot of spots) this.circle(spot, spot.size * mix(row.Size, 1.35, step), null, row.Width, row.color, row.Strength, turn => (Math.abs(Math.sin((turn * row.Count) / 2)) > 0.55 ? 1 : 0));
  },

  // What stays behind it for Seconds.
  TRAIL({ row, isOver, spots, show }) {
    const trails = show.keep(row, () => spots.map(() => []));
    for (const [index, points] of trails.entries()) {
      const spot = spots[index];
      if (!isOver && spot && this.now - (points.at(-1)?.time ?? -1) > TRAIL_STEP) points.push({ x: spot.x, y: spot.y, z: spot.z, time: this.now });
      while (points.length && this.now - points[0].time > row.Seconds) points.shift();
      const size = spot?.size || 8;
      for (let place = 1; place < points.length; place++) {
        const fresh = 1 - (this.now - points[place].time) / row.Seconds;
        this.line(points[place - 1], points[place], size * 0.05 * row.Width * (0.4 + fresh), row.color, row.Strength * fresh);
        if (row.second) this.line(points[place - 1], points[place], size * 0.02 * row.Width, row.second, row.Strength * fresh);
      }
    }
  },

  // Faults that jump about the hull in squares.
  FAULTS({ row, age, isOver, spots, show }) {
    const slot = Math.floor(this.now * 13) + show.seed,
      share = isOver ? 1 - age / row.Seconds : fadeIn(age);
    for (const spot of spots)
      for (let count = 0; count < row.Count; count++) {
        if (chance(slot + count, 1) < 0.35) continue;
        const x = (chance(slot, count) - 0.5) * 2 * spot.size,
          y = (chance(slot + 3, count) - 0.5) * 1.7 * spot.size,
          z = (chance(slot + 6, count) - 0.5) * 0.9 * spot.size,
          long = spot.size * (0.25 + 0.5 * chance(count, slot)),
          corner = spot.at(x + long, y, z);
        this.line(spot.at(x, y, z), corner, row.Width, row.color, row.Strength * share);
        this.line(corner, spot.at(x + long, y + (chance(count, slot + 1) - 0.5) * long * 2, z), row.Width, row.color, row.Strength * share);
      }
  },

  // Small dark things with a red eye that crawl over the hull and cut it. In the phase Gone they tumble away.
  SWARM({ row, mark, age, spots, show }) {
    const gone = mark.phase === 'Gone' ? clamp(age / 0.8) : 0,
      slot = Math.floor(this.now * 24);
    for (const spot of spots)
      for (let count = 0; count < row.Count; count++) {
        const pace = age * 0.55 * row.Pace + chance(count, 1) * 9,
          turn = chance(count, 2) * FULL + Math.sin(pace * 0.8 + count * 2) * 0.9,
          out = spot.size * (0.2 + 0.1 * chance(count, 4) + gone * 2.5),
          at = spot.at(spot.size * (Math.sin(pace * 1.1 + count) * 0.62 - gone * 3), Math.cos(turn) * out, Math.sin(turn) * out * 0.6),
          size = Math.max(0.9, spot.size * 0.12 * row.Size);
        this.shade(at, size * 1.6, 1 - gone);
        this.glow(at, size * 0.7, row.second || RED, 0.9 * (1 - gone));
        if (gone || Math.sin(pace * 3 + count) < -0.35) continue;
        this.glow(at, size * 2.2 * (0.5 + 0.7 * chance(slot, count)), row.color, row.Strength * 0.8);
        for (let spark = 0; spark < 4; spark++) {
          const way = wayFor(slot + count * 5, spark + show.seed);
          this.line(along(at, way, size), along(at, way, size * (2 + 2 * chance(slot, spark))), row.Width, SPARK, row.Strength);
        }
      }
  },

  // The puffs of a Cloud, with sparks and small bolts in them.
  CLOUD({ row, mark, skill }) {
    const { Hang_Seconds, Size } = skill.values,
      { places } = mark,
      wide = Size * row.Size,
      slot = Math.floor(this.now * 11);
    for (let at = 0; at < places.length; at += PLACE) {
      const age = this.now - places[at + 3],
        share = clamp(age / 0.6) * clamp((Hang_Seconds - age) / 1.6),
        puff = { x: places[at], y: places[at + 1], z: places[at + 2] },
        next = at + PLACE < places.length ? { x: places[at + PLACE], y: places[at + PLACE + 1], z: places[at + PLACE + 2] } : puff,
        // thin round whoever is in it, so that they see out
        open = clamp((this.away(puff) - wide * 0.7) / (wide * 1.8), 0.08, 1);
      if (share <= 0) continue;
      for (let count = 0; count < 5; count++) {
        const middle = along(between(puff, next, count / 5), wayFor(at + count, 6), wide * 0.55 * ease(age / 1.4));
        if (row.Dark) this.shade(middle, wide * 0.8, row.Dark * share * open);
        this.glow(middle, wide * 0.9, row.color, 0.16 * row.Strength * share * open);
      }
      for (let count = 0; count < row.Count; count++) {
        if (chance(slot + count, at) < 0.4) continue;
        const spark = along(between(puff, next, chance(count + 3, slot)), wayFor(slot * 3 + count, at), wide * 0.95 * chance(count, slot + at));
        this.glow(spark, 3.4, row.second || row.color, 0.9 * row.Strength * share * open);
        if (count < 3) this.crooked(spark, along(spark, wayFor(count, slot), 16), row.Width, row.second || row.color, 0.7 * row.Strength * share * open, slot + count, 3, 0.4);
      }
    }
  },

  // The ring of a Blast, at the pace its harm goes.
  WAVE({ row, skill, age, spots }) {
    const { Radius, Wave_Speed } = skill.values,
      part = (age * Wave_Speed) / Radius,
      share = part < 1 ? 1 : clamp(1 - (part - 1) / 0.35),
      radius = Math.min(Radius, Radius * part);
    for (const spot of spots) {
      this.circle(spot, radius, UP, row.Width, row.color, row.Strength * share);
      this.circle(spot, radius * 0.985, UP, row.Width * 3.5, row.second || row.color, 0.6 * row.Strength * share);
      for (let count = 1; count < row.Count; count++) this.circle(spot, radius * (1 - count * 0.055), UP, row.Width * 6, row.second || row.color, 0.12 * row.Strength * share * (1 - count / row.Count));
      if (age < 0.16) this.glow(spot, 90 * row.Size * (1 - age / 0.16), PALE, 0.85 * this.effects.shooter.liking.flashes);
    }
  },

  // Burning lures that are thrown out behind, Count each time.
  FLARES({ row, mark, age, isOver, show }) {
    const lures = show.keep(row, () => []),
      wave = row.Every ? Math.floor(age / row.Every) : 0,
      due = isOver || (!row.Every && age > 1) ? 0 : Math.min(row.Count, Math.floor((row.Every ? age % row.Every : age) / 0.09) + 1);
    for (let count = lures.filter(lure => lure.wave === wave).length; count < due; count++) lures.push(lureOf(mark.user, wave, count, lures.length, this.now));
    for (const lure of lures) {
      const flown = this.now - lure.time;
      if (flown > row.Seconds) continue;
      const share = clamp((row.Seconds - flown) / 0.8),
        at = lureAt(lure, flown);
      this.glow(at, Math.max(9 * row.Size, this.away(at) * 0.011), row.color, 0.85 * row.Strength * share);
      this.glow(at, Math.max(3.4 * row.Size, this.away(at) * 0.0045), row.second || PALE, row.Strength * share);
      let last = at;
      for (let count = 1; count < 8 && flown > count * 0.13; count++) {
        const next = lureAt(lure, flown - count * 0.13);
        if (row.Dark) this.shade(next, 2 + count, row.Dark * share * (1 - count / 8));
        this.line(last, next, row.Width, row.color, 0.5 * share * (1 - count / 8));
        last = next;
      }
    }
  },

  // The pilot's view shakes, the more the nearer. Size: how far off it is felt.
  SHAKE({ row, spots, show }) {
    show.keep(row, () => {
      const far = Math.min(...spots.map(spot => this.away(spot))),
        { cam } = this.effects.shooter;
      if (far < row.Size) cam.shake = Math.max(cam.shake, row.Strength * (1 - far / row.Size));
      return true;
    });
  },

  // The battle falls silent near it, in the last Seconds before it goes off.
  HUSH({ row, mark, spots, show }) {
    const rest = left(mark, this.now);
    if (rest <= 0 || rest > row.Seconds || !spots.some(spot => this.away(spot) < row.Size)) return;
    show.keep(row, () => {
      this.effects.shooter.game.audio.hush(rest);
      return true;
    });
  }
};
export const LOOK_KINDS = Object.keys(LOOKS);

// A point beside a line that goes this way, turned round it.
function beside(point, way, turn, far) {
  const level = Math.hypot(way.x, way.y) || 1,
    side = { x: -way.y / level, y: way.x / level },
    cos = Math.cos(turn) * far,
    sin = Math.sin(turn) * far;
  return { x: point.x + side.x * cos - way.z * side.y * sin, y: point.y + side.y * cos + way.z * side.x * sin, z: point.z + level * sin };
}

function lureOf(user, wave, count, number, time) {
  const body = bodyOf(user),
    side = count % 2 ? 1 : -1,
    from = body.at(-body.size * 0.5, side * body.size * 0.3, 0),
    to = body.at(-body.size * (3 + chance(number) * 2), side * body.size * (2.5 + 2.5 * chance(number, 1)), body.size * (chance(number, 2) * 3 - 1.8)),
    far = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1,
    speed = (55 + 30 * chance(number, 3)) / far,
    carried = (user.speed || 0) * 0.45;
  return { wave, time, from, x: (to.x - from.x) * speed + body.forward.x * carried, y: (to.y - from.y) * speed + body.forward.y * carried, z: (to.z - from.z) * speed + body.forward.z * carried };
}

// They slow down and fall away.
function lureAt({ from, x, y, z }, flown) {
  const way = (1 - Math.exp(-flown * 1.1)) / 1.1;
  return { x: from.x + x * way, y: from.y + y * way, z: from.z + z * way - 5 * flown * flown };
}
