// What a script changes in the picture of a battle: its light, and particle effects and models of the mod at any place, of any
// size, still or on their way somewhere (the Lua object Scene). Like the texts of a script each is only described, with
// the time of the battle it began at, and every page works out what there is to see (battlescene.js). So whoever joins later
// sees the same, and nothing is sent while it moves. It is only a picture: nothing hits it, and it does no harm.
import { db } from '../gamedata.js';
import { asNumber } from './scriptdisplay.js';

export const SCENE_KINDS = ['light', 'effect'];
const EVEN = [1, 1, 1, 1, 1, 1]; // of the sun and of all around it: red, green, blue each
const BRIGHTEST = 20;
const MOST_POINTS = 32;
const FARTHEST = 1000000; // units from the middle of the map
const LARGEST = 10000; // times the size of its file
const LONGEST = 36000; // seconds
export const MODEL_FILE = /^[\w .-]{1,80}\.alo$/i;

const within = (value, least, most) => Math.min(most, Math.max(least, value));
const smooth = share => share * share * (3 - 2 * share);
const numbers = (list, count, least, most) =>
  Array.isArray(list) && list.length === count && list.every(Number.isFinite) ? list.map(value => within(value, least, most)) : null;

// ---- light ----

// The light of a row at a time of the battle, as in EVEN.
export function lightAt({ from, to, at, seconds }, time) {
  const share = seconds > 0 ? smooth(within((time - at) / seconds, 0, 1)) : 1;
  return to.map((value, index) => from[index] + (value - from[index]) * share);
}

const colorIn = list => numbers(list && typeof list === 'object' ? Object.values(list).map(Number) : null, 3, 0, 1) || [1, 1, 1];
const lit = (strength, color) => colorIn(color).map(value => value * within(asNumber(strength, 1), 0, BRIGHTEST));

// ---- effects ----

// Whether an effect is over: it lasts its seconds, or until the script takes it away.
export const isOver = ({ at, seconds, stays }, time) => seconds > 0 && !stays && time >= at + seconds;

const between = (points, first, share) => points[first].map((value, axis) => value + (points[first + 1][axis] - value) * share);

// Places to look at along a way, evenly far apart: a smooth curve through more than two points.
const PIECES = 16;
function curveThrough(points) {
  if (points.length < 3) return points;
  const at = index => points[within(index, 0, points.length - 1)],
    out = [points[0]];
  for (let part = 0; part < points.length - 1; part++)
    for (let piece = 1; piece <= PIECES; piece++) {
      const t = piece / PIECES,
        [a, b, c, d] = [at(part - 1), at(part), at(part + 1), at(part + 2)];
      out.push(
        b.map(
          (value, k) =>
            0.5 *
            (2 * value +
              (c[k] - a[k]) * t +
              (2 * a[k] - 5 * value + 4 * c[k] - d[k]) * t * t +
              (3 * value - a[k] - 3 * c[k] + d[k]) * t ** 3)
        )
      );
    }
  return out;
}

// The way of an effect: place(share) is where it is after that share of its time, and way(share) where it goes then.
export class EffectWay {
  constructor(points) {
    this.points = curveThrough(points);
    this.lengths = [0];
    for (let i = 1; i < this.points.length; i++)
      this.lengths.push(this.lengths[i - 1] + Math.hypot(...this.points[i].map((value, axis) => value - this.points[i - 1][axis])));
    this.long = this.lengths[this.lengths.length - 1];
  }

  pieceAt(share) {
    const gone = within(share, 0, 1) * this.long;
    let first = 0;
    while (first < this.points.length - 2 && this.lengths[first + 1] < gone) first++;
    return [first, (gone - this.lengths[first]) / (this.lengths[first + 1] - this.lengths[first] || 1)];
  }

  place(share) {
    return this.long ? between(this.points, ...this.pieceAt(share)) : this.points[0];
  }

  way(share) {
    if (!this.long) return null;
    const [first] = this.pieceAt(share);
    return this.points[first + 1].map((value, axis) => value - this.points[first][axis]);
  }
}

// ---- what arrives over the network ----

