import * as THREE from 'three';
import { lighting } from '../model.js';

// The inside of a broken hull: a model is a shell, so through a break you would see into it and out of the far
// side. Each piece draws its hull's back faces burnt through (a charred texture in a basic material, which every
// renderer draws), and every break is closed by a cap across the hull's section there, charred the same way, so a
// break shows a burnt, solid interior. Hull parts drawn from both sides get a front-only copy of
// their material on the pieces (sharing its uniforms), or their own back faces would hide the char.
// Inside and caps alike are burnt through (one charred texture made here, not the hull's own: its plating seen
// from inside read as a hollow shell), tinted `inside` and `cap`, repeated `insideRepeat` times over the hull's
// texture space and `capRepeat` over a cap; times the map's light (its ambient plus `sun` of its sunlight, between
// `dim` and `bright`), so it reads as a burnt solid mass in daylight and stays dark on a night map.
const CHAR = { inside: 0xd8d0c8, cap: 0xffffff, bare: 0x5e5248, rows: 28, sun: 0.55, dim: 0.35, bright: 1.15, insideRepeat: 3, capRepeat: 5 };
let charTex = null;
function charTexture(repeat) {
  if (!charTex) {
    const S = 256,
      cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const x = cv.getContext('2d');
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646,
      // a soft blob, drawn wrapped so the texture tiles
      blob = (cx, cy, r, col) => {
        for (const ox of [-S, 0, S])
          for (const oy of [-S, 0, S]) {
            const g = x.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r);
            g.addColorStop(0, col);
            g.addColorStop(1, 'rgba(0,0,0,0)');
            x.fillStyle = g;
            x.fillRect(cx + ox - r, cy + oy - r, r * 2, r * 2);
          }
      };
    x.fillStyle = 'rgb(104,92,82)';
    x.fillRect(0, 0, S, S);
    for (let i = 0; i < 60; i++) blob(rnd() * S, rnd() * S, 12 + rnd() * 50, `rgba(26,20,16,${0.25 + rnd() * 0.35})`);
    for (let i = 0; i < 40; i++) blob(rnd() * S, rnd() * S, 8 + rnd() * 30, `rgba(170,156,140,${0.12 + rnd() * 0.18})`);
    for (let i = 0; i < 14; i++) blob(rnd() * S, rnd() * S, 6 + rnd() * 18, `rgba(130,64,30,${0.15 + rnd() * 0.2})`);
    // fine grain
    const img = x.getImageData(0, 0, S, S),
      d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rnd() - 0.5) * 26;
      d[i] += n;
      d[i + 1] += n;
      d[i + 2] += n;
    }
    x.putImageData(img, 0, 0);
    charTex = new THREE.CanvasTexture(cv);
    charTex.wrapS = charTex.wrapT = THREE.RepeatWrapping;
    charTex.colorSpace = THREE.SRGBColorSpace;
    charTex.anisotropy = 4;
  }
  const t = charTex.clone();
  t.repeat.set(repeat, repeat);
  t.needsUpdate = true;
  return t;
}
const charTexs = new Map();
const charred = new Map();
function lightNow() {
  const a = lighting.ambient.value,
    s = lighting.sunColor.value,
    luma = c => 0.299 * c.r + 0.587 * c.g + 0.114 * c.b,
    k = (luma(a) + luma(s) * CHAR.sun) / (0.32 + CHAR.sun);
  return Math.max(CHAR.dim, Math.min(CHAR.bright, k));
}
// uv: the part has texture coordinates (without them, the char's plain colour)
function charMaterial(uv, side, color) {
  const k = Math.round(lightNow() * 20) / 20,
    cap = side === THREE.DoubleSide,
    key = side + '|' + color + '|' + k + '|' + !!uv;
  let m = charred.get(key);
  if (!m) {
    const rep = cap ? CHAR.capRepeat : CHAR.insideRepeat;
    let map = null;
    if (uv && !(map = charTexs.get(rep))) charTexs.set(rep, (map = charTexture(rep)));
    m = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(uv ? color : CHAR.bare).multiplyScalar(k), side, name: 'hullInside' });
    charred.set(key, m);
  }
  return m;
}

