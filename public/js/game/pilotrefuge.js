// Computer pilots who seek cover for a while from a place or from something far off, such as a flare of the sun, and regions
// they keep out of, such as a storm (the Lua calls Control.Take_Cover and Control.Avoid). A mode's script says so for a whole
// side, for single craft or for everyone. The pilots of <Computer_Pilots> ask in every step (combatpilots.js), so
// without a call it costs nothing. People fly where they like.
import { isExposed, wayFrom } from './battleevents.js';

const LOOKS_EVERY = 1.5; // seconds between two looks for a place in cover
const FIRST_LOOKS = { craft: 20, seconds: 0.7 }; // and in which the first looks after a call are spread, by the number of the craft
const MOST_REGIONS = 64;
const MOST_CALLS = 32;
const LEAST_COVER = 60; // units from the middle of what gives cover to its side
const BEHIND = 130; // units behind its hull,
const ROWS = [0, 60, 120, 180, 240, 300]; // and so much more, so that many craft behind one hull have room
const ASIDE = [0, 0.15, -0.15, 0.3, -0.3, 0.45, -0.45, 0.6, -0.6]; // of the half width of a hull: craft beside each other,
const WIDEST = 250; // as if it were at most so wide,
const LAYERS = [0, 35, -35, 70, -70]; // and above and below each other
const ROOM = 32; // units between two places
const ROUND_IT = [
  [25, 0, 0],
  [-25, 0, 0],
  [0, 25, 0],
  [0, -25, 0],
  [0, 0, 15],
  [0, 0, -15]
];
const MOST_TRIED = 6; // of the nearest hulls
const ENEMY_COVER = 1.8; // how many times as far that of an enemy counts
const THERE = 90; // units from its place at which a pilot is there
const WAITS = 0.08; // of its top speed that it drifts there with, in a narrow circle that stays in the shade
const CIRCLE = 20;
const ROUND = [0, 300, 700, 1200]; // over land: how far off it looks behind hills and buildings, eight ways each
const LOW = 70;
const BESIDE = [
  [200, 0],
  [-200, 0],
  [0, 200],
  [0, -200]
];
const LOOKS_AHEAD = 1.4; // seconds of flight before the edge of a region at which a pilot turns
const AHEAD = 800;

const between = (one, other) => Math.hypot(one.x - other.x, one.y - other.y, (one.z || 0) - (other.z || 0));

// Whether a call is about this craft. who: "All", { player } or a set of craft and squadrons
const isMeant = (who, craft) =>
  who === 'All' || (who.player === undefined ? who.has(craft) || who.has(craft.squad) : who.player === craft.player);

export class PilotRefuge {
  constructor() {
    this.calls = []; // to take cover: { who, from, until }
    this.regions = new Map(); // by name: { who, where, radius, until }
    this.places = new WeakMap(); // where a craft hides: { call, place, lookAt }
  }

  takeCover(who, from, until) {
    if (this.calls.length >= MOST_CALLS) this.calls.shift();
    this.calls.push({ who, from, until });
  }

  // Everyone comes out again.
  endCover() {
    this.calls = [];
  }

  avoid(name, region) {
    if (!region) this.regions.delete(name);
    else if (this.regions.has(name) || this.regions.size < MOST_REGIONS) this.regions.set(name, region);
    else throw new Error(`No more than ${MOST_REGIONS} regions can be avoided`);
  }

  // The order of a pilot for this step, or null to go on as its squadron does.
  guide(pilots, pilot, order) {
    const { calls, regions } = this;
    if (!calls.length && !regions.size) return order;
    const { time } = pilots.world,
      call = calls.findLast(({ who, until }) => time < until && isMeant(who, pilot.craft));
    if (calls.length && !call && calls.every(({ until }) => time >= until)) this.calls = [];
    return this.keepOut(pilots, pilot, (call && this.hide(pilots, pilot, call)) || order);
  }

  hide(pilots, { craft, top }, call) {
    const { world, order } = pilots;
    let kept = this.places.get(craft);
    if (kept?.call !== call) {
      // (until its first look it goes on as before, to the place of an earlier call that still holds too)
      const place = this.calls.includes(kept?.call) ? kept.place : null,
        wait = ((craft.id % FIRST_LOOKS.craft) / FIRST_LOOKS.craft) * FIRST_LOOKS.seconds;
      kept = { call, place, lookAt: world.time + wait };
      this.places.set(craft, kept);
    }
    if (world.time >= kept.lookAt) {
      kept = {
        call,
        place: placeInCover(world, craft, call.from, kept.place, () => this.takenBy(world, craft, call)),
        lookAt: world.time + LOOKS_EVERY
      };
      this.places.set(craft, kept);
    }
    const place = kept.place && placeOf(kept.place);
    if (!place) return null;
    const isThere = between(craft, place) < THERE,
      angle = Math.atan2(craft.y - place.y, craft.x - place.x) + 1;
    craft.fstate.mode = 'break';
    return Object.assign(order, {
      x: place.x + (isThere ? Math.cos(angle) * CIRCLE : 0),
      y: place.y + (isThere ? Math.sin(angle) * CIRCLE : 0),
      z: place.z,
      v: top * (isThere ? WAITS : 1),
      k: 1,
      fire: null,
      isHiding: true
    });
  }

  // The places behind hulls the others have.
  takenBy(world, craft, call) {
    const taken = [];
    for (const other of world.units) {
      const kept = other !== craft && other.isFighter && !other.dead && this.places.get(other),
        place = kept?.call === call && kept.place?.body && placeOf(kept.place);
      if (place) taken.push(place);
    }
    return taken;
  }

