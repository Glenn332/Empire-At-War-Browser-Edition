import * as THREE from 'three';
import { CELL } from './terrain.js';

// Craters dug into the battlefield by explosions.
// The map's height grid has one point every 20 units, far too coarse for a grenade crater, so digging works on a
// finer grid (DIG.sub points per map cell) of height changes that heightAt() adds to the ground: units, bodies,
// shots and sight lines all meet the real crater. Dug areas are drawn as fine patches with the terrain's own
// material, texture blend and lighting, tile by tile; the coarse ground under a patch is pushed down out of view.
export const DIG = {
  sub: 5,
  tile: 8,
  sink: 40,
  floor: -26,
  top: 5,
  rim: 0.24,
  scorch: 0.42,
  // patch tiles redrawn per frame; the ground height changes at once, the drawing catches up
  perFrame: 6
};

// The crater left by a blast of radius r: [radius, depth] in world units, or null for none.
export function craterFor(r, kind) {
  if (!(r > 0)) return null;
  const k = kind === 'laser' ? 0.5 : 1,
    R = Math.max(5, Math.min(48, r * 0.42)) * (kind === 'laser' ? 0.7 : 1),
    D = R * 0.25 * k;
  return D >= 1 ? [R, D] : null;
}

export function digGrid(t) {
  if (!t.dig) {
    const m = (t.size - 1) * DIG.sub + 1;
    t.dig = { cell: CELL / DIG.sub, m, a: new Float32Array(m * m) };
  }
  return t.dig;
}

// Adds a crater to the dig grid; returns the world box it touched.
export function addCrater(t, x, y, R, depth) {
  const D = digGrid(t),
    c = D.cell,
    reach = R * 1.4,
    i0 = Math.max(0, Math.floor((x - reach) / c)),
    i1 = Math.min(D.m - 1, Math.ceil((x + reach) / c)),
    j0 = Math.max(0, Math.floor((y - reach) / c)),
    j1 = Math.min(D.m - 1, Math.ceil((y + reach) / c));
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const r = Math.hypot(i * c - x, j * c - y) / R;
      if (r >= 1.4) continue;
      const bowl = r < 1 ? -depth * 0.5 * (1 + Math.cos(Math.PI * r)) : 0,
        rim = depth * DIG.rim * Math.exp(-(((r - 0.95) / 0.2) ** 2)),
        k = j * D.m + i;
      D.a[k] = Math.max(DIG.floor, Math.min(DIG.top, D.a[k] + bowl + rim));
    }
  return [i0 * c, j0 * c, i1 * c, j1 * c];
}

// The dig height at a fine grid point, clamped to the grid.
function digNode(D, i, j) {
  i = Math.max(0, Math.min(D.m - 1, i));
  j = Math.max(0, Math.min(D.m - 1, j));
  return D.a[j * D.m + i];
}

export class DigMesh {
  constructor(t, ground) {
    this.t = t;
    this.ground = ground;
    const n = t.size;
    this.tw = Math.ceil((n - 1) / DIG.tile);
    // tiles whose patch is drawn: ground points are only pushed down once every tile around them is
    this.dug = new Uint8Array(this.tw * this.tw);
    this.low = new Uint8Array(n * n);
    this.meshes = new Map();
    this.craters = [];
    this.dirty = new Set();
  }

