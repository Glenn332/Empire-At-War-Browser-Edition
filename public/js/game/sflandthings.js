// What stands on the ground of a Starfighter battle over a land map (sfland.js): the map's trees, rocks, spires and
// buildings, spread out with the ground, more of its plants and small rocks filled in between, and the raid's base. The
// battle and the view (sflandview.js) use this one list, so what is drawn is what is solid, by its own model. Nothing of
// three.js here.
import { meshHitNormal, landSolidOf } from './collmesh.js';
import { SRC_CELL, landModelOf, noise } from './sfland.js';
import { sowBeyond } from './sflandbeyond.js';
import { fitOf, footOf, lean, lieOf } from './sflandseat.js';
import { isLine, isTower, isWild, onWalls, towersOf } from './sflandcity.js';

const DEG = Math.PI / 180;
// (a street light is no tree, nor a spine a pine)
const PLANT = /(?<!s)tree|bush|fern|palm|maple|(?<!s)pine|cattail|weed|grass|grnd|groundcover|bamboo|canopy|shroom|tulip|plant|vine/i,
  ROCK = /rock|crystal|boulder/i,
  SOFT = /grass|grnd|groundcover|weed|fern|cattail|tulip|bush|vine/i;
// How far past the battle's edge there are any.
const PAST = 3200,
  TREES = 8000;
const HOUSE = /ruin|tower|building|hut|house|dome|farm|vaporator|statue|obelisk/i;
const TREE = /(?<!s)tree|palm|maple|(?<!s)pine|canopy/i;
// More of the plants and small rocks, as the ground is spread out: how many more of each, and how far round it.
const MORE = 3,
  MORE_AT = [90, 330];
// The most things there are within reach of a battle, but for the map's own.
const MOST = 13000;
// A thing is solid unless it is a soft plant or reaches no higher than this over the ground (units).
const LEAST = 9;
// Those no taller than this AI craft fly over (walls and city blocks, too long to go round, are), the others round.
const LOW = 240,
  LOW_CITY = 320;
const CELL = 240;

// How steep the ground is at (x, y): how much it rises over as far.
function steep(land, x, y) {
  return Math.hypot(land.heightAt(x + 24, y) - land.heightAt(x - 24, y), land.heightAt(x, y + 24) - land.heightAt(x, y - 24)) / 48;
}
const cleared = (land, x, y) => land.pads.some(p => (x - p.x) ** 2 + (y - p.y) ** 2 < (p.r + 30) ** 2);

// Which of the map's objects stand about as scenery (Thrawn's Revenge has half of its own as W_Props_Defunct).
export function isThing(T) {
  if (!/^(W_)?Prop/i.test(T.tag) || /Story/i.test(T.tag) || !T.has('Land_Model_Name') || T.behaviors().has('MARKER') || T.bool('Is_Marker')) return false;
  // (a slide of rocks is made aslant, for the face of the one cliff it lay on; the falls are left out: isSheet)
  return !/spawn|reflection|lightbeam|sound|skydome|cin_|slide|waterfall/i.test(T.name);
}

// A piece of a brook or a small fall, nothing but a sheet of moving water: the ground is spread out under them and leaves
// them lying about apart.
const isSheet = data => !!data?.meshes?.length && data.meshes.every(m => m.subs?.length && m.subs.every(s => /scroll/i.test(s.material?.shader || '')));

// Those of the map's things that are pieces of something longer, end to end with others of their kind (tubes, pipes, walls):
// drawn out with the ground, or there would be gaps between them.
function jointed(land, modelOf) {
  const kinds = new Map(),
    out = new Set();
  for (const o of land.objects) if (isThing(o.type) && !PLANT.test(o.type.name) && !ROCK.test(o.type.name) && !/water/i.test(o.type.name)) kinds.set(o.type, [...(kinds.get(o.type) || []), o]);
  for (const [T, all] of kinds) {
    const b = all.length > 1 && landSolidOf(modelOf(landModelOf(T, land.source)))?.box;
    if (!b) continue;
    const s = [0, 1].map(k => (b[k + 3] - b[k]) * T.num('Scale_Factor', 1)),
      long = Math.max(...s);
    if (long < 24 || long < 2.2 * Math.min(...s)) continue;
    for (const o of all) if (all.some(q => Math.abs(Math.hypot(q.pos[0] - o.pos[0], q.pos[1] - o.pos[1], q.pos[2] - o.pos[2]) - long) < long * 0.25)) out.add(o);
  }
  return out;
}