  // Turns a pilot aside before the edge of a region, and out of one it is in by the shortest way.
  keepOut(pilots, { craft, top }, wanted) {
    const { world, order } = pilots;
    let out = wanted;
    for (const [name, { who, where, radius, until }] of this.regions) {
      // (round a squadron it goes along with the first of its craft that is left)
      const place = where.isSquad ? where.fighters.find(({ dead }) => !dead) : where;
      if (world.time >= until || !place || place.dead) {
        this.regions.delete(name);
        continue;
      }
      const far = between(craft, place),
        edge = radius + top * LOOKS_AHEAD;
      if (far >= edge || !isMeant(who, craft)) continue;
      const away = far > 1 ? [craft.x - place.x, craft.y - place.y, (craft.z || 0) - (place.z || 0)].map(part => part / far) : [1, 0, 0],
        to = out ? [out.x - craft.x, out.y - craft.y, out.z - (craft.z || 0)] : [Math.cos(craft.heading), Math.sin(craft.heading), 0],
        long = Math.hypot(...to) || 1,
        inward = Math.min(
          0,
          to.reduce((sum, part, axis) => sum + (part / long) * away[axis], 0)
        ),
        push = far < radius ? 1.5 : ((edge - far) / (edge - radius)) * 0.6;
      if (far >= radius && !inward) continue;
      const way = to.map((part, axis) => part / long - away[axis] * inward + away[axis] * push);
      out = Object.assign(order, {
        x: craft.x + way[0] * AHEAD,
        y: craft.y + way[1] * AHEAD,
        z: (craft.z || 0) + way[2] * AHEAD,
        v: far < radius ? top : (out?.v ?? top),
        k: out?.k ?? 1,
        fire: out?.fire ?? null
      });
    }
    return out;
  }
}

// A place behind a hull goes along with it.
const placeOf = ({ x, y, z, body }) => (body ? !body.dead && { x: body.x + x, y: body.y + y, z: (body.z || 0) + z } : { x, y, z });

// Where a craft is in cover, nearest first, or null. before: the place it had, which it keeps while it is one.
// takenByOthers: gives the places others have
export function placeInCover(world, craft, from, before = null, takenByOthers = () => []) {
  const { environment } = world.map || {},
    isHidden = place => !!place && !isExposed(world, { ...place, isFighter: true }, from, environment);
  if (before && isHidden(placeOf(before))) return before;
  const hulls = [];
  for (const body of world.units) {
    const wide = Math.max(body.hitRadius || 0, body.collR || 0);
    if (body.isFighter || body.dead || body.hyper || wide < LEAST_COVER || (world.ground && body.isStructure)) continue;
    const spots = spotsBehind(craft, body, wide, wayFrom(from, body, environment)),
      isEnemy = body.player?.id >= 0 && body.player.team !== craft.player.team;
    hulls.push({ spots, far: between(craft, placeOf(spots[0])) * (isEnemy ? ENEMY_COVER : 1) });
  }
  hulls.sort((one, other) => one.far - other.far);
  const taken = hulls.length ? takenByOthers() : [];
  let behind = null;
  for (const { spots } of hulls.slice(0, MOST_TRIED)) if ((behind = mostHidden(spots, isHidden, taken))) break;
  return (world.ground && nearGround(world.ground, craft, isHidden)) || behind;
}

// Places behind a hull, away from what a craft hides from, which craft of a wing try in a different order.
function spotsBehind({ id }, body, wide, [x, y, z]) {
  const spots = [];
  for (const back of ROWS)
    for (const up of LAYERS)
      for (let number = 0; number < ASIDE.length; number++) {
        const aside = ASIDE[(id + number) % ASIDE.length] * Math.min(WIDEST, wide),
          away = wide + BEHIND + back;
        spots.push({ body, x: -x * away - y * aside, y: -y * away + x * aside, z: up - z * away });
      }
  return spots;
}

// The first place no other craft has and with cover also round it, as a craft drifts there, else the first in cover at all.
function mostHidden(spots, isHidden, taken) {
  let some = null;
  for (const spot of spots) {
    const { x, y, z } = placeOf(spot);
    if (taken.some(place => Math.abs(place.x - x) < ROOM && Math.abs(place.y - y) < ROOM && Math.abs(place.z - z) < ROOM)) continue;
    if (!isHidden({ x, y, z })) continue;
    if (ROUND_IT.every(([aside, along, up]) => isHidden({ x: x + aside, y: y + along, z: z + up }))) return spot;
    some ||= spot;
  }
  return some;
}

// The nearest place where also what a craft circles over is in cover, else the best of all.
function nearGround(ground, craft, isHidden) {
  let best = null,
    most = 0;
  const placeAt = (x, y) => ({ x, y, z: ground.surfaceAt(x, y) + LOW });
  for (const far of ROUND)
    for (let turn = 0; turn < (far ? 8 : 1); turn++) {
      const angle = ((turn + (craft.id % 8) / 8) * Math.PI) / 4,
        x = craft.x + Math.cos(angle) * far,
        y = craft.y + Math.sin(angle) * far,
        place = placeAt(x, y);
      if (!isHidden(place)) continue;
      const beside = BESIDE.filter(([aside, along]) => isHidden(placeAt(x + aside, y + along))).length;
      if (beside === BESIDE.length) return place;
      if (beside >= most) [best, most] = [place, beside + 1];
    }
  return best;
}