// The cap across a break: the hull's section where the seam crosses it (segments in the plane's two other axes),
// filled row by row between the section's outermost points in that row, so it follows the hull (a tower over a
// deck stays a tower) and never reaches outside it.
function capGeometry(segs, ax, bx, cx, at) {
  let c0 = Infinity,
    c1 = -Infinity;
  for (const s of segs) {
    c0 = Math.min(c0, s[1], s[3]);
    c1 = Math.max(c1, s[1], s[3]);
  }
  if (!(c1 > c0)) return null;
  const n = CHAR.rows,
    h = (c1 - c0) / n,
    lo = new Float32Array(n + 1).fill(Infinity),
    hi = new Float32Array(n + 1).fill(-Infinity);
  for (const [b1, cA, b2, cB] of segs) {
    const steps = Math.max(1, Math.ceil(Math.abs(cB - cA) / (h * 0.5)) + 1);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps,
        bb = b1 + (b2 - b1) * t,
        r = Math.round((cA + (cB - cA) * t - c0) / h);
      if (bb < lo[r]) lo[r] = bb;
      if (bb > hi[r]) hi[r] = bb;
    }
  }
  let b0 = Infinity,
    b1m = -Infinity;
  for (let r = 0; r <= n; r++)
    if (hi[r] > lo[r]) {
      b0 = Math.min(b0, lo[r]);
      b1m = Math.max(b1m, hi[r]);
    }
  const pos = [],
    uv = [],
    v = new THREE.Vector3(),
    put = (bb, cc) => {
      v.setComponent(ax, at);
      v.setComponent(bx, bb);
      v.setComponent(cx, cc);
      pos.push(v.x, v.y, v.z);
      uv.push((bb - b0) / Math.max(1e-3, b1m - b0), (cc - c0) / Math.max(1e-3, c1 - c0));
    };
  for (let r = 0; r < n; r++) {
    if (!(hi[r] > lo[r]) || !(hi[r + 1] > lo[r + 1])) continue;
    const ca = c0 + r * h,
      cb = ca + h;
    put(lo[r], ca);
    put(hi[r], ca);
    put(hi[r + 1], cb);
    put(lo[r], ca);
    put(hi[r + 1], cb);
    put(lo[r + 1], cb);
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
const oneSided = new WeakMap();
function frontOnly(mat) {
  if (mat.side !== THREE.DoubleSide) return mat;
  let c = oneSided.get(mat);
  if (!c) {
    c = mat.clone();
    if (mat.uniforms) c.uniforms = mat.uniforms;
    if (mat.defines) c.defines = mat.defines;
    c.userData = mat.userData;
    c.side = THREE.FrontSide;
    oneSided.set(mat, c);
  }
  return c;
}

const _m = new THREE.Matrix4(),
  _inv = new THREE.Matrix4(),
  _p = new THREE.Vector3(),
  _c = new THREE.Vector3(),
  _box = new THREE.Box3();

function shown(o, top) {
  for (let p = o; p && p !== top; p = p.parent) if (!p.visible) return false;
  return true;
}

// The outermost points of an object's shape in its own frame (the support points in `dirs` directions spread over
// the sphere), for resting it on the ground by its real shape.
export function hullPoints(obj, dirs = 42) {
  obj.updateMatrixWorld(true);
  _inv.copy(obj.matrixWorld).invert();
  const D = [];
  for (let i = 0; i < dirs; i++) {
    const z = 1 - (2 * (i + 0.5)) / dirs,
      r = Math.sqrt(1 - z * z),
      a = i * 2.39996;
    D.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, z));
  }
  const best = D.map(() => -Infinity),
    pts = D.map(() => null);
  obj.traverse(o => {
    if (!o.isMesh || !o.geometry?.attributes?.position || !shown(o, obj)) return;
    const R = _m.multiplyMatrices(_inv, o.matrixWorld),
      a = o.geometry.attributes.position,
      idx = o.geometry.index,
      n = idx ? idx.count : a.count,
      step = Math.max(1, Math.floor(n / 6000));
    for (let t = 0; t < n; t += step) {
      _p.fromBufferAttribute(a, idx ? idx.getX(t) : t).applyMatrix4(R);
      for (let k = 0; k < D.length; k++) {
        const d = _p.dot(D[k]);
        if (d > best[k]) {
          best[k] = d;
          pts[k] = (pts[k] || new THREE.Vector3()).copy(_p);
        }
      }
    }
  });
  // in the object's own frame without its scale applied: the caller's body measures in the holder's frame
  return pts.filter(Boolean);
}

