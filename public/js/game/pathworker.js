import '../detmath.js';
import { PathCore, loadPathWasm, searchBudget } from './pathcore.js';

let core = null;
const objs = new Map();
const waiting = new Map();
let scheduled = false;
let send = m => postMessage(m);

const stub = id => {
  let o = objs.get(id);
  if (!o) objs.set(id, (o = { id }));
  return o;
};

function world(m) {
  const w = core.world;
  w.time = m.time;
  w.min = m.min;
  w.max = m.max;
  w.fields = m.fields;
  w.wreckCircles = m.wrecks;
  core.still.length = 0;
  for (const l of core.cells.values()) l.length = 0;
  for (const e of m.still) {
    const o = stub(e.id);
    o.isStructure = e.structure;
    o.layer = e.layer;
    o.pathExt = e.ext;
    const entry = { o, x: e.x, y: e.y, dx: e.dx, dy: e.dy, ext: e.ext, layer: e.layer, structure: e.structure };
    core.still.push(entry);
    const r = e.ext.r,
      S = m.scell,
      x0 = Math.floor((e.x - r) / S),
      x1 = Math.floor((e.x + r) / S),
      y0 = Math.floor((e.y - r) / S),
      y1 = Math.floor((e.y + r) / S);
    for (let ix = x0; ix <= x1; ix++)
      for (let iy = y0; iy <= y1; iy++) {
        const k = ix * 65536 + iy;
        let l = core.cells.get(k);
        if (!l) core.cells.set(k, (l = []));
        l.push(entry);
      }
  }
  core.tracks = m.tracks.map(t => {
    const o = stub(t.id);
    o.layer = t.layer;
    o.pathExt = t.ext;
    return { ...t, o };
  });
}

// The route begins at the time the ship is at that place, which can be a little after the snapshot of the world.
function route(ship, { gx, gy, face }) {
  const now = core.world.time,
    time = (core.world.time = ship.time ?? now);
  let pts = null;
  try {
    pts = core.find(ship, gx, gy, face);
  } catch {
    pts = null;
  }
  core.world.time = now;
  return { pts, time };
}

function run() {
  scheduled = false;
  for (const [id, m] of waiting) {
    waiting.delete(id);
    const u = stub(id),
      s = m.ship;
    Object.assign(u, s);
    u.pathExt = s.ext;
    send({ rid: m.rid, id, ...route(u, m) });
    if (waiting.size) {
      scheduled = true;
      setTimeout(run, 0);
      return;
    }
  }
}

function batch(m) {
  objs.clear();
  world(m.world);
  const answers = [],
    statesPerSearch = searchBudget(core.K);
  let left = statesPerSearch;
  for (const f of m.finds) {
    if (left <= 0) {
      answers.push({ rid: f.rid, id: f.ship.id, pts: null, deferred: true });
      continue;
    }
    core.expBudget = statesPerSearch;
    const u = stub(f.ship.id);
    Object.assign(u, f.ship);
    u.pathExt = f.ship.ext;
    answers.push({ rid: f.rid, id: f.ship.id, ...route(u, f) });
    left -= core.statesUsed;
  }
  core.expBudget = Infinity;
  send({ kind: 'batch', bid: m.bid, answers });
}

const handle = m => {
  if (m.kind === 'fixed') {
    core.searchMs = Infinity;
    send({ kind: 'fixed', wasm: !!core.wasm });
    return;
  }
  if (m.kind === 'batch') {
    batch(m);
    return;
  }
  if (m.kind === 'wasm') {
    core.wasm = m.on ? core.wasmKept || core.wasm : ((core.wasmKept = core.wasm), null);
    return;
  }
  if (m.kind === 'init') {
    core = new PathCore(
      {
        time: 0,
        min: { x: 0, y: 0 },
        max: { x: 0, y: 0 },
        fields: [],
        hazardous: (f, u) => (f.asteroid && u.asteroidDamage) || (f.ion && u.shielded)
      },
      m.K,
      m.ringStep
    );
    if (!m.noWasm)
      loadPathWasm(new URL('./pathsearch.wasm', import.meta.url)).then(w => {
        core.wasm = w;
        send({ kind: 'wasm', ok: !!w });
      });
    return;
  }
  if (m.kind === 'world') {
    world(m);
    return;
  }
  if (m.kind === 'find') {
    waiting.delete(m.ship.id);
    waiting.set(m.ship.id, m);
    if (!scheduled) {
      scheduled = true;
      setTimeout(run, 0);
    }
  }
};

onmessage = ({ data: m }) => {
  if (m && m.kind === 'port') {
    const port = m.port;
    send = x => port.postMessage(x);
    port.onmessage = e => handle(e.data);
    return;
  }
  handle(m);
};
