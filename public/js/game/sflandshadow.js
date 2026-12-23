// The shadows of a battle over a land map. The map's own sun (lighting.sunDir) throws all of them, at its true angle:
// SunShadows draws what the sun sees of the ground, its trees and rocks, the base and every craft into the shadow map the
// land game's materials read, round where the pilot looks. With shadows turned off in the graphics settings a pilot still
// needs their craft's to tell how high they are: LandShadows lays a soft outline of each craft on the ground, along the
// same sun.
import * as THREE from 'three';
import { depthMaterial, lighting } from '../model.js';
import { gfx, shadowSize } from '../gfx.js';

const FADE = 420, // how high above the ground a craft's shadow is gone (units)
  FAR = 2600, // how far from the view shadows are drawn
  DARK = 0.62,
  CUT = 5, // each shadow is laid over the ground in CUT by CUT pieces
  SIDE = 128, // its picture's size, with room round it for its soft edge
  ROOM = 1.3;

// The outline of `u`'s model from above as a picture (white on black), and how much of its own space that shows.
function outlineOf(u) {
  const inv = new THREE.Matrix4().copy(u.obj.matrixWorld).invert(),
    m = new THREE.Matrix4(),
    tris = [];
  let reach = 1;
  u.obj.traverse(o => {
    if (!o.isMesh || !o.geometry?.attributes.position || Array.isArray(o.material) || o.material.transparent || o.visible === false) return;
    m.multiplyMatrices(inv, o.matrixWorld);
    const p = o.geometry.attributes.position,
      ix = o.geometry.index,
      n = ix ? ix.count : p.count,
      v = new THREE.Vector3(),
      at = [];
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      at.push([v.x, v.y]);
    }
    for (let i = 0; i + 2 < n; i += 3) {
      const t = [0, 1, 2].map(k => at[ix ? ix.getX(i + k) : i + k]);
      tris.push(t);
      for (const q of t) reach = Math.max(reach, Math.abs(q[0]), Math.abs(q[1]));
    }
  });
  if (!tris.length) return null;
  reach *= ROOM;
  const cv = document.createElement('canvas');
  cv.width = cv.height = SIDE;
  const g = cv.getContext('2d'),
    X = v => (v / reach / 2 + 0.5) * SIDE;
  g.fillStyle = '#000';
  g.fillRect(0, 0, SIDE, SIDE);
  g.filter = 'blur(2px)';
  g.fillStyle = '#fff';
  g.beginPath();
  for (const [a, b, c] of tris) {
    // (all the same way round, or two over each other would leave a hole)
    const cw = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0 ? [a, b, c] : [a, c, b];
    g.moveTo(X(cw[0][0]), X(cw[0][1]));
    g.lineTo(X(cw[1][0]), X(cw[1][1]));
    g.lineTo(X(cw[2][0]), X(cw[2][1]));
  }
  g.fill();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = false;
  return { tex, reach };
}

const _p = new THREE.Vector3();
export class LandShadows {
  constructor(land, sun) {
    this.land = land;
    this.dx = -sun.x / Math.max(0.1, sun.z);
    this.dy = -sun.y / Math.max(0.1, sun.z);
    this.kinds = new Map();
    this.root = new THREE.Group();
    this.root.name = 'SfLandShadows';
  }

  kindOf(u) {
    const key = u.type.name;
    let k = this.kinds.get(key);
    if (k !== undefined) return k;
    const art = outlineOf(u);
    if (!art) k = null;
    else {
      const most = 64,
        per = (CUT + 1) ** 2,
        g = new THREE.BufferGeometry(),
        idx = [];
      for (let s = 0; s < most; s++)
        for (let j = 0; j < CUT; j++)
          for (let i = 0; i < CUT; i++) {
            const a = s * per + j * (CUT + 1) + i;
            idx.push(a, a + 1, a + CUT + 2, a, a + CUT + 2, a + CUT + 1);
          }
      const attr = n => new THREE.BufferAttribute(new Float32Array(most * per * n), n).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', attr(3));
      g.setAttribute('color', attr(3));
      const uv = attr(2);
      for (let s = 0, o = 0; s < most; s++) for (let j = 0; j <= CUT; j++) for (let i = 0; i <= CUT; i++) uv.array.set([i / CUT, j / CUT], 2 * o++);
      g.setAttribute('uv', uv);
      g.setIndex(idx);
      const mesh = new THREE.Mesh(
        g,
        // (what is under it keeps all but the picture's share of its light)
        new THREE.MeshBasicMaterial({ map: art.tex, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcColorFactor })
      );
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = 1;
      this.root.add(mesh);
      k = { mesh, reach: art.reach, n: 0, most };
    }
    this.kinds.set(key, k);
    return k;
  }

