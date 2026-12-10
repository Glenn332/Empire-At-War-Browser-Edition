// A ship's hull with fewer triangles, for when it is small on screen. The space round it is cut into cells, and the
// vertices of one connected piece of surface that share a cell become one of them: what is drawn moves by less than a
// cell. A far ship is drawn so only while a cell is smaller than a pixel (instances.js). It is the same vertices with a new
// index, so nothing is sent to the graphics card twice, and no model needs a simpler version of its own.

// Pieces smaller than a cell go. Where that would take more than this of the surface in one place (a block of BLOCK
// cells), as it does where a hull is made of small loose pieces, the place keeps all it had, or there would be a hole.
const SURFACE = 0.6,
  BLOCK = 8;
// A hull that would keep more of its triangles than this is drawn in full.
const WORTH = 0.8;

// The new index for `pos` (three numbers a vertex) and `index`, with cells `size` across, or null when it is not worth it.
export function farIndex(pos, index, size) {
  const n = pos.length / 3,
    piece = new Int32Array(n);
  for (let i = 0; i < n; i++) piece[i] = i;
  const root = i => {
    while (piece[i] !== i) i = piece[i] = piece[piece[i]];
    return i;
  };
  for (let t = 0; t + 2 < index.length; t += 3) {
    const a = root(index[t]),
      b = root(index[t + 1]),
      c = root(index[t + 2]),
      least = Math.min(a, b, c);
    piece[a] = piece[b] = piece[c] = least;
  }
  let x0 = Infinity,
    y0 = Infinity,
    z0 = Infinity;
  for (let i = 0; i < n * 3; i += 3) {
    if (pos[i] < x0) x0 = pos[i];
    if (pos[i + 1] < y0) y0 = pos[i + 1];
    if (pos[i + 2] < z0) z0 = pos[i + 2];
  }
  // (an open-addressed table of cell and piece, to the first vertex seen there)
  const bits = Math.ceil(Math.log2(n * 2 + 2)),
    mask = (1 << bits) - 1,
    slot = new Int32Array(mask + 1).fill(-1),
    cell = new Int32Array(n * 3),
    to = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const cx = (cell[i * 3] = Math.floor((pos[i * 3] - x0) / size)),
      cy = (cell[i * 3 + 1] = Math.floor((pos[i * 3 + 1] - y0) / size)),
      cz = (cell[i * 3 + 2] = Math.floor((pos[i * 3 + 2] - z0) / size)),
      p = (piece[i] = root(i));
    let h = (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663) ^ Math.imul(cz, 83492791) ^ Math.imul(p, 2654435761)) & mask;
    for (;;) {
      const o = slot[h];
      if (o < 0) {
        slot[h] = to[i] = i;
        break;
      }
      if (piece[o] === p && cell[o * 3] === cx && cell[o * 3 + 1] === cy && cell[o * 3 + 2] === cz) {
        to[i] = o;
        break;
      }
      h = (h + 1) & mask;
    }
  }
  const area = (a, b, c) => {
    a *= 3;
    b *= 3;
    c *= 3;
    const ux = pos[b] - pos[a],
      uy = pos[b + 1] - pos[a + 1],
      uz = pos[b + 2] - pos[a + 2],
      vx = pos[c] - pos[a],
      vy = pos[c + 1] - pos[a + 1],
      vz = pos[c + 2] - pos[a + 2];
    return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  };
  const block = v => ((cell[v * 3] / BLOCK) | 0) * 1048576 + ((cell[v * 3 + 1] / BLOCK) | 0) * 1024 + ((cell[v * 3 + 2] / BLOCK) | 0),
    put = (map, v, much) => map.set(block(v), (map.get(block(v)) || 0) + much),
    had = new Map(),
    has = new Map();
  for (let t = 0; t + 2 < index.length; t += 3) {
    const much = area(index[t], index[t + 1], index[t + 2]),
      a = to[index[t]],
      b = to[index[t + 1]],
      c = to[index[t + 2]],
      left = a === b || b === c || a === c ? 0 : area(a, b, c);
    for (let j = 0; j < 3; j++) {
      put(had, index[t + j], much);
      put(has, index[t + j], left);
    }
  }
  const whole = new Set();
  for (const [key, much] of had) if (has.get(key) < much * SURFACE) whole.add(key);
  if (whole.size) for (let i = 0; i < n; i++) if (whole.has(block(i))) to[i] = i;
  const out = new Uint32Array(index.length);
  let k = 0;
  for (let t = 0; t + 2 < index.length; t += 3) {
    const a = to[index[t]],
      b = to[index[t + 1]],
      c = to[index[t + 2]];
    if (a === b || b === c || a === c) continue;
    out[k++] = a;
    out[k++] = b;
    out[k++] = c;
  }
  return k > index.length * WORTH ? null : out.slice(0, k);
}

// The levels a hull is made at: so many cells across its own ball.
const LEVELS = [256, 128, 64];
// Fewer triangles than this are not worth making fewer of.
const SMALLEST = 300;

const made = new WeakMap();
let worker = null,
  asked = 0;
const waiting = new Map();

function ask(geometry, level) {
  if (worker === null) {
    worker = false;
    try {
      worker = new Worker(new URL('./farmeshworker.js', import.meta.url), { type: 'module' });
      worker.onmessage = e => {
        const { id, index } = e.data,
          done = waiting.get(id);
        waiting.delete(id);
        done?.(index);
      };
      worker.onerror = () => (worker = false);
    } catch {}
  }
  if (!worker) return;
  const { radius } = geometry.boundingSphere,
    pos = geometry.attributes.position.array.slice(),
    index = Uint32Array.from(geometry.index.array),
    id = ++asked;
  waiting.set(id, out => {
    if (!out) return;
    const far = new geometry.constructor();
    for (const k in geometry.attributes) far.setAttribute(k, geometry.attributes[k]);
    far.setIndex(new geometry.index.constructor(out, 1));
    far.boundingSphere = geometry.boundingSphere;
    far.boundingBox = geometry.boundingBox;
    made.get(geometry)[level] = far;
  });
  worker.postMessage({ id, pos, index, size: (radius * 2) / LEVELS[level] }, [pos.buffer, index.buffer]);
}

// `geometry` with as few triangles as may be when nothing smaller than a `cells`th of its width can be told apart: itself
// until a simpler one is made (on a thread of its own), or when there is none. Meshes without a plain index stay as they are.
export function farGeometry(geometry, cells) {
  let level = LEVELS.length - 1;
  while (level >= 0 && LEVELS[level] < cells) level--;
  if (level < 0) return geometry;
  let list = made.get(geometry);
  if (!list) {
    const p = geometry.attributes.position,
      ok = geometry.index && geometry.index.count >= SMALLEST * 3 && p && !p.isInterleavedBufferAttribute && p.itemSize === 3 && p.array instanceof Float32Array && !geometry.groups.length && geometry.boundingSphere;
    made.set(geometry, (list = ok ? [] : NONE));
  }
  if (list === NONE) return geometry;
  if (list[level] === undefined) {
    list[level] = null;
    ask(geometry, level);
  }
  for (; level >= 0; level--) if (list[level]) return list[level];
  return geometry;
}
const NONE = [];