// Where they stand once the ground is spread out: { type, x, y, z, rot, scale }.
function placesOf(land, modelOf) {
  const out = [],
    city = land.opts.city,
    t = land.source.terrain,
    n = t.size,
    joined = city ? new Set() : jointed(land, modelOf);
  const sheets = new Set(land.objects.map(o => o.type).filter(T => T && isThing(T) && isSheet(modelOf(landModelOf(T, land.source)))));
  for (const o of land.objects) {
    const T = o.type;
    // (and their spray with them)
    if (!isThing(T) || (city && (isTower(T) || isWild(T))) || sheets.has(T) || (sheets.size && /waterfall/i.test(T.name))) continue;
    const ix = Math.max(0, Math.min(n - 1, Math.round(o.pos[0] / SRC_CELL))),
      iy = Math.max(0, Math.min(n - 1, Math.round(o.pos[1] / SRC_CELL))),
      // (as deep in or as high over the ground as the map has it)
      up = o.pos[2] - t.heights[iy * n + ix],
      piece = joined.has(o),
      lift = Math.max(-40, Math.min(40, up)),
      name = T.name + ' ' + landModelOf(T, land.source),
      grows = PLANT.test(name) || ROCK.test(name),
      fill = PLANT.test(name) || (ROCK.test(name) && !/big|huge|arch|spire/i.test(name)),
      scale = T.num('Scale_Factor', 1) * (o.scale || 1);
    // (what the map has on top of other things, or strung between cliffs, would hang in the air, now they stand apart)
    if (!city && !grows && up > 45) continue;
    // the map's own, and past its edges wherever the ground there is this part of it again (tall trees as far as they show)
    const at = [land.place(o.pos[0], o.pos[1])];
    if (grows && !city) land.again(o.pos[0], o.pos[1], TREE.test(name) ? TREES : PAST, (x, y) => at.push({ x, y }));
    const most = TREE.test(name) ? 0.8 : 0.5;
    for (const p of at) {
      const own = p === at[0],
        far = Math.max(Math.abs(p.x) - land.halfX, Math.abs(p.y) - land.halfY) > PAST;
      if (own && far) continue;
      if (cleared(land, p.x, p.y)) continue;
      let z = land.heightAt(p.x, p.y);
      // (the shores are cut back: what the map has growing at the water's edge grows at the new one)
      if (own && !city && land.water !== null && z < land.water - 3 && PLANT.test(name) && !TREE.test(name))
        for (let r = 30; r <= 210 && z < land.water - 3; r += 30)
          for (let a = 0; a < 8 && z < land.water - 3; a++) {
            const x = p.x + Math.cos((a * Math.PI) / 4) * r,
              y = p.y + Math.sin((a * Math.PI) / 4) * r,
              g = land.heightAt(x, y);
            if (g > land.water - 3 && !cleared(land, x, y)) [p.x, p.y, z] = [x, y, g];
          }
      if (city) {
        // (only what stands in the map's own streets, clear of the grid's)
        const r = isLine(T) ? 34 : 0;
        let gone = land.city.taken(p.x, p.y) && !/wall/i.test(T.name),
          beside = !r;
        // (a wall along a canal stands a little way from it)
        for (let a = 0; a < 8 && r && !beside; a++) beside = land.city.kindAt(p.x + Math.cos((a * Math.PI) / 4) * 95, p.y + Math.sin((a * Math.PI) / 4) * 95) === 'water';
        for (let a = 0; a < 8 && r && !gone; a++) {
          const x = p.x + Math.cos((a * Math.PI) / 4) * r,
            y = p.y + Math.sin((a * Math.PI) / 4) * r;
          const kind = land.city.kindAt(x, y);
          gone = land.city.taken(x, y) && (kind === 'street' || /facade/i.test(T.name));
          beside ||= kind !== 'street';
        }
        if (gone || !beside || (grows && Math.abs(land.heightAt(p.x + 30, p.y) - land.heightAt(p.x - 30, p.y)) + Math.abs(land.heightAt(p.x, p.y + 30) - land.heightAt(p.x, p.y - 30)) > 4)) continue;
      }
      // (nor in the water, but for what the map has growing at its edge)
      if (land.water !== null && z < land.water + (!own ? 4 : TREE.test(name) ? 1 : grows ? -4 : -Infinity)) continue;
      // (nothing lies on a cliff's face)
      if (fill && !city && steep(land, p.x, p.y) > most) continue;
      out.push({ type: T, name, x: p.x, y: p.y, z: z + lift, rot: o.rot, scale, long: piece || (city && isLine(T)) ? land.opts.ground : 1, grows, far, lift, own, loose: !city });
      if (!fill) continue;
      for (let k = 0; k < MORE; k++) {
        // (the same ones every time, by where the map has it)
        const a = Math.PI * noise(p.x * 0.37 + k * 7.7, p.y * 0.37) * 2 + k * 2.1,
          r = MORE_AT[0] + (MORE_AT[1] - MORE_AT[0]) * Math.abs(noise(p.y * 0.41, p.x * 0.41 + k * 5.3)),
          x = p.x + Math.cos(a) * r,
          y = p.y + Math.sin(a) * r,
          g = land.heightAt(x, y);
        if (cleared(land, x, y) || (land.water !== null && g < land.water + 4)) continue;
        if (Math.abs(g - z) > r * 0.8 || steep(land, x, y) > most) continue;
        out.push({ type: T, name, x, y, z: g + lift, rot: [o.rot[0], o.rot[1], o.rot[2] + a * 57], scale, far, lift, loose: true });
      }
    }
  }
  if (!city) {
    // the country past the edges, with the map's own kinds of trees, rocks and plants
    const classes = { tree: [], rock: [], soft: [], lots: [] },
      row = o => ({ o, T: o.type, name: o.type.name + ' ' + landModelOf(o.type, land.source) });
    for (const o of land.objects) {
      if (!isThing(o.type)) continue;
      const q = row(o);
      if (/reflection|obstacle/i.test(q.name)) continue;
      if (TREE.test(q.name)) classes.tree.push(q);
      else if (SOFT.test(q.name)) classes.soft.push(q);
      else if (ROCK.test(q.name) && !/big|huge|arch|spire/i.test(q.name)) classes.rock.push(q);
      else if (HOUSE.test(q.name) && !classes.lots.some(l => l.some(b => b.o === o))) {
        const lot = land.objects
          .filter(b => isThing(b.type) && Math.hypot(b.pos[0] - o.pos[0], b.pos[1] - o.pos[1]) < 260)
          .map(row)
          .filter(b => HOUSE.test(b.name))
          .slice(0, 12);
        for (const b of lot) Object.assign(b, { dx: (b.o.pos[0] - o.pos[0]) * land.opts.ground, dy: (b.o.pos[1] - o.pos[1]) * land.opts.ground, turn: b.o.rot[2] });
        if (classes.lots.length < 4) classes.lots.push(lot);
      }
    }
    sowBeyond(land, classes, PAST, TREES, ({ o, T, name }, x, y, turn, size, house = false) => {
      const z = land.heightAt(x, y);
      if ((land.water !== null && z < land.water + 4) || steep(land, x, y) > (house ? 0.4 : TREE.test(name) ? 0.8 : 0.5)) return;
      out.push({ type: T, name, x, y, z: z - (house ? 3 : 0), rot: [o.rot[0], o.rot[1], turn], scale: T.num('Scale_Factor', 1) * (o.scale || 1) * size, loose: true, far: Math.max(Math.abs(x) - land.halfX, Math.abs(y) - land.halfY) > PAST });
    });
  }
  if (city) {
    const near = new Map(),
      key = (x, y) => Math.floor(x / 100) * 65536 + Math.floor(y / 100);
    // (each with how much room it takes: lines of walls are kept clear of by the lie of the ground)
    const big = [];
    for (const o of out) {
      if (o.grows) continue;
      const b = landSolidOf(modelOf(landModelOf(o.type, land.source)))?.box;
      o.room = o.long > 1 || !b ? 10 : (Math.max(b[3] - b[0], b[4] - b[1]) / 2) * o.scale;
      if (o.room > 90) big.push(o);
      else near.set(key(o.x, o.y), [...(near.get(key(o.x, o.y)) || []), o]);
    }
    const free = (x, y, r) => {
      if (land.pads.some(p => Math.hypot(x - p.x, y - p.y) < p.r + r + 30)) return false;
      if (big.some(o => Math.hypot(o.x - x, o.y - y) < r + o.room + 60)) return false;
      for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) if ((near.get(key(x + i * 100, y + j * 100)) || []).some(o => Math.hypot(o.x - x, o.y - y) < r + o.room)) return false;
      return true;
    };
    const wideOf = T => {
      const b = landSolidOf(modelOf(landModelOf(T, land.source)))?.box;
      return b ? Math.max(b[3] - b[0], b[4] - b[1]) : 50;
    };
    for (const o of towersOf(land, free, wideOf)) out.push({ ...o, name: o.type.name });
    out.push(...onWalls(out));
  }
  // (the raid's base: sflandraid.js)
  for (const b of land.base || []) out.push({ type: b.type, name: b.type.name, x: b.x, y: b.y, z: b.z, rot: [0, 0, b.heading / DEG], scale: b.type.num('Scale_Factor', 1) });
  return out;
}

