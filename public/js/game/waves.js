// The <Waves> of plain water under a battle over land: how high it stands at a place and time, which is the same number for
// what is drawn and for what craft and shots meet, and on every page, as only the place and the clock of the battle go into
// it. Also the level of any water, when a script moves it (the Lua object Ground). groundwater.js draws both.
//
//   <Waves Solid="Yes" Foam="1" Wind="0.5" Calm_Depth="6" Full_Depth="40">      in a <Ground>, or in <Grounds> for all
//     <Wave Height="14" Length="320" Direction="30" Speed="22" Sharpness="0.5" />   up to four, added up
//   </Waves>
import { clamp, easedBetween } from './groundshape.js';
import { isYes, numberIn } from './effectrows.js';

const MOST_WAVES = 4;
const MOST_HIGH = 400;
const CORNERS = 4; // a wave is at least so many squares of the ground long, or its shape is lost
const RUNS = 1.25; // how fast a wave of this length runs by itself, times the root of its length
const SHARPEST = 4; // the power a wave of sharpness 1 is narrowed with
const SETTLES = 1200; // units past the even grid over which waves lie down, as the squares get larger there
const SEEN_LENGTHS = 60; // how many lengths off a wave is half as steep to the eye, before it would flicker
const LOOKS = { each: 8, most: 48 }; // along a line: so many to a wave, and no more than this on a piece of it
const HALVES = 10;
const DEGREES = Math.PI / 180;
const TURN = Math.PI * 2;

// { isSolid, foam, wind, calm, full, waves: [{ height, length, direction, speed, power }] }, or null without the row
export function readWaves(node) {
  if (!node) return null;
  const calm = numberIn(node.attrs.Calm_Depth, 4, 0, 1000);
  return {
    isSolid: isYes(node.attrs.Solid),
    foam: numberIn(node.attrs.Foam, 0, 0, 2),
    wind: numberIn(node.attrs.Wind, 0, 0, 4),
    calm,
    full: Math.max(calm + 1, numberIn(node.attrs.Full_Depth, 40, 1, 2000)),
    waves: node
      .all('Wave')
      .slice(0, MOST_WAVES)
      .map(({ attrs }) => {
        const length = numberIn(attrs.Length, 300, 40, 6000);
        return {
          height: numberIn(attrs.Height, 8, 0, MOST_HIGH),
          length,
          direction: numberIn(attrs.Direction, 0, -3600, 3600),
          speed: numberIn(attrs.Speed, RUNS * Math.sqrt(length), -1000, 1000),
          power: 1 + (SHARPEST - 1) * numberIn(attrs.Sharpness, 0.3, 0, 1)
        };
      })
  };
}

const STILL = { isSolid: false, foam: 0, wind: 0, calm: 0, full: 1, waves: [] };

// How high a wave of height 1 stands on the average, so that the sea as a whole stays at its level.
function middleOf(power) {
  let sum = 0;
  for (let i = 0; i < 64; i++) sum += (0.5 + 0.5 * Math.sin((i / 64) * TURN)) ** power;
  return sum / 64;
}

// Something that goes from one value to another in so many seconds of the battle.
class Change {
  constructor(value) {
    this.from = this.to = this.now = value;
    this.begins = this.seconds = 0;
    this.isDone = true;
  }

  // now: what it is at that time already, as on a page that hears of it late
  turnTo(value, seconds, time) {
    this.follow(time);
    Object.assign(this, { from: this.now, to: value, begins: time, seconds });
    this.follow(time);
  }

  follow(time) {
    const share = this.seconds > 0 ? clamp((time - this.begins) / this.seconds, 0, 1) : 1;
    this.isDone = share === 1;
    this.now = this.from + (this.to - this.from) * share * share * (3 - 2 * share);
  }

  get most() {
    return this.isDone ? this.to : Math.max(this.from, this.to);
  }
}

export class Waves {
  // ground: a FlightGround; row: of readWaves, or null for water whose level alone moves
  constructor(ground, row) {
    const { grid, numbers, water } = ground;
    this.ground = ground;
    this.row = row || STILL;
    this.isSolid = this.row.isSolid;
    this.time = 0;
    this.waves = this.row.waves.map(({ height, length, direction, speed, power }) => {
      const long = Math.max(length, CORNERS * numbers.cell),
        way = direction * DEGREES;
      return {
        high: new Change(height),
        x: (Math.cos(way) * TURN) / long,
        y: (Math.sin(way) * TURN) / long,
        turns: speed / long,
        long,
        power,
        middle: middleOf(power),
        now: 0,
        phase: 0
      };
    });
    this.level = new Change(water);
    this.shortest = Math.min(...this.waves.map(({ long }) => long), 1000);
    // (half of the even grid, where the waves are as high as they get)
    this.edgeX = grid ? ((grid.columns - 1) * grid.cell) / 2 : Infinity;
    this.edgeY = grid ? ((grid.rows - 1) * grid.cell) / 2 : Infinity;
    this.follow(0);
  }