export function breakModel(obj, n, scene, rnd = Math.random) {
  obj.updateMatrixWorld(true);
  _inv.copy(obj.matrixWorld).invert();
  const meshes = [];
  // (a piece's charred inside is left out: each new piece makes its own)
  obj.traverse(o => {
    if (o.isMesh && !o.userData.inside && o.geometry?.attributes?.position && shown(o, obj)) meshes.push(o);
  });
  if (!meshes.length || n < 2) return null;
  // the model's bounds in its own frame, and its longest axis
  _box.makeEmpty();
  const rel = new Map();
  for (const m of meshes) {
    const R = new THREE.Matrix4().multiplyMatrices(_inv, m.matrixWorld);
    rel.set(m, R);
    const g = m.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    _box.union(g.boundingBox.clone().applyMatrix4(R));
  }
  if (_box.isEmpty()) return null;
  const size = _box.getSize(new THREE.Vector3()),
    ax = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2,
    bx = (ax + 1) % 3,
    cx = (ax + 2) % 3,
    lo = _box.min.getComponent(ax),
    len = Math.max(1e-3, size.getComponent(ax)),
    seams = [];
  // each seam: where along the axis (spread a little off even), and its wave across the hull
  for (let k = 1; k < n; k++)
    seams.push({
      at: (k + (rnd() - 0.5) * 0.5) / n,
      amp: (0.25 + rnd() * 0.35) / n,
      fb: (2 + rnd() * 5) / Math.max(1e-3, size.getComponent(bx)),
      fc: (2 + rnd() * 5) / Math.max(1e-3, size.getComponent(cx)),
      pb: rnd() * 6.283,
      pc: rnd() * 6.283
    });
  const pieceOf = (t, b, c) => {
    let i = 0;
    for (const s of seams) if (t > s.at + s.amp * 0.5 * (Math.sin(b * s.fb + s.pb) + Math.sin(c * s.fc + s.pc))) i++;
    return i;
  };
  const parts = Array.from({ length: n }, () => ({ meshes: [], box: new THREE.Box3() })),
    cuts = seams.map(() => []);
  for (const m of meshes) {
    const g = m.geometry,
      pos = g.attributes.position,
      R = rel.get(m),
      nv = pos.count,
      T = new Float32Array(nv),
      B = new Float32Array(nv),
      Cc = new Float32Array(nv);
    for (let v = 0; v < nv; v++) {
      _p.fromBufferAttribute(pos, v).applyMatrix4(R);
      T[v] = (_p.getComponent(ax) - lo) / len;
      B[v] = _p.getComponent(bx);
      Cc[v] = _p.getComponent(cx);
    }
    const idx = g.index,
      count = idx ? idx.count : nv,
      lists = parts.map(() => []);
    // (the hull's section at each seam, from the opaque hull parts: what the caps fill)
    const hull = !m.userData.cap && !!m.material && !m.material.transparent && !m.material.userData?.additive && !m.material.userData?.alpha;
    for (let t = 0; t + 2 < count; t += 3) {
      const a = idx ? idx.getX(t) : t,
        b = idx ? idx.getX(t + 1) : t + 1,
        c = idx ? idx.getX(t + 2) : t + 2;
      lists[pieceOf((T[a] + T[b] + T[c]) / 3, (B[a] + B[b] + B[c]) / 3, (Cc[a] + Cc[b] + Cc[c]) / 3)].push(a, b, c);
      if (!hull) continue;
      seams.forEach((s, k) => {
        const tri = [a, b, c],
          hit = [];
        for (let e = 0; e < 3; e++) {
          const i = tri[e],
            j = tri[(e + 1) % 3],
            di = T[i] - s.at,
            dj = T[j] - s.at;
          if ((di < 0) === (dj < 0)) continue;
          const f = di / (di - dj);
          hit.push(B[i] + (B[j] - B[i]) * f, Cc[i] + (Cc[j] - Cc[i]) * f);
        }
        if (hit.length === 4) cuts[k].push(hit);
      });
    }
    lists.forEach((L, i) => {
      if (!L.length) return;
      const geo = new THREE.BufferGeometry();
      for (const name in g.attributes) geo.setAttribute(name, g.attributes[name]);
      geo.setIndex(new THREE.BufferAttribute(nv > 65535 ? new Uint32Array(L) : new Uint16Array(L), 1));
      const bb = new THREE.Box3();
      for (const v of L) bb.expandByPoint(_p.fromBufferAttribute(pos, v));
      geo.boundingBox = bb;
      geo.boundingSphere = bb.getBoundingSphere(new THREE.Sphere());
      geo.userData = g.userData;
      parts[i].meshes.push({ m, geo, R });
      parts[i].box.union(bb.clone().applyMatrix4(R));
    });
  }
  const out = [];
  const pos = new THREE.Vector3(),
    quat = new THREE.Quaternion(),
    scl = new THREE.Vector3();
  obj.matrixWorld.decompose(pos, quat, scl);
  // the caps: one across each seam, shared by the pieces either side of it
  const caps = seams.map((s, k) => capGeometry(cuts[k], ax, bx, cx, lo + s.at * len));
  parts.forEach((P, i) => {
    P.caps = [caps[i - 1], caps[i]].filter(Boolean);
  });
  for (const P of parts) {
    if (!P.meshes.length) continue;
    P.box.getCenter(_c);
    const group = new THREE.Group();
    // the piece's frame: the model's, moved to the piece's middle
    _m.copy(obj.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(_c.x, _c.y, _c.z));
    _m.decompose(group.position, group.quaternion, group.scale);
    const back = new THREE.Matrix4().makeTranslation(-_c.x, -_c.y, -_c.z);
    for (const { m, geo, R } of P.meshes) {
      const mat = m.material,
        cap = !!m.userData.cap,
        solidPart = !cap && !!mat && !mat.transparent && !mat.defines?.SKINNED && !mat.userData?.additive && !mat.userData?.alpha,
        piece = new m.constructor(geo, solidPart ? frontOnly(mat) : mat);
      piece.userData.cap = cap;
      piece.onBeforeRender = m.onBeforeRender;
      piece.renderOrder = m.renderOrder;
      piece.frustumCulled = m.frustumCulled;
      piece.castShadow = m.castShadow;
      piece.receiveShadow = m.receiveShadow;
      piece.matrixAutoUpdate = false;
      piece.matrix.multiplyMatrices(back, R);
      group.add(piece);
      // its charred inside (opaque, unskinned hull parts)
      if (!solidPart) continue;
      const shell = new THREE.Mesh(geo, charMaterial(!!geo.attributes.uv, THREE.BackSide, CHAR.inside));
      shell.matrixAutoUpdate = false;
      shell.matrix.copy(piece.matrix);
      shell.frustumCulled = m.frustumCulled;
      shell.userData.inside = true;
      group.add(shell);
    }
    for (const g of P.caps) {
      const capMesh = new THREE.Mesh(g, charMaterial(true, THREE.DoubleSide, CHAR.cap));
      capMesh.matrixAutoUpdate = false;
      capMesh.matrix.copy(back);
      capMesh.userData.cap = true;
      group.add(capMesh);
    }
    scene.add(group);
    group.updateMatrixWorld(true);
    const s = P.box.getSize(new THREE.Vector3());
    out.push({ group, r: (Math.max(s.x, s.y, s.z) / 2) * scl.x });
  }
  obj.parent?.remove(obj);
  out.sort((a, b) => b.r - a.r);
  return out;
}