export function cleanScene(element) {
  const { kind, id, owner, at, seconds } = element,
    said = { kind, id: String(id), owner: String(owner), x: 0, y: 0 };
  if (!Number.isFinite(at) || !Number.isFinite(seconds)) return null;
  const time = { at, seconds: within(seconds, 0, LONGEST) };
  if (kind === 'light') {
    const from = numbers(element.from, 6, 0, BRIGHTEST),
      to = numbers(element.to, 6, 0, BRIGHTEST);
    return from && to ? { ...said, ...time, from, to } : null;
  }
  const points =
      Array.isArray(element.points) && element.points.length <= MOST_POINTS
        ? element.points.map(point => numbers(point, 3, -FARTHEST, FARTHEST))
        : [],
    sizes = numbers(element.sizes, 2, 0, LARGEST),
    turns = numbers(element.turns, 4, -LARGEST, LARGEST);
  if (!points.length || points.includes(null) || !sizes || !turns || !MODEL_FILE.test(element.file)) return null;
  return {
    ...said,
    ...time,
    file: element.file,
    points,
    sizes,
    turns,
    ...(element.stays === true ? { stays: true } : {}),
    ...(element.ahead === true ? { ahead: true } : {}),
    ...(Number.isInteger(element.unit) ? { unit: element.unit } : {})
  };
}

// ---- for the script ----

// The file of an effect: its name, or that of an object of the game that looks like it.
export function modelFileOf(what, call) {
  const type = what?.__type || db.type(String(what ?? '')),
    name = type ? type.str('Space_Model_Name') || type.str('Land_Model_Name') : String(what ?? ''),
    file = /\.alo$/i.test(name) ? name : name + '.alo';
  if (!MODEL_FILE.test(file)) throw new Error(`${call}: ${file} is no name of an .alo file`);
  return file;
}

export function sceneObject(scripts, display, inst) {
  const now = () => scripts.world.time,
    pointOf = what => {
      const place = scripts.at(what);
      if (!place) throw new Error('Scene.Show needs a unit or a position');
      return [place.x, place.y, place.z || 0].map(value => Math.round(within(value, -FARTHEST, FARTHEST) * 10) / 10);
    };
  // (what is over makes room for others)
  const put = element => {
    for (const [key, other] of inst.hud) if (other.kind === 'effect' && isOver(other, now())) display.drop(inst, key);
    display.put(inst, { ...element, x: 0, y: 0 });
  };
  return {
    __wrap: true,
    __name: 'Scene',
    Set_Light: values => {
      const { Sun, Sun_Color, Around, Around_Color, Seconds, Player } = values || {},
        player = display.playerId(Player),
        id = player === undefined ? 'light' : `light ${player}`,
        before = inst.hud.get('light:' + id);
      put({
        kind: 'light',
        id,
        from: before ? lightAt(before, now()) : EVEN,
        to: [...lit(Sun, Sun_Color), ...lit(Around, Around_Color)],
        at: now(),
        seconds: within(asNumber(Seconds), 0, LONGEST),
        ...(player === undefined ? {} : { player })
      });
    },
    Show: (id, what, options) => {
      const { Position, Path, Seconds, Size = 1, End_Size = Size, Facing, Pitch, Roll, Spin, Stays, Player } = options || {},
        points =
          Path && typeof Path === 'object' && !Path.__pos ? Object.values(Path).slice(0, MOST_POINTS).map(pointOf) : [pointOf(Position)],
        number = Path ? undefined : Position?.__entity?.id,
        player = display.playerId(Player);
      if (!points.length) throw new Error('Scene.Show needs a Position or a Path');
      put({
        kind: 'effect',
        id: String(id),
        file: modelFileOf(what, 'Scene.Show'),
        points,
        at: now(),
        seconds: within(asNumber(Seconds), 0, LONGEST),
        sizes: [Size, End_Size].map(size => within(asNumber(size, 1), 0, LARGEST)),
        turns: [Facing, Pitch, Roll, Spin].map(turn => asNumber(turn)),
        ...(Stays === true ? { stays: true } : {}),
        // without a facing something on its way looks where it goes
        ...(points.length > 1 && Facing === undefined ? { ahead: true } : {}),
        ...(Number.isInteger(number) ? { unit: number } : {}),
        ...(player === undefined ? {} : { player })
      });
    },
    Remove: id => display.drop(inst, 'effect:' + id),
    Remove_All: () => {
      for (const [key, { kind }] of inst.hud) if (kind === 'effect') display.drop(inst, key);
    },
    __missing: scripts.absent('Scene')
  };
}