  // How much the wind of the battle raises them: a steady wind, as gusts do not move a sea.
  get windShare() {
    const { wind } = this.ground.weather || {};
    return 1 + this.row.wind * (wind ? wind.strength * (1 - wind.gusts / 2) : 0);
  }

  follow(time) {
    this.time = time;
    this.level.follow(time);
    this.ground.water = this.level.now;
    const share = this.windShare;
    for (const wave of this.waves) {
      wave.high.follow(time);
      wave.now = wave.high.now * share;
      const turns = wave.turns * time;
      wave.phase = -(turns - Math.floor(turns)) * TURN;
    }
  }

  // The highest the water can stand until a script moves it again, over its level now and at its highest level.
  get crest() {
    return this.waves.reduce((sum, { high, middle }) => sum + high.most * (1 - middle), 0) * this.windShare;
  }

  get highest() {
    return this.level.most + (this.isSolid ? this.crest : 0);
  }

  // How steep the water can be now, where all waves are at their steepest.
  get steepest() {
    return this.waves.reduce((sum, { now, x, y, power }) => {
      const up = 1 - 1 / (2 * power); // how far up it is steepest
      return sum + now * Math.hypot(x, y) * power * up ** (power - 0.5) * Math.sqrt(1 - up);
    }, 0);
  }

  // heights: one number for all waves, as a share of the heights the file gives them, or the height of each
  setHeights(heights, seconds, time) {
    this.waves.forEach(({ high }, i) => {
      const value = Array.isArray(heights) ? heights[i] : this.row.waves[i].height * heights;
      if (Number.isFinite(value)) high.turnTo(clamp(value, 0, MOST_HIGH), seconds, time);
    });
    this.follow(time);
  }

  setLevel(level, seconds, time) {
    this.level.turnTo(level, seconds, time);
    this.follow(time);
  }

  // How much of the waves there is over this much water at a place: none in the shallows, and none far out.
  shareAt(x, y, deep) {
    const { calm, full } = this.row,
      past = Math.max(Math.abs(x) - this.edgeX, Math.abs(y) - this.edgeY);
    return easedBetween(calm, full, deep) * (past > 0 ? 1 - easedBetween(0, SETTLES, past) : 1);
  }

  // How far over or under the level the water stands where it is so deep.
  riseAt(x, y, deep) {
    if (!this.waves.length || deep <= this.row.calm) return 0;
    let rise = 0;
    for (const { now, phase, power, middle, x: alongX, y: alongY } of this.waves)
      if (now) rise += now * ((0.5 + 0.5 * Math.sin(x * alongX + y * alongY + phase)) ** power - middle);
    return rise && rise * this.shareAt(x, y, deep);
  }

  // The same on the very triangle that is drawn there, as FlightGround.heightAt has it for the ground.
  drawnRiseAt(x, y) {
    if (!this.waves.length) return 0;
    const { ground } = this,
      { xs, ys, columns, heights } = ground.far,
      column = ground.columnAt(x),
      row = ground.rowAt(y),
      across = (x - xs[column]) / (xs[column + 1] - xs[column]),
      along = (y - ys[row]) / (ys[row + 1] - ys[row]),
      riseOf = (right, up) => this.riseAt(xs[column + right], ys[row + up], ground.water - heights[(row + up) * columns + column + right]),
      here = riseOf(0, 0),
      opposite = riseOf(1, 1);
    if (across >= along) {
      const beside = riseOf(1, 0);
      return here + (beside - here) * across + (opposite - beside) * along;
    }
    const above = riseOf(0, 1);
    return here + (above - here) * along + (opposite - above) * across;
  }

  // The water as it is drawn, whether or not anything meets its waves; -Infinity where the ground is above it.
  drawnAt(x, y) {
    const { water } = this.ground,
      deep = water - this.ground.heightAt(x, y);
    return deep > 0 ? water + this.drawnRiseAt(x, y) : -Infinity;
  }

  // The same over land: the ground there.
  surfaceAt(x, y) {
    return Math.max(this.drawnAt(x, y), this.ground.heightAt(x, y));
  }