// A model's place as a matrix (column by column, as three.js has them) and its inverse: turned a quarter, rolled,
// pitched and headed as the map says, at its size.
function placed(o) {
  const [rx, ry, rz] = o.rot.map(a => a * DEG),
    a = Math.cos(rx),
    b = Math.sin(rx),
    c = Math.cos(ry),
    d = Math.sin(ry),
    e = Math.cos(rz),
    f = Math.sin(rz),
    // Rz Ry Rx, then the quarter turn, which makes its first column the second and its second the first turned about
    X = [c * e, c * f, -d],
    Y = [b * d * e - a * f, b * d * f + a * e, b * c],
    Z = [a * d * e + b * f, a * d * f - b * e, a * c],
    A = o.lean ? lean([Y, X.map(v => -v), Z], ...o.lean) : [Y, X.map(v => -v), Z],
    s = o.scale,
    // (`long`: a wall drawn out along itself)
    S = [s, s, s],
    p = [o.x, o.y, o.z],
    m = new Float64Array(16),
    inv = new Float64Array(16);
  if (o.long > 1 && o.axis >= 0) S[o.axis] *= o.long;
  for (let k = 0; k < 3; k++)
    for (let r = 0; r < 3; r++) {
      m[k * 4 + r] = A[k][r] * S[k];
      inv[r * 4 + k] = A[k][r] / S[k];
    }
  for (let r = 0; r < 3; r++) {
    m[12 + r] = p[r];
    inv[12 + r] = -(A[r][0] * p[0] + A[r][1] * p[1] + A[r][2] * p[2]) / S[r];
  }
  m[15] = inv[15] = 1;
  return { m, inv };
}

