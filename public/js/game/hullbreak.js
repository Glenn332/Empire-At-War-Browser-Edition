import * as THREE from 'three';

// Breaking a model into pieces: its triangles are dealt out along its longest axis into `n` slabs whose seams are
// jagged (a wave across the hull, so the breaks look torn, not sawn), every piece a group of its own in `scene`
// with the same world placement the model had. The pieces share the model's vertex buffers and materials; only the
// triangle lists are new. rnd is the random source (seeded where every screen must break a hull alike).
// Returns [{ group, r }] (r: the piece's half size in world units), biggest first.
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
  obj.traverse(o => {
    if (o.isMesh && o.geometry?.attributes?.position && shown(o, obj)) meshes.push(o);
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
  const parts = Array.from({ length: n }, () => ({ meshes: [], box: new THREE.Box3() }));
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
    for (let t = 0; t + 2 < count; t += 3) {
      const a = idx ? idx.getX(t) : t,
        b = idx ? idx.getX(t + 1) : t + 1,
        c = idx ? idx.getX(t + 2) : t + 2;
      lists[pieceOf((T[a] + T[b] + T[c]) / 3, (B[a] + B[b] + B[c]) / 3, (Cc[a] + Cc[b] + Cc[c]) / 3)].push(a, b, c);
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
  for (const P of parts) {
    if (!P.meshes.length) continue;
    P.box.getCenter(_c);
    const group = new THREE.Group();
    // the piece's frame: the model's, moved to the piece's middle
    _m.copy(obj.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(_c.x, _c.y, _c.z));
    _m.decompose(group.position, group.quaternion, group.scale);
    const back = new THREE.Matrix4().makeTranslation(-_c.x, -_c.y, -_c.z);
    for (const { m, geo, R } of P.meshes) {
      const piece = new m.constructor(geo, m.material);
      piece.onBeforeRender = m.onBeforeRender;
      piece.renderOrder = m.renderOrder;
      piece.frustumCulled = m.frustumCulled;
      piece.castShadow = m.castShadow;
      piece.receiveShadow = m.receiveShadow;
      piece.matrixAutoUpdate = false;
      piece.matrix.multiplyMatrices(back, R);
      group.add(piece);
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
