// What a craft low over water throws up and leaves behind it: sheets of water off both sides that are flung up, out and back,
// curve over and come down as drops, denser behind the engines; a low, thin mist that hangs a while; and on the water itself
// a pale line on each side and a churned patch between them. Each is one strip along the way it flew, so there are no gaps in
// it. One batch for all craft; enginewash.js follows them. Its WebGPU twin is engineWake.
import * as THREE from 'three';

const MOST = { craft: 10, pieces: 7000 };
const LIFE = { spray: 1.8, mist: 2.8, foam: 3.4 }; // seconds
const EVERY = { own: 4, other: 8, foam: 3 }; // units of its way between two points of a strip; the foam and the mist take one in three of them
const BREAK = 90; // a jump of so many units begins a new strip
const AGAIN = 16384; // units of the way after which the pattern begins again, which cuts across the strip
const COMES = 30; // units of the way in which a strip grows to its full thickness
const ENDS = 12; // units before its newest end in which it thins to nothing, or that end is a straight cut
const PAUSE = 0.1; // seconds without a word of the craft in which its strip still goes on
const DRAG = 1.9; // how soon the wind of the craft lets go of the spray, a second
// The sheets on each side: how far beside the middle they begin (`of` the way to the outermost engine, and `past` that in
// units, more for strong engines), how far behind the first of them, how fast they go aside and up, how thick they are,
// and how far from the view they are drawn (`until`: far off one tells as much as four).
const SHEETS = [
  { of: 1, past: 3.9, back: 0, out: 42, up: 52, thick: 0.9, until: 450 },
  { of: 0.6, past: 2.5, back: 2.2, out: 22, up: 62, thick: 1, until: Infinity },
  { of: 0.2, past: 1, back: 4.4, out: 8, up: 55, thick: 1.1, until: 450 },
  { of: 0.8, past: 2.8, back: 0, out: 52, up: 27, thick: 0.7, until: 900 }
];
const LEAN = { own: -0.35, other: 0.35 }; // how far behind it that begins, for the height: the pilot sees their own from close behind, so it begins ahead
const BEHIND = { share: 0.42, most: 90 }; // how fast the spray falls behind the craft: a share of its speed, and units a second at most
const FOAM = { of: 1, past: 2.8, out: 9, wide: 2.3, more: 2.6, thick: 0.52 }; // the pale lines: they spread aside, slower and slower
const PATCH = { past: 3.3, wide: 1, more: 3.5, thick: 0.34, until: 900 };
// How much more strong engines do than an X-wing's, and weak ones less: `power` (washBy) to these. What is
// flung goes as high as the square of its speed.
const BY = { up: 0.4, out: 0.5, thick: 0.25, high: 0.5 };
const ASTERN = 9; // it begins so far ahead of the engines, or under the craft's middle
const SPARSE = 450; // farther off than this a strip takes every other point
const GOES = 100; // units in which what is not drawn far off fades
// The mist: low walls that lean outward and drift, how high they are, and never so thick as to hide what is behind them.
const MIST = [
  { of: 1, past: 5.5, out: 13, high: 16, thick: 0.3, until: 900 },
  { of: 0.5, past: 0.3, out: 7, high: 13, thick: 0.26, until: 450 }
];

const _view = new THREE.Matrix4(),
  _frustum = new THREE.Frustum(),
  _box = new THREE.Box3(),
  _ball = new THREE.Sphere();

const clamp = value => Math.max(0, Math.min(1, value));
const chance = at => {
  const value = Math.sin(at * 127.1) * 43758.5453;
  return value - Math.floor(value);
};
// (rises and falls slowly along the way, 0 to 1)
const swell = at => {
  const first = Math.floor(at),
    share = at - first;
  return chance(first) + (chance(first + 1) - chance(first)) * share * share * (3 - 2 * share);
};

