// Runs that scripts have recorded and kept (the Lua object Runs): the way a craft or ship flew, to be flown again later by a
// see-through one that nothing touches. A script only says whom to record, what to keep and what to show. The page of
// whoever flew it writes it down and keeps it on that computer (runview.js), so nothing of a run is sent to anyone.
import { clamp } from './groundshape.js';
import { asNumber } from './scriptdisplay.js';
import { MODEL_FILE, modelFileOf } from './scenedata.js';

export const RUN_KINDS = ['recording', 'kept', 'run'];
export const EACH = 0.2; // seconds between two places that are written down
export const LONGEST = 1200; // seconds
const STORE = 'swr-run ';
const MOST = 50; // runs of one mode
const MOST_LETTERS = 1000000; // of all runs together: the browser gives everything the game keeps about five million
const LETTERS = 60; // of a name
const TURN = Math.PI * 2;
// how fine each part of a place is kept: seconds, x, y, z, heading, pitch, roll
const FINE = [100, 2, 2, 2, 100, 100, 100];
const PARTS = FINE.length;

// ---- a run ----

// The turn nearest to the one before, so that what lies between goes the short way round.
const nearTo = (angle, before) => angle - TURN * Math.round((angle - before) / TURN);

// A place to write down: [time, x, y, z, heading, pitch, roll], after the last one.
export const placeOf = ({ x, y, z = 0, heading = 0, pitch = 0, roll = 0 }, time, [, , , , ...last] = []) => [
  time,
  x,
  y,
  z || 0,
  ...[heading, pitch || 0, roll || 0].map((angle, index) => nearTo(angle, last[index] ?? 0))
];

// What was flown from one time to another, its times counted from the first; null when that is not enough to show.
export function cutRun(places, from, until) {
  const path = places.filter(([time]) => time >= from && time <= until).map(([time, ...place]) => [time - from, ...place]);
  return path.length > 1 ? path : null;
}

// As text: the difference to the place before, in whole numbers.
export function packPath(path) {
  let before = Array(PARTS).fill(0);
  return path
    .map(place => {
      const now = place.map((value, part) => Math.round(value * FINE[part])),
        text = now.map((value, part) => (value - before[part]).toString(36)).join(' ');
      before = now;
      return text;
    })
    .join(',');
}

export function unpackPath(text) {
  const now = Array(PARTS).fill(0),
    path = String(text)
      .split(',')
      .map(place => {
        const steps = place.split(' ');
        return now.map((value, part) => (now[part] = value + parseInt(steps[part] ?? '', 36)) / FINE[part]);
      });
  return path.length > 1 && path.every(place => place.every(Number.isFinite)) ? path : null;
}

// Where it was so many seconds into its run, on a smooth curve through the places.
export function placeAt(path, seconds) {
  let low = 0,
    high = path.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (path[middle][0] <= seconds) low = middle;
    else high = middle;
  }
  const from = path[low],
    to = path[high],
    long = to[0] - from[0] || 1,
    share = clamp((seconds - from[0]) / long),
    // (how fast it was there, from the places to both sides)
    speed = (at, part) => {
      const before = path[Math.max(0, at - 1)],
        after = path[Math.min(path.length - 1, at + 1)];
      return ((after[part] - before[part]) / (after[0] - before[0] || 1)) * long;
    },
    curve = part => {
      const back = 1 - share;
      return (
        from[part] * (1 + 2 * share) * back * back +
        speed(low, part) * share * back * back +
        to[part] * share * share * (3 - 2 * share) -
        speed(high, part) * share * share * back
      );
    },
    straight = part => from[part] + (to[part] - from[part]) * share;
  return { x: curve(1), y: curve(2), z: curve(3), heading: straight(4), pitch: straight(5), roll: straight(6) };
}

// ---- kept on this computer ----

const keyOf = (owner, name) => `${STORE}${owner} ${name}`;

// { type, scale, seconds, path }, or null
export function loadRun(owner, name) {
  try {
    const { type, scale, seconds, path } = JSON.parse(localStorage.getItem(keyOf(owner, name))),
      places = unpackPath(path);
    return places && Number.isFinite(seconds) && scale > 0 ? { type: String(type), scale, seconds, path: places } : null;
  } catch {
    return null;
  }
}