  // Where a short line first meets the water, as a share of it, or -1.
  hit(x0, y0, z0, x1, y1, z1) {
    const top = this.ground.water + this.crest;
    if (Math.min(z0, z1) >= top) return -1;
    const overAt = share => z0 + (z1 - z0) * share - this.drawnAt(x0 + (x1 - x0) * share, y0 + (y1 - y0) * share),
      first = z0 > top ? (z0 - top) / (z0 - z1) : 0,
      last = z1 > top ? (top - z0) / (z1 - z0) : 1,
      looks = clamp(Math.ceil((Math.hypot(x1 - x0, y1 - y0) * (last - first) * LOOKS.each) / this.shortest), 1, LOOKS.most);
    if (overAt(first) <= 0) return first;
    for (let i = 1; i <= looks; i++) {
      let under = first + ((last - first) * i) / looks;
      if (overAt(under) > 0) continue;
      let over = first + ((last - first) * (i - 1)) / looks;
      for (let half = 0; half < HALVES; half++) {
        const middle = (over + under) / 2;
        if (overAt(middle) > 0) over = middle;
        else under = middle;
      }
      return over;
    }
    return -1;
  }
}

// ---- drawing ----

const inGlsl = value => (Number.isInteger(value) ? value.toFixed(1) : String(+value.toPrecision(9)));

// Text for the shaders of a battle with these waves, whose lengths and ways are numbers in it. `high` and `phase` are how
// high each wave is now and where it has run to, `rise` how far the level is over that of the corners.
//   wavesAt(place, deep)       how far over the level the water stands there
//   wavesSeen(place, deep, away)   the slope of the water there (xy) and how near its crest it is (z), 0 to 1; away: from the eye
export function wavesCode({ waves, row, edgeX, edgeY }, isWgsl) {
  const { calm, full } = row;
  const axis = ['x', 'y', 'z', 'w'],
    [v2, v3, value] = isWgsl ? ['vec2f', 'vec3f', 'let'] : ['vec2', 'vec3', 'float'],
    [high, phase] = isWgsl ? ['D.waveHigh', 'D.wavePhase'] : ['waveHigh', 'wavePhase'],
    turn = ({ x, y }, i) => `dot(place, ${v2}(${inGlsl(x)}, ${inGlsl(y)})) + ${phase}.${axis[i]}`,
    deepShare = `smoothstep(${inGlsl(calm)}, ${inGlsl(full)}, deep)`,
    edge = `(1.0 - smoothstep(0.0, ${inGlsl(SETTLES)}, max(abs(place.x) - ${inGlsl(edgeX)}, abs(place.y) - ${inGlsl(edgeY)})))`,
    starts = (name, args, out) =>
      isWgsl
        ? `fn ${name}(${args.map(([arg, kind]) => `${arg}: ${kind === 2 ? 'vec2f' : 'f32'}`).join(', ')}) -> ${out === 3 ? 'vec3f' : 'f32'} {`
        : `${out === 3 ? 'vec3' : 'float'} ${name}(${args.map(([arg, kind]) => `${kind === 2 ? 'vec2' : 'float'} ${arg}`).join(', ')}) {`,
    heights = waves.map(
      (wave, i) => `${high}.${axis[i]} * (pow(0.5 + 0.5 * sin(${turn(wave, i)}), ${inGlsl(wave.power)}) - ${inGlsl(wave.middle)})`
    ),
    slopes = waves.map((wave, i) => {
      const { x, y, power, long } = wave;
      return `  { ${value} at = ${turn(wave, i)}; ${value} up = 0.5 + 0.5 * sin(at); ${value} far = away / ${inGlsl(long * SEEN_LENGTHS)}; ${value} seen = ${high}.${axis[i]} / (1.0 + far * far);
    all += ${v3}(${v2}(${inGlsl(x)}, ${inGlsl(y)}) * (${inGlsl(power / 2)} * pow(max(up, 0.0001), ${inGlsl(power - 1)}) * cos(at) * seen), seen * pow(up, ${inGlsl(power)})); most += ${high}.${axis[i]}; }`;
    });
  return `
${starts(
  'wavesAt',
  [
    ['place', 2],
    ['deep', 1]
  ],
  1
)} return ${heights.length ? `(${heights.join(' + ')}) * ${deepShare} * ${edge}` : '0.0'}; }
${starts(
  'wavesSeen',
  [
    ['place', 2],
    ['deep', 1],
    ['away', 1]
  ],
  3
)}
  ${isWgsl ? 'var all = vec3f(0.0); var most = 0.001;' : 'vec3 all = vec3(0.0); float most = 0.001;'}
${slopes.join('\n')}
  return ${v3}(all.xy, all.z / most) * ${deepShare} * ${edge};
}`;
}