  frame(world, eye) {
    for (const k of this.kinds.values()) if (k) k.n = 0;
    const L = this.land;
    for (const u of world.units) {
      if (!u.isFighter || u.dead || !u.obj || u.obj.visible === false || (u.hyper && !u.hyper.shown)) continue;
      // (where it is drawn, which is between two steps of the battle)
      const e = u.obj.matrixWorld.elements,
        x = e[12],
        y = e[13],
        z = e[14],
        up = z - L.surfaceAt(x, y);
      if (up > FADE || up < -20 || (x - eye.x) ** 2 + (y - eye.y) ** 2 > FAR * FAR) continue;
      const k = this.kindOf(u);
      if (!k || k.n >= k.most) continue;
      const near = 1 - Math.max(0, up) / FADE,
        far = Math.hypot(x - eye.x, y - eye.y) / FAR,
        dark = DARK * near ** 1.5 * (1 - far * far),
        pos = k.mesh.geometry.attributes.position.array,
        col = k.mesh.geometry.attributes.color.array,
        // (its edge spreads as it climbs)
        r = k.reach * (1 + 0.5 * (1 - near));
      let o = k.n++ * (CUT + 1) ** 2 * 3;
      for (let j = 0; j <= CUT; j++)
        for (let i = 0; i <= CUT; i++, o += 3) {
          _p.set((i / CUT - 0.5) * 2 * r, (j / CUT - 0.5) * 2 * r, 0).applyMatrix4(u.obj.matrixWorld);
          // down the sun's way to the ground (twice, as the ground there is not as high as the ground here)
          let sx = _p.x,
            sy = _p.y;
          for (let q = 0; q < 2; q++) {
            const h = Math.max(0, _p.z - L.surfaceAt(sx, sy));
            sx = _p.x + this.dx * h;
            sy = _p.y + this.dy * h;
          }
          pos[o] = sx;
          pos[o + 1] = sy;
          pos[o + 2] = L.surfaceAt(sx, sy) + 1.4;
          col[o] = col[o + 1] = col[o + 2] = dark;
        }
    }
    for (const k of this.kinds.values()) {
      if (!k) continue;
      k.mesh.visible = k.n > 0;
      if (!k.n) continue;
      k.mesh.geometry.setDrawRange(0, k.n * CUT * CUT * 6);
      k.mesh.geometry.attributes.position.needsUpdate = k.mesh.geometry.attributes.color.needsUpdate = true;
    }
  }
}

// How far to each side the shadow map reaches, by its size in dots, and how far ahead of the view its middle is (a share
// of that): a dot is about a unit at the best setting, an eighteenth of an X-wing.
const HALF = { 512: 700, 1024: 1100, 2048: 1600, 4096: 2200 },
  MIDDLE = 0.6;
// Things lower than this throw none worth drawing.
const LOW = 12;
const _c = new THREE.Vector3(),
  _look = new THREE.Vector3(),
  _s = new THREE.Vector3();