// ifShorter: only when it took less time than the one kept under this name. Says whether it was kept.
export function saveRun(owner, name, { type, scale, seconds, path }, ifShorter = false) {
  const key = keyOf(owner, name),
    before = ifShorter && loadRun(owner, name);
  if (before && before.seconds <= seconds) return false;
  try {
    const others = Object.keys(localStorage).filter(other => other.startsWith(STORE) && other !== key),
      text = JSON.stringify({ type, scale, seconds, path: packPath(path) });
    if (others.filter(other => other.startsWith(keyOf(owner, ''))).length >= MOST) throw new Error(`there are ${MOST} already`);
    if (others.reduce((sum, other) => sum + localStorage.getItem(other).length, text.length) > MOST_LETTERS)
      throw new Error('all runs together are too long');
    localStorage.setItem(key, text);
    return true;
  } catch (error) {
    console.warn(`Runs.Keep: no room for ${name}: ${error.message}`);
    return false;
  }
}

// ---- what arrives over the network ----

export function cleanRun(element) {
  const { kind, id, owner, unit, at, from, until, opacity, file } = element,
    said = { kind, id: String(id).slice(0, LETTERS), owner: String(owner), x: 0, y: 0 };
  if (kind === 'recording') return Number.isInteger(unit) && Number.isFinite(at) ? { ...said, unit, at } : null;
  if (kind === 'kept')
    return Number.isInteger(unit) && Number.isFinite(from) && Number.isFinite(until)
      ? { ...said, unit, from, until, ...(element.ifShorter === true ? { ifShorter: true } : {}) }
      : null;
  if (!Number.isFinite(at) || !Number.isFinite(opacity) || (file !== undefined && !MODEL_FILE.test(file))) return null;
  return { ...said, at, opacity: clamp(opacity), ...(file === undefined ? {} : { file }) };
}

// ---- for the script ----

export function runsObject(scripts, display, inst) {
  const now = () => scripts.world.time,
    unitOf = (what, call) => {
      const entity = scripts.land ? null : what?.__entity,
        unit = entity?.isSquad ? entity.fighters.find(craft => !craft.dead) : entity;
      if (!Number.isInteger(entity?.id)) throw new Error(`Runs.${call} needs a craft, squadron or ship of a battle in space`);
      return unit;
    },
    nameFrom = name => String(name ?? '').slice(0, LETTERS),
    recordingOf = unit => unit && inst.hud.get('recording:' + unit.id),
    put = element => display.put(inst, { ...element, x: 0, y: 0 });
  return {
    __wrap: true,
    __name: 'Runs',
    Record: what => {
      const unit = unitOf(what, 'Record'),
        { units } = scripts.world;
      // (those of craft that are lost make room)
      for (const [key, { kind, unit: id }] of inst.hud)
        if (kind === 'recording' && !units.some(other => other.id === id && !other.dead)) display.drop(inst, key);
      if (unit) put({ kind: 'recording', id: String(unit.id), unit: unit.id, at: now() });
    },
    Get_Time: what => {
      const recording = recordingOf(unitOf(what, 'Get_Time'));
      return recording ? now() - recording.at : undefined;
    },
    // ends the recording; options: { If_Shorter }
    Keep: (name, what, options) => {
      const unit = unitOf(what, 'Keep'),
        recording = recordingOf(unit);
      if (!recording) return false;
      display.drop(inst, 'recording:' + unit.id);
      if (now() - recording.at > LONGEST) {
        console.warn(`Runs.Keep: ${name} took longer than ${LONGEST / 60} minutes`);
        return false;
      }
      put({
        kind: 'kept',
        id: nameFrom(name),
        unit: unit.id,
        from: recording.at,
        until: now(),
        ...(options?.If_Shorter === true ? { ifShorter: true } : {})
      });
      return true;
    },
    // options: { Type, Opacity, Player }
    Show: (name, options) => {
      const { Type, Opacity, Player } = options || {},
        player = display.playerId(Player);
      put({
        kind: 'run',
        id: nameFrom(name),
        at: now(),
        opacity: clamp(asNumber(Opacity, 0.4)),
        ...(Type === undefined ? {} : { file: modelFileOf(Type, 'Runs.Show') }),
        ...(player === undefined ? {} : { player })
      });
    },
    Hide: name => display.drop(inst, 'run:' + nameFrom(name)),
    __missing: scripts.absent('Runs')
  };
}