  // Digs a crater and redraws the tiles around it.
  dig(x, y, R, depth) {
    const t = this.t,
      box = addCrater(t, x, y, R, depth),
      span = CELL * DIG.tile,
      tx0 = Math.max(0, Math.floor((box[0] - CELL) / span)),
      tx1 = Math.min(this.tw - 1, Math.floor((box[2] + CELL) / span)),
      ty0 = Math.max(0, Math.floor((box[1] - CELL) / span)),
      ty1 = Math.min(this.tw - 1, Math.floor((box[3] + CELL) / span));
    this.craters.push([Math.round(x), Math.round(y), +R.toFixed(1), +depth.toFixed(2)]);
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) this.dirty.add(ty * this.tw + tx);
  }

  // Redraws waiting tiles, a few per call.
  flush(max = DIG.perFrame) {
    for (const k of this.dirty) {
      if (max-- <= 0) break;
      this.dirty.delete(k);
      this.build(k % this.tw, (k / this.tw) | 0);
    }
  }

  quadDug(qx, qy) {
    const n = this.t.size;
    if (qx < 0 || qy < 0 || qx >= n - 1 || qy >= n - 1) return false;
    return !!this.dug[((qy / DIG.tile) | 0) * this.tw + ((qx / DIG.tile) | 0)];
  }

  // Pushes down every ground point that is now inside the dug area, so the patch covers it.
  sinkBase(fresh, n) {
    const P = this.t.paint;
    if (!P) return;
    const pos = P.geo.getAttribute('position'),
      h = this.t.heights;
    let lo = Infinity,
      hi = -Infinity;
    const put = (v, z) => {
      pos.setZ(v, z);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    };
    for (const [tx, ty] of fresh)
      for (let gy = ty * DIG.tile; gy <= (ty + 1) * DIG.tile; gy++)
        for (let gx = tx * DIG.tile; gx <= (tx + 1) * DIG.tile; gx++) {
          if (gx >= n || gy >= n) continue;
          const i = gy * n + gx;
          if (this.low[i]) continue;
          if (!(this.quadDug(gx - 1, gy - 1) && this.quadDug(gx, gy - 1) && this.quadDug(gx - 1, gy) && this.quadDug(gx, gy))) continue;
          this.low[i] = 1;
          const z = h[i] - DIG.sink;
          // the four quads around the point: tri 0 is [a, b, d], tri 1 is [a, d, c]
          for (const [qx, qy, corner] of [
            [gx, gy, 'a'],
            [gx - 1, gy, 'b'],
            [gx, gy - 1, 'c'],
            [gx - 1, gy - 1, 'd']
          ]) {
            const q = (qy * (n - 1) + qx) * 2,
              v0 = P.triAt[q],
              v1 = P.triAt[q + 1];
            if (corner === 'a') {
              if (v0 >= 0) put(v0, z);
              if (v1 >= 0) put(v1, z);
            } else if (corner === 'b') {
              if (v0 >= 0) put(v0 + 1, z);
            } else if (corner === 'd') {
              if (v0 >= 0) put(v0 + 2, z);
              if (v1 >= 0) put(v1 + 1, z);
            } else if (v1 >= 0) put(v1 + 2, z);
          }
        }
    if (hi >= lo) {
      pos.addUpdateRange(lo * 3, (hi - lo + 1) * 3);
      pos.needsUpdate = true;
    }
  }

  // Builds the fine patch for one tile of map quads.
  build(tx, ty) {
    const t = this.t,
      n = t.size,
      P = t.paint,
      D = t.dig,
      h = t.heights,
      S = DIG.sub,
      c = D.cell;
    if (!P) return;
    const lay = P.geo.getAttribute('layers'),
      norm = (i, out) => {
        const x = i % n,
          y = (i / n) | 0,
          l = h[y * n + Math.max(0, x - 1)],
          r = h[y * n + Math.min(n - 1, x + 1)],
          d = h[Math.max(0, y - 1) * n + x],
          u = h[Math.min(n - 1, y + 1) * n + x];
        out[0] = (l - r) / (2 * CELL);
        out[1] = (d - u) / (2 * CELL);
        return out;
      };
    const quads = [];
    for (let qy = ty * DIG.tile; qy < Math.min(n - 1, (ty + 1) * DIG.tile); qy++)
      for (let qx = tx * DIG.tile; qx < Math.min(n - 1, (tx + 1) * DIG.tile); qx++) {
        const q = (qy * (n - 1) + qx) * 2;
        if (P.triAt[q] >= 0) quads.push([qx, qy, P.triAt[q]]);
      }
    const per = (S + 1) * (S + 1),
      pos = new Float32Array(quads.length * per * 3),
      nor = new Float32Array(quads.length * per * 3),
      lyr = new Float32Array(quads.length * per * 4),
      cor = new Float32Array(quads.length * per * 2),
      shd = new Float32Array(quads.length * per),
      idx = new Uint16Array(quads.length * S * S * 6);
    const na = [0, 0],
      nb = [0, 0],
      nc = [0, 0],
      nd = [0, 0];
    let v = 0,
      e = 0;
    for (const [qx, qy, v0] of quads) {
      const a = qy * n + qx,
        b = a + 1,
        cc = a + n,
        d = cc + 1,
        ha = h[a],
        hb = h[b],
        hc = h[cc],
        hd = h[d],
        sa = t.shade[a] / 254,
        sb = t.shade[b] / 254,
        sc = t.shade[cc] / 254,
        sd = t.shade[d] / 254,
        L0 = lay.getX(v0),
        L1 = lay.getY(v0),
        L2 = lay.getZ(v0),
        L3 = lay.getW(v0);
      norm(a, na);
      norm(b, nb);
      norm(cc, nc);
      norm(d, nd);
      const base = v;
      for (let j = 0; j <= S; j++)
        for (let i = 0; i <= S; i++) {
          const fx = i / S,
            fy = j / S,
            gi = qx * S + i,
            gj = qy * S + j,
            // the same split as the ground's triangles, so patch edges meet the ground exactly
            z0 = fx >= fy ? ha + (hb - ha) * fx + (hd - hb) * fy : ha + (hd - hc) * fx + (hc - ha) * fy,
            dg = D.a[gj * D.m + gi],
            bl = (p, q, r, s) => (p * (1 - fx) + q * fx) * (1 - fy) + (r * (1 - fx) + s * fx) * fy,
            sx = bl(na[0], nb[0], nc[0], nd[0]) - (digNode(D, gi + 1, gj) - digNode(D, gi - 1, gj)) / (2 * c),
            sy = bl(na[1], nb[1], nc[1], nd[1]) - (digNode(D, gi, gj + 1) - digNode(D, gi, gj - 1)) / (2 * c),
            len = Math.hypot(sx, sy, 1),
            o = v * 3;
          pos[o] = (qx + fx) * CELL;
          pos[o + 1] = (qy + fy) * CELL;
          pos[o + 2] = z0 + dg;
          nor[o] = sx / len;
          nor[o + 1] = sy / len;
          nor[o + 2] = 1 / len;
          lyr[v * 4] = L0;
          lyr[v * 4 + 1] = L1;
          lyr[v * 4 + 2] = L2;
          lyr[v * 4 + 3] = L3;
          cor[v * 2] = fx;
          cor[v * 2 + 1] = fy;
          shd[v] = Math.min(1, bl(sa, sb, sc, sd)) * (1 - DIG.scorch * Math.min(1, Math.max(0, -dg) / 6));
          v++;
        }
      for (let j = 0; j < S; j++)
        for (let i = 0; i < S; i++) {
          const p00 = base + j * (S + 1) + i,
            p10 = p00 + 1,
            p01 = p00 + S + 1,
            p11 = p01 + 1;
          idx.set([p00, p10, p11, p00, p11, p01], e);
          e += 6;
        }
    }
    const key = ty * this.tw + tx,
      old = this.meshes.get(key);
    if (old) {
      old.geometry.dispose();
      old.parent?.remove(old);
      this.meshes.delete(key);
    }
    this.dug[key] = 1;
    this.sinkBase([[tx, ty]], n);
    if (!quads.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('layers', new THREE.BufferAttribute(lyr, 4));
    geo.setAttribute('corner', new THREE.BufferAttribute(cor, 2));
    geo.setAttribute('shade', new THREE.BufferAttribute(shd, 1));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.ground.material);
    mesh.matrixAutoUpdate = false;
    mesh.userData.crater = true;
    this.ground.add(mesh);
    this.meshes.set(key, mesh);
  }

  dispose() {
    for (const m of this.meshes.values()) {
      m.geometry.dispose();
      m.parent?.remove(m);
    }
    this.meshes.clear();
  }
}