// How far a thing of height `tall` may be let into the ground to have all its foot on it (units).
const deepOf = (o, tall) => (TREE.test(o.name) ? 6 + 0.25 * tall : o.grows || PLANT.test(o.name) || ROCK.test(o.name) ? 3 + 0.55 * tall : 3 + 0.1 * tall);
const HANG = 0.8;
// Sets `o`, a thing of the map's whose shape is `shape`, to the ground: false where nothing would make it fit.
function seat(land, o, shape) {
  if (!shape || !footOf(shape).at.length) return true;
  const tall = footOf(shape).tall * o.scale,
    wide = footOf(shape).wide * o.scale * (o.long || 1),
    grows = PLANT.test(o.name) || ROCK.test(o.name);
  // (low things, and pieces of a pipe or a wall, lie along the ground; trees, houses and what the map has in its water
  // stand up)
  const wet = o.own && !grows && !(o.long > 1) && land.water !== null && land.heightAt(o.x, o.y) < land.water - 8;
  if (wide > 3 && !wet && !TREE.test(o.name) && (grows ? tall < 1.6 * wide : o.long > 1 || tall < 9 || (tall < 60 && tall < 0.25 * wide))) {
    const [p, q] = lieOf(land, shape, placed(o).m),
      l = Math.hypot(p, q),
      // (what is built, no more than a road goes up)
      most = grows ? 0.75 : 0.3,
      k = l > most ? most / l : 1;
    if (l > 0.01) o.lean = [p * k, q * k];
  }
  const { gap, sunk } = fitOf(land, shape, placed(o).m),
    drop = Math.max(0, gap - HANG);
  o.z -= drop;
  return wet || drop === 0 || sunk + drop - footOf(shape).deep * o.scale - Math.max(0, -(o.lift || 0)) <= deepOf(o, tall) * (o.own ? 1.5 : 1);
}