const FIELDS = ['from', 'to', 'fromThrow', 'toThrow', 'look', 'fromTurn', 'toTurn'];
// from and to: where a piece begins and ends on the water, and how long ago that was thrown up. fromThrow and toThrow: for a
// sheet how fast it goes aside (x and y) and up, for mist aside and its height, for foam the way across it and half its width;
// and how thick it is there. look: how far along the way the ends are, 1 for foam and 2 for mist, and a number of its own. fromTurn and toTurn: how much the place
// on the water (x and y), its age and the speed upwards change there with each unit of the way.
const VERTEX = `attribute vec4 from; attribute vec4 to; attribute vec4 fromThrow; attribute vec4 toThrow; attribute vec4 look; attribute vec4 fromTurn; attribute vec4 toTurn;
  uniform vec4 own; uniform vec4 sun; varying vec4 vPlace; varying vec4 vLook; varying vec3 vFace; varying vec4 vAway;
  float aside(float t) { return (1.0 - exp(-1.5 * t)) / 1.5; }
  void main() {
    float x = position.x, y = position.y;
    vec4 at = mix(from, to, x), thrown = mix(fromThrow, toThrow, x);
    float t = at.w, z = 0.45, c = y * 2.0 - 1.0, wet = 1.0, above = 0.0;
    // (how the sheet runs on along the way, taken from its neighbours too, or each piece would shine as a pane of its own)
    vec4 turn = mix(fromTurn, toTurn, x);
    vec2 ahead = turn.xy / max(length(turn.xy), 1e-3), back = vec2(0.0);
    vec2 off = thrown.xy * thrown.z * c;
    above = thrown.z * c;
    if (look.z > 1.5) {
      z = thrown.z * y * (0.35 + 0.65 * (1.0 - exp(-1.6 * t)));
      above = z;
      off = thrown.xy * (0.4 + y) * aside(t);
    } else if (look.z < 0.5) {
      z = thrown.z * y * t - 31.0 * t * t;
      above = z;
      wet = smoothstep(0.0, 0.3, t);
      z = max(z, 0.2);
      // (the higher it is flung, the more the wind of the craft leaves it behind)
      back = -ahead * 34.0 * y * y;
      off = thrown.xy * (pow(y, 1.6) + 0.1) * aside(t) + back * aside(t);
    }
    vec3 p = vec3(at.xy + off, at.z + z), away = p - cameraPosition;
    float far = length(away);
    wet *= smoothstep(3.0, 18.0, far);
    // (which way the sheet faces here: it curves over, so each height has its own)
    vec3 rises = vec3((thrown.xy * 1.6 * pow(max(y, 0.02), 0.6) + back * 2.0 / max(y, 0.02)) * aside(t), thrown.z * t) + vec3(0.0, 0.0, 1e-3);
    vec3 along = vec3(turn.xy + thrown.xy * (pow(y, 1.6) + 0.1) * exp(-1.5 * t) * turn.z, turn.w * y * t + (thrown.z * y - 62.0 * t) * turn.z);
    vec3 face = cross(along, rises);
    vFace = face / max(length(face), 1e-6);
    vAway = vec4(away, above);
    if (own.w > 0.0) {
      vec3 line = own.xyz - cameraPosition;
      float k = dot(away, line) / max(dot(line, line), 1e-3);
      wet *= 1.0 - 0.88 * smoothstep(0.0, 0.25, k) * (1.0 - smoothstep(0.85, 1.3, k)) * (1.0 - smoothstep(0.0, 9.0, length(away - line * k) - own.w * k * 0.5));
    }
    vPlace = vec4(mix(look.x, look.y, x), y, t, thrown.w * wet);
    vLook = vec4(look.z, look.w, sun.w * pow(max(dot(away / max(far, 1e-3), sun.xyz), 0.0), 5.0), 1.0 - smoothstep(120.0, 700.0, far));
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`;
const FRAGMENT = `uniform vec3 tint; varying vec4 vPlace; varying vec4 vLook; varying vec3 vFace; varying vec4 vAway;
  float hash(vec2 p) { vec2 q = fract(p * vec2(0.1031, 0.1137)); q += dot(q, q.yx + 33.33); return fract((q.x + q.y) * q.x); }
  float wisp(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
  // (across the way of the spray, or the squares of the pattern stand upright in it)
  float turned(vec2 p) { return wisp(vec2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8)); }
  // round drops, each of its own size and in its own place, without an edge: right by the view one would show as a square
  float drop(vec2 p) {
    vec2 i = floor(p); float k = hash(i + vec2(31.0, 7.0)), l = hash(i + vec2(5.0, 53.0)), size = 0.1 + 0.14 * k;
    return (1.0 - smoothstep(0.0, size, length(p - i - 0.5 - (vec2(k, l * 1.8 - 0.8) - 0.5) * 0.56))) * smoothstep(0.45, 0.6, l); }
  void main() {
    float a = vPlace.x, y = vPlace.y, t = vPlace.z, seed = vLook.y, thick, light = 1.0;
    if (vLook.x > 1.5) {
      // mist: soft and even, gone before anything could hide in it
      float old = t / 2.8, soft = turned(vec2(a * 0.05 + seed, y * 1.3 - t * 0.15)) * 0.6 + turned(vec2(a * 0.13 + t * 0.2, y * 2.6 + seed)) * 0.4;
      thick = smoothstep(0.22, 0.75, soft) * smoothstep(0.0, 0.25, y) * (1.0 - y) * (1.0 - y * y) * 1.6 * smoothstep(0.1, 0.7, t) * (1.0 - old) * smoothstep(10.0, 50.0, length(vAway.xyz));
      // (in tufts, and hardly there from above: along its walls the view saw smooth bands like pipes)
      thick *= (1.0 - 0.94 * smoothstep(0.06, 0.34, -vAway.z / max(length(vAway.xyz), 1e-3))) * smoothstep(0.3, 0.62, turned(vec2(a * 0.035 - seed, y * 0.7 + seed * 1.3)));
      thick *= smoothstep(0.03, 0.3, abs(dot(vFace, vAway.xyz)) / max(length(vFace) * length(vAway.xyz), 1e-4));
      light = 0.96 + vLook.z;
    } else if (vLook.x < 0.5) {
      // (its lumps are as long as they are high, and each is drawn out along the way it flies)
      float old = t / 1.8, s = a + (turned(vec2(a * 0.09, y * 2.0 + seed)) - 0.5) * 12.0 * y, high = y * 26.0;
      float top = wisp(vec2(s * 0.13, seed + 7.0)) * 0.42 + 0.56, h = y / top;
      float torn = turned(vec2(s * 0.16 + seed, high * 0.15)) * 0.5 + turned(vec2(s * 0.41, high * 0.36 + seed)) * 0.3 + turned(vec2(s * 1.05 + seed, high * 0.8)) * 0.2;
      // (a sheet at first; it tears as it goes, and comes down as drops)
      float need = 0.16 + 0.3 * h + 0.34 * old;
      // (streaks all through it, or several of them over one another are one flat white block)
      float sheet = smoothstep(need, need + 0.34, torn) * (1.0 - 0.4 * h) * (0.32 + 0.68 * smoothstep(0.32, 0.74, turned(vec2(s * 0.62 + torn * 5.0, high * 0.17 - seed)) * 0.55 + turned(vec2(s * 1.7 - seed, high * 0.5 + torn * 4.0)) * 0.45));
      float drops = (drop(vec2(s * 0.95 + seed, high * 0.8)) + 0.7 * drop(vec2(s * 1.9, high * 1.55 + seed))) * smoothstep(need - 0.26, need + 0.06, torn) * vLook.w * (0.3 + 0.7 * smoothstep(12.0, 60.0, length(vAway.xyz)));
      float mist = (0.16 + 0.2 * turned(vec2(s * 0.12, h * 1.4 + t))) * (1.0 - h) * (1.0 - 0.5 * old);
      thick = (0.72 * sheet + 0.75 * drops + max(mist, 0.0)) * (1.0 - smoothstep(0.8, 1.0, h)) * (1.0 - old * old * old) * smoothstep(0.0, 0.16, y);
      // (seen from its edge all of a sheet would lie in one bright line)
      thick *= smoothstep(0.06, 0.5, abs(dot(vFace, vAway.xyz)) / max(length(vFace) * length(vAway.xyz), 1e-4));
      // (no line where it goes into the water, and none where it passes through the view)
      thick *= smoothstep(0.0, 2.5, vAway.w) * smoothstep(4.0, 22.0, length(vAway.xyz));
      light = 0.92 + 0.12 * torn + 0.1 * drops + vLook.z * (1.0 - 0.6 * sheet);
    } else {
      // (units across it are used, so that its lumps are as wide as they are long; stretched, they lay across it as bars)
      // (the patch in the middle is thin and drawn out along the way, or it lay between two trails as round puffs)
      float drawn = vLook.x > 1.1 ? 0.3 : 1.0;
      float old = t / 3.4, over = vAway.w, c = min(1.0, abs(y * 2.0 - 1.0) * (0.6 + 1.1 * turned(vec2(a * 0.08 - seed, y * 1.5 + seed))));
      float torn = turned(vec2(a * 0.11 * drawn + seed, over * 0.13)) * 0.45 + turned(vec2(a * 0.29 * drawn, over * 0.33 - seed)) * 0.33 + turned(vec2(a * 0.7 + seed, over * 0.95)) * 0.22;
      float broken = smoothstep(0.36, 0.7, turned(vec2(a * 0.05 * drawn + seed, seed * 1.7 + over * 0.05))), need = 0.12 + 0.4 * old + 0.5 * c + 0.4 * broken + 0.2 * (1.0 - drawn);
      // (it lies in patches of unequal length, or a pale line runs on like one painted on the water;
      // white and closed where it was just churned, which leaves nothing there to mirror the craft)
      // (open like lace, or a patch would be one smooth white shape)
      float lace = 1.0 - abs(2.0 * turned(vec2(a * 0.8 * drawn + seed + torn * 3.0, over * 1.0)) - 1.0) * 0.6 - abs(2.0 * turned(vec2(a * 2.3 * drawn, over * 2.6 + seed + torn * 4.0)) - 1.0) * 0.4;
      thick = smoothstep(need, need + 0.36, torn) * (1.0 - c * c) * (1.0 - old) * smoothstep(0.0, 0.1, t) * (1.0 - 0.45 * broken) * (1.0 + 0.9 * exp(-2.2 * t)) * (0.42 + 0.58 * smoothstep(0.36, 0.86, lace)) * (0.55 + 0.45 * drawn);
    }
    gl_FragColor = vec4(tint * light, clamp(thick * vPlace.w, 0.0, 0.78)); }`;