export class SunShadows {
  // `ground` is the ground's pieces, `tiles` the things standing on it (sflandview.js propsOf), `more` what else throws
  // one when it is shown: { obj, x, y, z, visualRadius }.
  constructor(land, ground, tiles, more = []) {
    this.more = more;
    this.land = land;
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2);
    this.depth = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.still = [];
    this.units = new Map(); // by geometry: the parts of craft and buildings
    this.parts = new WeakMap(); // each unit's meshes that throw a shadow
    const add = (mesh, ball) => {
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.scene.add(mesh);
      this.still.push({ mesh, ball });
    };
    for (const m of ground.children) {
      // (the hills well past the battle's edge throw none: they are where the shadow map ends, which would cut theirs off
      // in a dark blot with straight sides)
      const { center: c, radius } = m.geometry.boundingSphere;
      if (Math.max(Math.abs(c.x) - land.halfX, Math.abs(c.y) - land.halfY) - Math.min(radius, 900) * 0.7 > 700) continue;
      add(new THREE.Mesh(m.geometry, this.depth), m.geometry.boundingSphere);
    }
    for (const t of tiles) {
      if (t.tall < LOW) continue;
      for (const o of t.meshes) {
        const m = o.material;
        // (grass would lay thin dark streaks across the ground it stands in)
        if (o.userData.tuft) continue;
        if (m.transparent && !m.alphaTest && m.depthWrite === false) continue;
        // (leaves keep their holes: only a solid one has a plain twin)
        const im = new THREE.InstancedMesh(o.geometry, depthMaterial(m) || m, o.count);
        im.instanceMatrix = o.instanceMatrix;
        add(im, o.boundingSphere);
      }
    }
  }

  dispose() {
    this.target?.depthTexture.dispose();
    this.target?.dispose();
    this.target = null;
    if (this.none) lighting.shadowMap.value = this.none;
    lighting.shadowOn.value = 0;
  }

  partsOf(u) {
    let list = this.parts.get(u.obj);
    if (list) return list;
    list = [];
    u.obj.traverse(o => {
      if (!o.isMesh || !o.geometry || Array.isArray(o.material) || !o.material?.uniforms?.shadowMap || o.material.transparent || o.material.depthWrite === false) return;
      if (/SHADOW|COLLISION/i.test(o.name || '')) return;
      list.push(o);
    });
    this.parts.set(u.obj, list);
    return list;
  }

  put(o) {
    let b = this.units.get(o.geometry);
    if (!b) this.units.set(o.geometry, (b = { n: 0, im: null }));
    if (!b.im || b.n === b.im.instanceMatrix.count) {
      const im = new THREE.InstancedMesh(o.geometry, this.depth, b.im ? b.n * 2 : 8);
      im.frustumCulled = false;
      im.matrixAutoUpdate = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (b.im) {
        im.instanceMatrix.array.set(b.im.instanceMatrix.array);
        this.scene.remove(b.im);
        b.im.dispose();
      }
      this.scene.add(im);
      b.im = im;
    }
    o.matrixWorld.toArray(b.im.instanceMatrix.array, b.n++ * 16);
  }

  // Draws them for this frame, before the picture itself (render.js updateShadows).
  draw(renderer, world, r) {
    this.none ||= lighting.shadowMap.value;
    if (!gfx.shadows || !world) {
      lighting.shadowOn.value = 0;
      lighting.shadowMap.value = this.none;
      return;
    }
    const size = shadowSize();
    if (this.size !== size) {
      this.target?.depthTexture.dispose();
      this.target?.dispose();
      const t = (this.target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true }));
      t.depthTexture = new THREE.DepthTexture(size, size);
      t.depthTexture.type = THREE.UnsignedIntType;
      t.depthTexture.compareFunction = THREE.LessEqualCompare;
      t.depthTexture.magFilter = t.depthTexture.minFilter = THREE.LinearFilter;
      t.texture.minFilter = t.texture.magFilter = THREE.NearestFilter;
      this.size = size;
    }
    const half = HALF[size] || 1600,
      cam = this.camera,
      dir = _s.copy(lighting.sunDir.value).normalize(),
      eye = renderer.camera;
    eye.updateMatrixWorld();
    _look.set(0, 0, -1).transformDirection(eye.matrixWorld);
    _c.set(eye.position.x + _look.x * half * MIDDLE, eye.position.y + _look.y * half * MIDDLE, 0);
    _c.z = this.land.heightAt(_c.x, _c.y);
    // (deep enough along the light for the ground across it and all that flies over it)
    const slope = Math.hypot(dir.x, dir.y),
      deep = half * 1.42 * slope + 900,
      up = deep + 700;
    cam.left = cam.bottom = -half;
    cam.right = cam.top = half;
    cam.near = 1;
    cam.far = up + deep;
    cam.up.set(0, 0, 1);
    const place = () => {
      cam.position.copy(_c).addScaledVector(dir, up);
      cam.lookAt(_c);
      cam.updateMatrixWorld();
    };
    place();
    // (its middle moves by whole dots, across the light and along it, so no shadow's edge crawls as the view turns)
    const e = cam.matrixWorld.elements,
      dot = (2 * half) / size;
    for (const [k, step] of [
      [0, dot],
      [4, dot],
      [8, 64]
    ]) {
      const at = _c.x * e[k] + _c.y * e[k + 1] + _c.z * e[k + 2],
        by = Math.round(at / step) * step - at;
      _c.x += e[k] * by;
      _c.y += e[k + 1] * by;
      _c.z += e[k + 2] * by;
    }
    place();
    cam.updateProjectionMatrix();
    // whether something `r` across at (x, y, z) could throw one into it
    const reaches = (x, y, z, r) => {
      const dx = x - _c.x,
        dy = y - _c.y,
        dz = z - _c.z;
      return Math.abs(dx * e[0] + dy * e[1] + dz * e[2]) < half + r && Math.abs(dx * e[4] + dy * e[5] + dz * e[6]) < half + r;
    };
    for (const { mesh, ball } of this.still) mesh.visible = reaches(ball.center.x, ball.center.y, ball.center.z, ball.radius);
    for (const b of this.units.values()) b.n = 0;
    // (the stamp the instance pass gives this frame: render.js updateShadows)
    const next = (renderer.instances?.stamp ?? 0) + 1;
    const both = [world.units, this.more];
    for (const list of both) for (const u of list) {
      if (u.dead || !u.obj || u.obj.visible === false || (u.hyper && !u.hyper.shown) || !reaches(u.x, u.y, u.z || 0, (u.visualRadius || 30) + 20)) continue;
      // (each placed for this frame here: the instance pass, which would, runs after this one)
      u.obj.updateWorldMatrix(true, true);
      if (!u.instStatic) u.instFresh = next;
      parts: for (const o of this.partsOf(u)) {
        for (let q = o; q && q !== u.obj; q = q.parent) if (!q.visible) continue parts;
        this.put(o);
      }
    }
    for (const [g, b] of this.units) {
      if (!b.n) {
        if (b.im) {
          this.scene.remove(b.im);
          b.im.dispose();
        }
        this.units.delete(g);
        continue;
      }
      b.im.count = b.n;
      b.im.instanceMatrix.needsUpdate = true;
    }
    lighting.shadowOn.value = 0;
    lighting.shadowMap.value = this.none;
    r.setRenderTarget(this.target);
    r.clear();
    r.render(this.scene, cam);
    r.setRenderTarget(null);
    lighting.shadowMatrix.value.copy(this.bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    lighting.shadowMap.value = this.target.depthTexture;
    lighting.shadowTexel.value = 1 / size;
    lighting.shadowOn.value = 1;
  }
}