// Stands everything on `land`, whose raid's base is chosen: land.things. `modelOf` gives a model file's data (model.js
// getModelData), loaded before.
export function standThings(land, modelOf) {
  const list = [],
    solid = [],
    skyline = [],
    cells = new Map();
  const axisOf = (o, shape) => {
    if (!(o.long > 1) || !shape) return;
    const s = [0, 1].map(k => shape.box[k + 3] - shape.box[k]);
    o.axis = s[0] > s[1] * 1.5 ? 0 : s[1] > s[0] * 1.5 ? 1 : -1;
  };
  // (`shape` for something in another state than new: a building's wreck, which is drawn by sflanddress.js)
  const put = (o, shape = null) => {
    const file = landModelOf(o.type, land.source),
      data = modelOf(file);
    if (!data) return;
    const wreck = !!shape;
    shape ||= landSolidOf(data);
    axisOf(o, shape);
    if (o.loose && !o.far && !seat(land, o, shape)) return;
    const { m, inv } = placed(o);
    if (o.far) {
      skyline.push({ type: o.type, file, x: o.x, y: o.y, scale: o.scale, m });
      return;
    }
    const b = shape?.box || [-1, -1, -1, 1, 1, 1];
    // how far it reaches from its place, across, down and up, by the corners of its box
    let wide = 0,
      top = -Infinity,
      low = Infinity;
    for (let k = 0; k < 8; k++) {
      const x = b[k & 1 ? 3 : 0],
        y = b[k & 2 ? 4 : 1],
        z = b[k & 4 ? 5 : 2],
        h = m[2] * x + m[6] * y + m[10] * z + o.z;
      wide = Math.max(wide, Math.hypot(m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z));
      top = Math.max(top, h);
      low = Math.min(low, h);
    }
    const g = land.heightAt(o.x, o.y),
      t = { type: o.type, file, x: o.x, y: o.y, z: o.z, scale: o.scale, m, inv, shape, wide, top, bottom: low, tall: top - g, seen: 0 };
    if (!wreck) list.push(t);
    if (!shape || (!wreck && (SOFT.test(o.name) || t.tall < LEAST))) return;
    solid.push(t);
    for (let ix = Math.floor((o.x - wide) / CELL); ix <= Math.floor((o.x + wide) / CELL); ix++)
      for (let iy = Math.floor((o.y - wide) / CELL); iy <= Math.floor((o.y + wide) / CELL); iy++) {
        const key = ix * 65536 + iy;
        let c = cells.get(key);
        if (!c) cells.set(key, (c = { top: -Infinity, list: [] }));
        c.list.push(t);
        c.top = Math.max(c.top, top);
      }
  };
  let all = placesOf(land, modelOf);
  // (no more plants than a page can draw: of those the map has not itself, an even share)
  const added = o => o.loose && !o.own && !o.far,
    many = all.filter(added).length,
    room = Math.max(0, MOST - all.filter(o => !added(o) && !o.far).length);
  if (many > room) {
    let n = 0;
    all = all.filter(o => !added(o) || Math.floor((++n * room) / many) > Math.floor(((n - 1) * room) / many));
  }
  // (the ground is made level for the map's buildings first, where it is not, or has them out where that would cut a cliff)
  for (const o of all) {
    const shape = o.loose && o.own && !o.grows && !(o.long > 1) && landSolidOf(modelOf(landModelOf(o.type, land.source)));
    if (!shape) continue;
    const tall = footOf(shape).tall * o.scale,
      wide = footOf(shape).wide * o.scale;
    if (tall < 9 || tall < 0.25 * wide || wide < 6 || wide > 330) continue;
    const { gap, sunk } = fitOf(land, shape, placed(o).m),
      off = gap + sunk - footOf(shape).deep * o.scale;
    if (off > deepOf(o, tall) && off < 130) land.level(o.x, o.y, wide + 50, false);
  }
  for (const o of all) {
    if (o.loose && o.own && !o.grows) o.z = land.heightAt(o.x, o.y) + o.lift;
    put(o);
  }

  let turn = 0;
  const n = { x: 0, y: 0, z: 1 };
  // How far along one thing is met by a step (0 to 1), or -1; the way its surface faces there in `o`.
  const hitThing = (t, ax, ay, az, bx, by, bz, o) => {
    const e = t.inv,
      x0 = e[0] * ax + e[4] * ay + e[8] * az + e[12],
      y0 = e[1] * ax + e[5] * ay + e[9] * az + e[13],
      z0 = e[2] * ax + e[6] * ay + e[10] * az + e[14],
      x1 = e[0] * bx + e[4] * by + e[8] * bz + e[12],
      y1 = e[1] * bx + e[5] * by + e[9] * bz + e[13],
      z1 = e[2] * bx + e[6] * by + e[10] * bz + e[14],
      k = meshHitNormal(t.shape, x0, y0, z0, x1 - x0, y1 - y0, z1 - z0, o ? n : null);
    if (k >= 0 && o) {
      const x = e[0] * n.x + e[1] * n.y + e[2] * n.z,
        y = e[4] * n.x + e[5] * n.y + e[6] * n.z,
        z = e[8] * n.x + e[9] * n.y + e[10] * n.z,
        l = Math.hypot(x, y, z) || 1;
      o.x = x / l;
      o.y = y / l;
      o.z = z / l;
    }
    return k;
  };
  const _o = { x: 0, y: 0, z: 1 };
  // The first thing a step from (ax, ay, az) to (bx, by, bz) meets.
  const hit = (ax, ay, az, bx, by, bz, o = null) => {
    if (!cells.size) return -1;
    const dx = bx - ax,
      dy = by - ay,
      dz = bz - az,
      len2 = dx * dx + dy * dy || 1e-9;
    let ix = Math.floor(ax / CELL),
      iy = Math.floor(ay / CELL),
      t0 = 0,
      best = -1;
    const ex = Math.floor(bx / CELL),
      ey = Math.floor(by / CELL);
    turn++;
    for (let q = 0; q < 4000; q++) {
      const tx = dx ? ((ix + (dx > 0 ? 1 : 0)) * CELL - ax) / dx : Infinity,
        ty = dy ? ((iy + (dy > 0 ? 1 : 0)) * CELL - ay) / dy : Infinity,
        t1 = Math.min(1, tx, ty),
        c = cells.get(ix * 65536 + iy);
      if (c && Math.min(az + dz * t0, az + dz * t1) <= c.top)
        for (const t of c.list) {
          if (t.seen === turn) continue;
          t.seen = turn;
          // (how near the step comes to it, seen from above)
          const k = Math.max(0, Math.min(1, ((t.x - ax) * dx + (t.y - ay) * dy) / len2)),
            px = ax + dx * k - t.x,
            py = ay + dy * k - t.y;
          if (px * px + py * py > t.wide * t.wide || Math.min(az, bz) > t.top || Math.max(az, bz) < t.bottom) continue;
          const at = hitThing(t, ax, ay, az, bx, by, bz, o ? _o : null);
          if (at >= 0 && (best < 0 || at < best)) {
            best = at;
            if (o) Object.assign(o, _o);
          }
        }
      // (one met in this cell is the first of all; one further on may not be)
      if ((best >= 0 && best <= t1) || (ix === ex && iy === ey) || t1 >= 1) break;
      t0 = t1;
      if (tx <= ty) ix += dx > 0 ? 1 : -1;
      else iy += dy > 0 ? 1 : -1;
    }
    return best;
  };
  // Whether any may be within `room` of (x, y, z).
  const near = (x, y, z, room) => {
    for (let ix = Math.floor((x - room) / CELL); ix <= Math.floor((x + room) / CELL); ix++)
      for (let iy = Math.floor((y - room) / CELL); iy <= Math.floor((y + room) / CELL); iy++) {
        const c = cells.get(ix * 65536 + iy);
        if (!c || z - room > c.top) continue;
        for (const t of c.list) if ((t.x - x) ** 2 + (t.y - y) ** 2 < (t.wide + room) ** 2 && z - room < t.top) return true;
      }
    return false;
  };
  land.things = { list, solid, hit, near, put, skyline, low: solid.filter(t => t.tall <= (land.opts.city ? LOW_CITY : LOW)) };
  land.levelled();
  return land.things;
}