// What engines `mouths` times as large as an X-wing's do, for each of BY; within limits, or the smallest craft would show
// nothing and the largest hide what it flies past.
export function washBy(mouths) {
  const power = Math.max(0.72, Math.min(1.9, Math.sqrt(mouths)));
  return { power, ahead: ASTERN, ...Object.fromEntries(Object.entries(BY).map(([name, by]) => [name, power ** by])) };
}

export class EngineWake {
  constructor(scene) {
    this.scene = scene;
    this.camera = null; // what is out of its view is left out
    this.heightAt = null; // how high the water stands at (x, y), where waves go over it: a wake goes up and down with them
    this.now = 0;
    this.count = 0;
    this.strips = new Map(); // by craft
    this.close = []; // the points in hand, and where they are (step, place)
    this.fewer = [];
    this.placed = new Float64Array(2048);
    const geometry = (this.geometry = new THREE.InstancedBufferGeometry()),
      rows = 8,
      corners = [],
      index = [];
    for (let row = 0; row < rows; row++) {
      corners.push(0, row / (rows - 1), 0, 1, row / (rows - 1), 0);
      const first = row * 2;
      if (row < rows - 1) index.push(first, first + 1, first + 3, first, first + 3, first + 2);
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(corners), 3));
    geometry.setIndex(index);
    this.fields = FIELDS.map(name => {
      const field = new THREE.InstancedBufferAttribute(new Float32Array(MOST.pieces * 4), 4).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, field);
      return field;
    });
    this.arrays = this.fields.map(field => field.array);
    geometry.instanceCount = 0;
    this.tint = new THREE.Color(1, 1, 1);
    this.own = new THREE.Vector4(0, 0, 0, 0);
    this.sun = new THREE.Vector4(0, 0, 1, 0);
    const uniforms = { tint: { value: this.tint }, own: { value: this.own }, sun: { value: this.sun } };
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        name: 'engineWake',
        uniforms,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }

  // How far each sheet and foam line of a point sways from its straight way, which stays as it is: -0.5 to 0.5.
  swaysOf(way) {
    const sways = [];
    for (const { up } of SHEETS) for (const side of [-1, 1]) sways.push(swell(way * 0.08 + up + side * 7) - 0.5);
    for (const side of [-1, 1]) sways.push(swell(way * 0.11 + side * 9) - 0.5, swell(way * 0.031 + side * 4) - 0.5);
    return sways;
  }

  // A craft low over water now. at: { x, y, z } with the water's height as z; high: how far above it the craft is; lean: how
  // far its left wing is up, -1 to 1; share: how much it throws up; wash: what its
  // engines are (enginewash.js washOf).
  follow(unit, at, { heading, speed, high, lean, share, wash, isOwn }) {
    let strip = this.strips.get(unit);
    if (!strip) {
      if (this.strips.size >= MOST.craft) return;
      this.strips.set(unit, (strip = { points: [], number: 0, way: 0, begins: 0, seed: (unit.id || 0) % 97 }));
    }
    const last = strip.last;
    if (last) {
      const moved = Math.hypot(at.x - last.x, at.y - last.y);
      if (moved > BREAK) {
        strip.points.push({ ...last, isEnd: true });
        strip.begins = strip.way + moved;
      }
      strip.way += moved;
    }
    const { way, begins, seed } = strip,
      point = {
        ...at,
        cos: Math.cos(heading),
        sin: Math.sin(heading),
        speed,
        high,
        lead: isOwn ? LEAN.own : LEAN.other,
        lean,
        share,
        full: clamp((way - begins) / COMES),
        wash,
        way,
        time: this.now,
        isEnd: false,
        tall: 0.72 + 0.5 * swell(way * 0.045 + seed),
        sways: this.swaysOf(way)
      };
    strip.last = point;
    strip.seen = this.now;
    const before = strip.points.at(-1);
    if (!before || before.isEnd || way - before.way >= (isOwn ? EVERY.own : EVERY.other))
      strip.points.push({ ...point, number: strip.number++ });
  }

  // Whether `unit` is seen from behind over water it has just churned white: that mirrors nothing, where its broken image
  // showed as a brown smudge in its wake. (Once so, until it is well clear of that, or the image would come and go.)
  hides(unit, eye) {
    const strip = this.strips.get(unit),
      last = strip?.last;
    if (!last || this.now - strip.seen > PAUSE) return false;
    const x = last.x - eye.x,
      y = last.y - eye.y,
      straight = (x * last.cos + y * last.sin) / (Math.hypot(x, y) || 1);
    return (strip.isHidden = last.share > (strip.isHidden ? 0.25 : 0.4) && straight > (strip.isHidden ? 0.8 : 0.88));
  }

  // Whether any of a craft's wake can be in the view, by a ball round all of it.
  isInView(points) {
    _box.makeEmpty();
    for (const point of points) _box.expandByPoint(point);
    _box.getBoundingSphere(_ball).radius += 110;
    return _frustum.intersectsSphere(_ball);
  }

  // `eye`: where the view is.
  step(seconds, eye = null) {
    this.count = 0;
    this.now += seconds;
    if (this.camera)
      _frustum.setFromProjectionMatrix(_view.copy(this.camera.matrixWorld).invert().premultiply(this.camera.projectionMatrix));
    for (const [unit, strip] of this.strips) {
      const { points, last, seed } = strip;
      let gone = 0;
      while (gone < points.length && this.now - points[gone].time > LIFE.foam) gone++;
      if (gone) points.splice(0, gone);
      if (!points.length) {
        this.strips.delete(unit);
        continue;
      }
      if (this.camera && !this.isInView(points)) continue;
      // (up to where the craft is now, while it is low)
      const isGoing = this.now - strip.seen < Math.max(seconds * 1.5, PAUSE) && !points.at(-1).isEnd,
        far = eye && last ? Math.hypot(last.x - eye.x, last.y - eye.y) : 0,
        near = until => clamp((until - far) / GOES),
        end = isGoing ? last.way : points.at(-1).way,
        // (the points a sheet takes, and those of the foam and the mist)
        close = this.close,
        fewer = this.fewer,
        every = far > SPARSE ? 2 : 1;
      let many = 0,
        few = 0,
        misty = -1;
      for (let i = 0; i < points.length + isGoing; i++) {
        const point = points[i] || last,
          age = this.now - point.time,
          isKept = !points[i] || point.isEnd || point.way === end,
          onward = (1 - Math.exp(-DRAG * age)) / DRAG;
        point.age = age;
        point.shown = point.share * point.full * clamp((end - point.way) / ENDS);
        point.flung = (point.speed - Math.min(point.speed * BEHIND.share, BEHIND.most)) * onward - point.high * point.lead;
        point.drifts = Math.min(point.speed * 0.3, 60) * onward - 8 - point.high * point.lead;
        if (age < LIFE.spray && (isKept || point.number % every === 0)) close[many++] = point;
        if (isKept || point.number % EVERY.foam === 0) {
          if (misty < 0 && age < LIFE.mist) misty = few;
          fewer[few++] = point;
        }
      }
      for (let side = -1; side < 2; side += 2) {
        for (const sheet of SHEETS)
          if (near(sheet.until)) this.strip(close, 0, many, 0, sheet, side, near(sheet.until), seed + side * 3 + sheet.out);
        if (misty >= 0)
          for (const mist of MIST)
            if (near(mist.until)) this.strip(fewer, misty, few, 2, mist, side, near(mist.until), seed + side * 7 + mist.out);
        this.strip(fewer, 0, few, 1, FOAM, side, 1, seed + side * 5);
      }
      if (near(PATCH.until)) this.strip(fewer, 0, few, 1, PATCH, 0, near(PATCH.until), seed);
    }
    this.close.length = this.fewer.length = 0;
    this.finish();
  }

  // Where the foot of each of `points` is now, and how it was thrown, into this.placed: x, y, its age, aside (x and y), up, how thick, its height.
  place(points, from, to, kind, sheet, side, near) {
    const { of, past, out, up, high: rises, back, wide, more, thick } = sheet,
      P = this.placed,
      sway = kind === 0 ? SHEETS.indexOf(sheet) * 2 + (side > 0) : SHEETS.length * 2 + (side > 0) * 2;
    for (let i = from, k = 0; i < to; i++, k += 8) {
      const { x, y, z, cos, sin, high, lead, lean, share, wash, tall, sways, age, shown, flung, drifts } = points[i];
      const { half, mid, back: astern, power, up: higher, out: farther, thick: thicker, high: taller } = wash,
        beside = side * (half * of + past * power);
      let onward, aside, across, along, rise;
      if (kind === 0) {
        const strong = 0.55 + 0.45 * share,
          aways = side * out * strong * farther;
        onward = flung - back;
        aside = beside + side * 3.3 * power * sways[sway];
        across = -sin * aways;
        along = cos * aways;
        rise = up * tall * strong * higher;
        // (more off the wing that is down)
        P[k + 6] = thick * near * shown * thicker * clamp(1 - 0.8 * lean * side);
      } else if (kind === 2) {
        onward = drifts;
        aside = beside;
        across = -sin * side * out * farther;
        along = cos * side * out * farther;
        rise = rises * tall * taller;
        P[k + 6] = thick * near * shown;
      } else {
        // (side 0: the patch in the middle)
        onward = -3.3 - high * lead;
        aside = side && beside + side * ((out * (1 - Math.exp(-0.7 * age))) / 0.7 + sways[sway] * 3 + sways[sway + 1] * 5 * clamp(age));
        across = -sin;
        along = cos;
        rise = ((side ? wide * power : half + past * power) + more * age) * (1.6 * tall - 0.5);
        P[k + 6] = thick * near * shown;
      }
      onward += astern;
      aside += mid;
      P[k] = x + cos * onward - sin * aside;
      P[k + 1] = y + sin * onward + cos * aside;
      P[k + 2] = age;
      P[k + 3] = across;
      P[k + 4] = along;
      P[k + 5] = rise;
      P[k + 7] = this.heightAt ? this.heightAt(P[k], P[k + 1]) : z;
    }
  }

  strip(points, from, to, kind, sheet, side, near, seed) {
    if (this.placed.length < (to - from) * 8) this.placed = new Float64Array((to - from) * 16);
    this.place(points, from, to, kind, sheet, side, near);
    const P = this.placed,
      [froms, tos, fromThrows, toThrows, looks, fromTurns, toTurns] = this.arrays;
    for (let next = from + 1; next < to; next++) {
      const before = points[next - 1],
        now = points[next],
        b = (next - 1 - from) * 8,
        n = b + 8;
      if (before.isEnd || this.count >= MOST.pieces || (P[b + 6] <= 0.01 && P[n + 6] <= 0.01)) continue;
      const i = this.count++ * 4,
        start = before.way % AGAIN;
      this.end(froms, fromThrows, fromTurns, i, points, next - 1, from, to);
      this.end(tos, toThrows, toTurns, i, points, next, from, to);
      looks[i] = start;
      looks[i + 1] = start + now.way - before.way;
      looks[i + 2] = sheet === PATCH ? 1.2 : kind; // (a foam of its own)
      looks[i + 3] = seed;
    }
  }

  // One end of a piece: where it is, how it was thrown, and how both change along the way there.
  end(places, throws, turns, i, points, at, from, to) {
    const P = this.placed,
      k = (at - from) * 8,
      before = at > from && !points[at - 1].isEnd ? at - 1 : at,
      after = at + 1 < to && !points[at].isEnd ? at + 1 : at,
      b = (before - from) * 8,
      a = (after - from) * 8,
      long = 1 / Math.max(points[after].way - points[before].way, 0.01);
    places[i] = P[k];
    places[i + 1] = P[k + 1];
    places[i + 2] = P[k + 7];
    places[i + 3] = P[k + 2];
    throws[i] = P[k + 3];
    throws[i + 1] = P[k + 4];
    throws[i + 2] = P[k + 5];
    throws[i + 3] = P[k + 6];
    turns[i] = (P[a] - P[b]) * long;
    turns[i + 1] = (P[a + 1] - P[b + 1]) * long;
    turns[i + 2] = (P[a + 2] - P[b + 2]) * long;
    turns[i + 3] = (P[a + 5] - P[b + 5]) * long;
  }

  finish() {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const field of this.count ? this.fields : []) {
      field.clearUpdateRanges();
      field.addUpdateRange(0, this.count * 4);
      field.needsUpdate = true;
    }
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.geometry.dispose();
    this.mesh.material.dispose();
  }
}
