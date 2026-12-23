// First-person 3D cockpit interior rig for the Starfighter modes: our own cockpits, built here from each class's design
// (sfcockpitvariants.js, sfcockpitthemes.js), with live screens and targeting scopes (sfcockpitscopes.js).

import { ALT_FIRE } from './sfaltfire.js';
import * as THREE from '../../vendor/three/build/three.module.js';
import { ionLeft, shieldsJammed } from './sfion.js';
import { cockpitFor } from './sfcockpitvariants.js';
import { SCOPES, SCOPE_SIZE, drawScope, scopeSolution } from './sfcockpitscopes.js';
import { THEMES, buildTheme, paintWall } from './sfcockpitthemes.js';
import { displayName } from './sfnotices.js';
import { drawFit, drawRow } from './hudtext.js';

// --- Clean Watertight Procedural Cockpit Geometry & Baked Lighting Helpers ---

function applyBoxProjectedUVs(geo, scale = 1.6) {
  const pos = geo.getAttribute('position');
  let norm = geo.getAttribute('normal');
  if (!norm) {
    geo.computeVertexNormals();
    norm = geo.getAttribute('normal');
  }
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i)), ny = Math.abs(norm.getY(i)), nz = Math.abs(norm.getZ(i));
    let u, v;
    if (ny >= nx && ny >= nz) {
      u = x * scale;
      v = z * scale;
    } else if (nx >= ny && nx >= nz) {
      u = z * scale;
      v = y * scale;
    } else {
      u = x * scale;
      v = y * scale;
    }
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = v;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

// Bake directional + hemisphere + MFD screen bounce + subtle AO into vertex colors
// so MeshBasicMaterial renders with rich 3D volume identically in WebGL and WebGPU.
function bakeCockpitLighting(geo, opts = {}) {
  const mfdCol = opts.mfdColor || [0.22, 0.52, 0.72];
  const mfdStrength = opts.mfdStrength ?? 0.32;
  const ambient = opts.ambient ?? 0.34;
  const keyStrength = opts.keyStrength ?? 0.62;
  const isExterior = !!opts.exterior;

  let norm = geo.getAttribute('normal');
  if (!norm) {
    geo.computeVertexNormals();
    norm = geo.getAttribute('normal');
  }
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);

  // Key starlight from upper-front-left, rim from upper-right
  const kx = -0.22, ky = 0.84, kz = -0.49;
  const rx = 0.58, ry = 0.62, rz = 0.52;

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const nx = norm.getX(i), ny = norm.getY(i), nz = norm.getZ(i);

    const ndl = Math.max(0, nx * kx + ny * ky + nz * kz);
    const ndr = Math.max(0, nx * rx + ny * ry + nz * rz);
    // Hemisphere fill (cooler top, darker bottom)
    const hemi = 0.5 + 0.5 * ny;

    // Subtle interior ambient occlusion: darker deep in floor/corners, lighter near canopy opening
    let ao = 1.0;
    if (!isExterior) {
      const yFade = Math.max(0.58, Math.min(1.08, 0.82 + py * 0.42));
      const rDist = Math.hypot(px, py);
      const cornerAo = Math.max(0.68, Math.min(1.05, 1.08 - rDist * 0.32));
      ao = yFade * cornerAo;
    }

    let r = (ambient * (0.68 + 0.32 * hemi) + ndl * keyStrength + ndr * 0.16) * ao;
    let g = (ambient * (0.72 + 0.28 * hemi) + ndl * keyStrength + ndr * 0.17) * ao;
    let b = (ambient * (0.80 + 0.20 * hemi) + ndl * keyStrength * 1.04 + ndr * 0.20) * ao;

    // Soft MFD screen bounce glow onto nearby interior surfaces
    if (!isExterior && mfdStrength > 0) {
      const dx = 0 - px, dy = -0.156 - py, dz = -0.52 - pz;
      const d2 = dx * dx + dy * dy + dz * dz + 0.04;
      const invD = 1 / Math.sqrt(d2);
      const facing = Math.max(0.15, (nx * dx + ny * dy + nz * dz) * invD);
      const atten = (mfdStrength * facing) / (1 + d2 * 5.2);
      r += mfdCol[0] * atten;
      g += mfdCol[1] * atten;
      b += mfdCol[2] * atten;
    }

    colors[i * 3] = Math.min(1.15, Math.max(0.12, r));
    colors[i * 3 + 1] = Math.min(1.15, Math.max(0.12, g));
    colors[i * 3 + 2] = Math.min(1.15, Math.max(0.12, b));
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

// Single watertight mitered beveled 3D polygon ring (zero overlapping corner boxes.)
function createExtrudedFrameGeo(outerPts, innerPts, depth = 0.055, bevel = 0.008) {
  const shape = new THREE.Shape();
  outerPts.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();

  const hole = new THREE.Path();
  innerPts.forEach(([x, y], i) => (i === 0 ? hole.moveTo(x, y) : hole.lineTo(x, y)));
  hole.closePath();
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 1
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return applyBoxProjectedUVs(geo, 1.8);
}

// Watertight mitered 3D beam swept along an arbitrary 3D polyline (zero overlapping joints.)
function createSweptBeamGeo(pts, halfW, halfH, closed = false) {
  const vecs = pts.map(p => new THREE.Vector3(p[0], p[1], p[2]));
  const n = vecs.length;
  const profile = [
    [-halfW, -halfH],
    [halfW, -halfH],
    [halfW, halfH],
    [-halfW, halfH]
  ];
  const pLen = profile.length;
  const rings = [];

  for (let i = 0; i < n; i++) {
    const prev = vecs[(i - 1 + n) % n];
    const curr = vecs[i];
    const next = vecs[(i + 1) % n];
    let tPrev = curr.clone().sub(prev);
    let tNext = next.clone().sub(curr);
    let tangent;
    if (!closed && i === 0) {
      tangent = tNext.normalize();
    } else if (!closed && i === n - 1) {
      tangent = tPrev.normalize();
    } else {
      tPrev.normalize();
      tNext.normalize();
      tangent = tPrev.clone().add(tNext);
      if (tangent.lengthSq() < 1e-6) tangent = tNext.clone();
      else tangent.normalize();
    }
    // Build stable orthonormal frame relative to radial-from-cockpit-center vector
    const radial = curr.clone().normalize();
    if (Math.abs(radial.dot(tangent)) > 0.96) radial.set(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(tangent, radial).normalize();
    const up = new THREE.Vector3().crossVectors(side, tangent).normalize();

    // Mild miter compensation at bends so beam cross-section never pinches
    let miterScale = 1.0;
    if ((closed || (i > 0 && i < n - 1)) && tPrev.lengthSq() > 0 && tNext.lengthSq() > 0) {
      const cosHalf = Math.max(0.55, tangent.dot(tNext));
      miterScale = Math.min(1.45, 1 / cosHalf);
    }

    const ring = [];
    for (const [u, v] of profile) {
      const p = curr.clone()
        .addScaledVector(side, u * miterScale)
        .addScaledVector(up, v);
      ring.push(p);
    }
    rings.push(ring);
  }

  const positions = [];
  const uvs = [];
  const segCount = closed ? n : n - 1;
  let distAcc = 0;

  for (let s = 0; s < segCount; s++) {
    const r0 = rings[s];
    const r1 = rings[(s + 1) % n];
    const segDist = vecs[(s + 1) % n].distanceTo(vecs[s]);
    const v0 = distAcc * 2.2;
    const v1 = (distAcc + segDist) * 2.2;
    distAcc += segDist;

    for (let k = 0; k < pLen; k++) {
      const kn = (k + 1) % pLen;
      const a = r0[k], b = r0[kn], c = r1[kn], d = r1[k];
      const u0 = k * 0.25, u1 = (k + 1) * 0.25;
      // Two crisp flat-shaded triangles per quad face
      positions.push(
        a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z,
        a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z
      );
      uvs.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    }
  }

  // Cap open ends cleanly
  if (!closed && n >= 2) {
    const capQuad = (r, flip) => {
      const [a, b, c, d] = r;
      if (flip) {
        positions.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z, a.x, a.y, a.z, d.x, d.y, d.z, c.x, c.y, c.z);
      } else {
        positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
      }
      uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    };
    capQuad(rings[0], true);
    capQuad(rings[n - 1], false);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

// Watertight lofted cockpit tub / hull shell from ordered cross-section rings
function createLoftedShellGeo(rings, closedLoop = false, flipWinding = false) {
  const positions = [];
  const uvs = [];
  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    const m = r0.length;
    const segs = closedLoop ? m : m - 1;
    const v0 = i / Math.max(1, rings.length - 1);
    const v1 = (i + 1) / Math.max(1, rings.length - 1);
    for (let j = 0; j < segs; j++) {
      const jn = (j + 1) % m;
      const a = r0[j], b = r0[jn], c = r1[jn], d = r1[j];
      const u0 = j / segs, u1 = (j + 1) / segs;
      if (flipWinding) {
        positions.push(
          a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2],
          a[0], a[1], a[2], d[0], d[1], d[2], c[0], c[1], c[2]
        );
        uvs.push(u0, v0, u1, v1, u1, v0, u0, v0, u0, v1, u1, v1);
      } else {
        positions.push(
          a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2],
          a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]
        );
        uvs.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function makeRegularPoly(sides, rx, ry, cx = 0, cy = 0, angleOffset = 0) {
  const pts = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + angleOffset;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
}

// Watertight tapered 3D wing / pylon slab connecting fuselage root to wingtip (zero floating parts.)
function createTaperedWingGeo(rootFwd, rootAft, tipAft, tipFwd, thick = 0.045) {
  const v0 = new THREE.Vector3(...rootFwd);
  const v1 = new THREE.Vector3(...rootAft);
  const v2 = new THREE.Vector3(...tipAft);
  const v3 = new THREE.Vector3(...tipFwd);
  const e1 = v1.clone().sub(v0);
  const e2 = v3.clone().sub(v0);
  const n = new THREE.Vector3().crossVectors(e1, e2).normalize();
  if (n.lengthSq() < 1e-6) n.set(0, 1, 0);
  const h = n.multiplyScalar(thick * 0.5);

  const t = [v0.clone().add(h), v1.clone().add(h), v2.clone().add(h), v3.clone().add(h)];
  const b = [v0.clone().sub(h), v1.clone().sub(h), v2.clone().sub(h), v3.clone().sub(h)];

  const pos = [];
  const pushQuad = (a, bq, c, d) => {
    pos.push(
      a.x, a.y, a.z, bq.x, bq.y, bq.z, c.x, c.y, c.z,
      a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z
    );
  };
  // Top face, bottom face, and 4 edge sides
  pushQuad(t[0], t[1], t[2], t[3]);
  pushQuad(b[0], b[3], b[2], b[1]);
  pushQuad(t[0], t[3], b[3], b[0]); // leading edge
  pushQuad(t[2], t[1], b[1], b[2]); // trailing edge
  pushQuad(t[3], t[2], b[2], b[3]); // wingtip cap
  pushQuad(t[1], t[0], b[0], b[1]); // root cap

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return applyBoxProjectedUVs(geo, 1.4);
}

export class CockpitView {
  constructor() {
    this.root = new THREE.Group();
    this.root.visible = false;
    this.root.renderOrder = 10;

    this.interior = new THREE.Group();
    this.procedural = new THREE.Group();
    this.interior.add(this.procedural);
    this.root.add(this.interior);

    this.swayX = 0;
    this.swayY = 0;
    this.swayZ = 0;
    this.swayRoll = 0;
    this.mfdTimer = 0.125;
    this.mfdCanvas = null;
    this.mfdCtx = null;
    this.mfdTex = null;
    this.mfdMesh = null;
    this.scopes = []; // the targeting computers' screens: { tex, ctx, style }
    this.scopeTimer = 0;
    this.built = false;
    this.camera = null;
    this.procedural.visible = true;
  }

  disposeGroup(grp) {
    if (!grp) return;
    grp.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        if (m.map) m.map.dispose();
        if (m.emissiveMap) m.emissiveMap.dispose();
        m.dispose();
      }
    });
    grp.clear();
  }

  destroy() {
    this.disposeGroup(this.procedural);
    if (this.mfdMesh) {
      this.mfdMesh.geometry?.dispose();
      this.mfdMesh.material?.dispose();
      this.mfdMesh = null;
    }
    this.scopes = [];
    this.mfdTex?.dispose();
    this.mfdTex = null;
    this.mfdCanvas = null;
    this.mfdCtx = null;
    this.root.parent?.remove(this.root);
    this.built = false;
  }

  prewarm(shipType = '') {
    this.buildProceduralCockpit(shipType);
  }

  initMfdScreens() {
    if (this.mfdMesh || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    const cv = document.createElement('canvas');
    cv.width = 768;
    cv.height = 216;
    this.mfdCanvas = cv;
    this.mfdCtx = cv.getContext('2d');
    const tex = new THREE.CanvasTexture(cv);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.colorSpace = THREE.NoColorSpace;
    this.mfdTex = tex;
    const geo = new THREE.PlaneGeometry(0.46, 0.126);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthTest: true
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, -0.156, -0.545);
    mesh.rotation.set(-0.11, 0, 0);
    mesh.renderOrder = 12;
    mesh.frustumCulled = false;
    this.mfdMesh = mesh;
    this.interior.add(mesh);
  }

  // A targeting computer's screen, which update() draws.
  makeScope(style) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const cv = document.createElement('canvas');
    cv.width = cv.height = SCOPE_SIZE;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    const tex = new THREE.CanvasTexture(cv);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    drawScope(ctx, style, null);
    this.scopes.push({ tex, ctx, style });
    return tex;
  }

  drawMfdScreens(state) {
    const g = this.mfdCtx;
    if (!g || !this.mfdTex) return;
    const W = this.mfdCanvas.width;
    const H = this.mfdCanvas.height;
    g.clearRect(0, 0, W, H);

    const drawSegs = (x, y, w, h, frac, col, n = 10) => {
      const f = Math.max(0, Math.min(1, frac));
      const gap = 3;
      const sw = (w - gap * (n - 1)) / n;
      for (let i = 0; i < n; i++) {
        const sx = x + i * (sw + gap);
        const fill = Math.max(0, Math.min(1, f * n - i));
        g.fillStyle = 'rgba(255,255,255,0.09)';
        g.fillRect(sx, y, sw, h);
        if (fill > 0) {
          g.fillStyle = col;
          g.fillRect(sx, y, sw * fill, h);
        }
      }
    };

    // 3 Empire at War olive-bronze / obsidian CRT MFD bays with brushed brass bevels
    const MFD_FONT = "'EmpireAtWar-Medium', 'EmpireAtWar', Consolas, monospace";
    const bays = [
      { x: 6, w: 238, title: 'TACTICAL SENSORS', col: '#9ef2b4' },
      { x: 256, w: 256, title: 'TARGETING COMP', col: '#ffe285' },
      { x: 524, w: 238, title: 'SHIP SYSTEMS', col: '#8ad8ff' }
    ];
    for (const b of bays) {
      // Recessed obsidian CRT well
      g.fillStyle = 'rgba(10, 10, 7, 0.96)';
      g.fillRect(b.x, 4, b.w, H - 8);
      // Subtle warm amber-olive CRT scanlines
      g.fillStyle = 'rgba(216, 186, 86, 0.032)';
      for (let sy = 8; sy < H - 8; sy += 6) g.fillRect(b.x + 2, sy, b.w - 4, 2);
      // EaW brass bevel frame (bright top/left, dark bottom/right)
      g.strokeStyle = '#9c8236';
      g.lineWidth = 2;
      g.strokeRect(b.x + 1, 5, b.w - 2, H - 10);
      // Highlight corner brackets
      g.strokeStyle = '#ffe07a';
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(b.x + 1, 18);
      g.lineTo(b.x + 1, 5);
      g.lineTo(b.x + 18, 5);
      g.moveTo(b.x + b.w - 18, H - 5);
      g.lineTo(b.x + b.w - 1, H - 5);
      g.lineTo(b.x + b.w - 1, H - 18);
      g.stroke();
      // Brushed olive-bronze header bar
      const hGrad = g.createLinearGradient(0, 7, 0, 31);
      hGrad.addColorStop(0, 'rgba(92, 76, 26, 0.92)');
      hGrad.addColorStop(1, 'rgba(34, 28, 11, 0.95)');
      g.fillStyle = hGrad;
      g.fillRect(b.x + 3, 7, b.w - 6, 24);
      g.fillStyle = '#000000';
      g.font = `bold 13.5px ${MFD_FONT}`;
      g.fillText(b.title, b.x + 13, 25);
      g.fillStyle = b.col;
      g.fillText(b.title, b.x + 12, 24);
    }

    const fighter = state?.fighter;
    const inHyperspace = !!(fighter && fighter.hyper);
    const target = inHyperspace ? null : state?.target;
    const world = state?.world;

    // --- LEFT MFD: Live 360° Nose-Up Sensor Scope ---
    const cx = 125,
      cy = 120,
      rad = 78;
    g.fillStyle = 'rgba(72, 210, 128, 0.08)';
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, rad, -Math.PI * 0.5 - 0.45, -Math.PI * 0.5 + 0.45);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(216, 186, 86, 0.4)';
    g.lineWidth = 1.6;
    for (const r of [rad, rad * 0.55]) {
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.stroke();
    }
    g.strokeStyle = 'rgba(168, 140, 56, 0.34)';
    g.beginPath();
    g.moveTo(cx - rad, cy);
    g.lineTo(cx + rad, cy);
    g.moveTo(cx, cy - rad);
    g.lineTo(cx, cy + rad);
    g.stroke();

    if (!inHyperspace && fighter && world?.units) {
      const ch = Math.cos(fighter.heading || 0);
      const sh = Math.sin(fighter.heading || 0);
      const range = 2200;
      for (const u of world.units) {
        if (u.dead || u === fighter || u.player?.id < 0) continue;
        const isEnemy = u.player?.team !== fighter.player?.team;
        if (isEnemy && world.viewerSees && !world.viewerSees(u)) continue;
        const dx = u.x - fighter.x;
        const dy = u.y - fighter.y;
        const dist = Math.hypot(dx, dy);
        if (dist > range) continue;
        const fwd = dx * ch + dy * sh;
        const right = dx * sh - dy * ch;
        const sx = cx + (right / range) * (rad - 6);
        const sy = cy - (fwd / range) * (rad - 6);
        const isLocked = target && (u === target || u.squad === target);
        g.fillStyle = isLocked ? '#ffe07a' : isEnemy ? '#ff5544' : '#5ef29a';
        const sz = u.isFighter ? 5 : 7.5;
        g.fillRect(sx - sz * 0.5, sy - sz * 0.5, sz, sz);
        if (isLocked) {
          g.strokeStyle = '#ffe07a';
          g.lineWidth = 2;
          g.strokeRect(sx - 7, sy - 7, 14, 14);
        }
      }
    }
    g.fillStyle = '#fff5d6';
    g.beginPath();
    g.moveTo(cx, cy - 8);
    g.lineTo(cx - 6, cy + 6);
    g.lineTo(cx + 6, cy + 6);
    g.closePath();
    g.fill();

    // --- CENTER MFD: Targeting Computer ---
    if (target && !target.dead) {
      g.fillStyle = '#fff2d1';
      drawFit(g, displayName(target.type), 268, 56, 230, 15, MFD_FONT, { min: 0.65 });
      const dist = fighter ? Math.round(Math.hypot(target.x - fighter.x, target.y - fighter.y, (target.z || 0) - (fighter.z || 0))) : 0;
      g.fillStyle = '#e6d39c';
      g.font = `bold 13.5px ${MFD_FONT}`;
      g.fillText(`DIST ${dist}m`, 268, 78);

      const tSh = target.maxShield > 0 ? Math.max(0, Math.min(1, (target.shield || 0) / target.maxShield)) : 0;
      const tHp = target.maxHealth > 0 ? Math.max(0, Math.min(1, (target.health || 0) / target.maxHealth)) : 1;
      g.fillStyle = '#7adfff';
      g.font = `bold 11.5px ${MFD_FONT}`;
      g.fillText('SHD', 268, 102);
      drawSegs(304, 91, 194, 13, tSh, '#3cb8ff', 10);
      g.fillStyle = '#ff9886';
      g.fillText('HUL', 268, 123);
      drawSegs(304, 112, 194, 13, tHp, '#ff5a47', 10);

      const isMsl = state?.ordnanceKind === 'missile';
      const lockFrac = isMsl ? 0 : Math.max(0, Math.min(1, (state?.torpedoLock || 0) / 2.0));
      g.fillStyle = 'rgba(216, 186, 86, 0.14)';
      g.fillRect(268, 138, 230, 16);
      if (isMsl) {
        const mslReady = (state?.torpAmmo ?? 0) > 0 && !((state?.torpReload || 0) > 0.05);
        g.fillStyle = mslReady ? '#f2c96b' : 'rgba(255,107,87,0.45)';
        g.fillRect(268, 138, mslReady ? 230 : 0, 16);
      } else {
        g.fillStyle = lockFrac >= 1 ? '#ff4438' : '#f2c96b';
        g.fillRect(268, 138, 230 * lockFrac, 16);
      }
      g.fillStyle = lockFrac >= 1 ? '#ff7c72' : '#ffe07a';
      g.font = `bold 12.5px ${MFD_FONT}`;
      const torpReload = state?.torpReload || 0;
      const torpLabel = isMsl
        ? (state?.torpAmmo ?? 0) <= 0
          ? state?.sfMode?.canRearm === false
            ? 'NO MISSILES'
            : 'NO MISSILES (HANGAR)'
          : torpReload > 0.05
            ? `RELOAD ${torpReload.toFixed(1)}s`
            : 'MISSILE READY'
        : torpReload > 0.05
          ? `RELOAD ${torpReload.toFixed(1)}s`
          : lockFrac >= 1
            ? 'TORPEDO LOCKED'
            : lockFrac > 0
              ? 'LOCKING...'
              : (state?.torpAmmo ?? 0) > 0
                ? dist > 1850 + (target.hitRadius || 0)
                  ? 'OUT OF TORPEDO RANGE'
                  : 'TORPEDO STANDBY'
                : '';
      drawFit(g, torpLabel, 268, 173, 230, 12.5, MFD_FONT);
    } else {
      g.fillStyle = 'rgba(242, 201, 107, 0.72)';
      g.font = `bold 15px ${MFD_FONT}`;
      g.fillText('NO TARGET', 332, 110);
    }
    const hasSFoils = state?.hasSFoils !== false;
    const sFoilsOpen = !hasSFoils || state?.sFoils !== false;
    g.fillStyle = sFoilsOpen ? 'rgba(28, 68, 32, 0.78)' : 'rgba(92, 62, 16, 0.8)';
    g.fillRect(268, 184, 230, 22);
    g.strokeStyle = sFoilsOpen ? '#5ee06e' : '#d8ba56';
    g.lineWidth = 1;
    g.strokeRect(268.5, 184.5, 229, 21);
    g.fillStyle = sFoilsOpen ? '#9ef5aa' : '#ffe07a';
    g.font = `bold 12px ${MFD_FONT}`;
    const ion = fighter?.world?.starfighterMode ? ionLeft(fighter) : 0;
    if (ion > 0) g.fillStyle = '#7cc8ff';
    const statusLine = ion > 0
      ? `ION HIT: ${Math.ceil(ion)}s`
      : hasSFoils
      ? sFoilsOpen
        ? 'S-FOILS: ATTACK'
        : 'S-FOILS: CRUISE'
      : state?.hasAutoTurret
        ? 'ION TURRET: ACTIVE'
        : 'WEAPONS: ONLINE';
    drawFit(g, statusLine, 276, 199, 214, 12, MFD_FONT);

    // --- RIGHT MFD: Ship Systems ---
    const shJammed = shieldsJammed(fighter);
    const shF = fighter && fighter.maxShield > 0 ? (shJammed ? 0 : Math.max(0, Math.min(1, (fighter.shield || 0) / fighter.maxShield))) : 0;
    const hpF = fighter && fighter.maxHealth > 0 ? Math.max(0, Math.min(1, (fighter.health || 0) / fighter.maxHealth)) : 1;
    const abF = Math.max(0, Math.min(1, state?.afterburner ?? 1));
    g.font = `bold 11.5px ${MFD_FONT}`;
    if (shJammed) {
      g.fillStyle = '#ffb347';
      g.fillText('SHD', 536, 54);
      // (the words stand in for the bar: over it they could not be read)
      g.fillStyle = '#ffd27a';
      drawFit(g, 'ION INTERFERENCE', 574, 54, 172, 11.5, MFD_FONT);
      g.font = `bold 11.5px ${MFD_FONT}`;
    } else {
      g.fillStyle = '#7adfff';
      g.fillText('SHD', 536, 54);
      drawSegs(572, 43, 176, 12, shF, '#3cb8ff', 10);
    }
    g.fillStyle = '#8ef5a8';
    g.fillText('HUL', 536, 73);
    drawSegs(572, 62, 176, 12, hpF, hpF < 0.3 ? '#ff5a47' : '#5ee06e', 10);
    g.fillStyle = '#f2c96b';
    g.fillText('BST', 536, 92);
    drawSegs(572, 81, 176, 12, abF, '#f2b846', 10);

    // Speed, on a scale to the fastest the craft can cruise: up to full throttle in the panel's colour, cruising past it
    // in blue, with a mark at full throttle. Then the heat of the guns, orange near overheating, red while they cannot
    // fire. (Outside the Starfighter modes, speed and throttle as figures.)
    const top = state?.speedTop || 0;
    if (top > 0) {
      const most = Math.max(top, state.cruiseTop || 0) * 1.04,
        spd = Math.max(0, fighter?.speed || 0),
        cruising = spd > top * 1.01;
      g.fillStyle = cruising ? '#6bd6ff' : '#f2e6c2';
      g.fillText('SPD', 536, 109);
      drawSegs(572, 98, 176, 12, spd / most, '#6bd6ff', 10);
      drawSegs(572, 98, 176, 12, Math.min(spd, top) / most, '#e6d39c', 10);
      const mx = 572 + (176 * top) / most;
      g.fillStyle = '#fff3d0';
      g.fillRect(mx - 1, 95, 2, 18);
      const heat = Math.max(0, Math.min(1, state.heat || 0));
      g.fillStyle = state.gunsLocked ? '#ff5a47' : '#f2c96b';
      // (a row higher than the rest's spacing would put it: the ordnance line below needs the room)
      g.fillText('GUN', 536, 125);
      drawSegs(572, 114, 176, 12, heat, state.gunsLocked ? '#ff5a47' : heat >= state.heatWarn ? '#ff9f1c' : '#f2c96b', 10);
    } else {
      const flightStats = [
        { text: `SPD ${Math.round(fighter?.speed || 0)}`, widest: 'SPD 000', color: '#f2e6c2' },
        { text: `THR ${Math.round((state?.throttle ?? 0.66) * 100)}%`, widest: 'THR 100%', color: '#f2e6c2' }
      ];
      drawRow(g, flightStats, 536, 120, 212, 14, MFD_FONT);
    }
    g.fillStyle = (state?.torpAmmo ?? 0) > 0 ? '#ffe07a' : '#ff6b57';
    g.font = `bold 13.5px ${MFD_FONT}`;
    const alt = ALT_FIRE[state?.altFire];
    if (alt) {
      const wait = Math.ceil(state.altWait || 0),
        charge = state.altCharge;
      g.fillStyle = charge != null ? (charge >= 1 ? '#ffe07a' : '#6bd6ff') : wait > 0 ? '#9dd4ee' : '#ffe07a';
      drawFit(g, charge != null ? `${alt.label}: ${Math.round(charge * 100)}%` : wait > 0 ? `${alt.label}: ${wait}s` : `${alt.label}: READY`, 536, 143, 212, 13.5, MFD_FONT);
    } else if (state?.canTorp || (state?.torpAmmo ?? 0) > 0) {
      const ordName = state?.ordnanceKind === 'missile' ? 'MISSILES' : 'TORPEDOES';
      const ammoVal = state?.torpAmmo ?? 0;
      drawFit(g, ammoVal > 0 ? `${ordName}: ${ammoVal}` : state?.sfMode && state.sfMode.canRearm !== false ? `${ordName}: 0 (HANGAR)` : `${ordName}: 0`, 536, 143, 212, 13.5, MFD_FONT);
    }
    const wModes = ['ENGAGE AT WILL', 'ATTACK MY TARGET', 'COVER ME', 'FORM UP'];
    const wOrd = state?.wingmanOrder || wModes[state?.wingmanMode || 0] || 'FORM UP';
    const wFrm = state?.wingmanFormation || 'DAGGERS';
    const wSpc = state?.wingmanSpacing || 'REGULAR';
    g.fillStyle = 'rgba(42, 35, 14, 0.78)';
    g.fillRect(536, 154, 212, 50);
    g.strokeStyle = '#8f7930';
    g.lineWidth = 1.2;
    g.strokeRect(536.5, 154.5, 211, 49);
    g.fillStyle = '#9ef5aa';
    g.font = `bold 12px ${MFD_FONT}`;
    drawFit(g, `WING: ${wOrd}`, 544, 173, 196, 12, MFD_FONT, { min: 0.7 });
    g.fillStyle = '#e6d39c';
    g.font = `bold 11.5px ${MFD_FONT}`;
    drawFit(g, `FORM: ${wFrm} (${wSpc})`, 544, 194, 196, 11.5, MFD_FONT, { min: 0.7 });

    this.mfdTex.needsUpdate = true;
  }

  static variantForShip(shipType = '') {
    return cockpitFor(shipType);
  }

  static makePanelTexture(kind, opts = {}) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const cv = document.createElement('canvas');
    cv.width = opts.w || 512;
    cv.height = opts.h || 512;
    const g = cv.getContext('2d');
    if (!g) return null;
    const W = cv.width, H = cv.height;

    if (kind === 'metal' || kind === 'trim' || kind === 'cowl') {
      const base = opts.base || '#242b35';
      const dark = opts.dark || '#12161d';
      const hi = opts.hi || '#3b4656';
      const grad = g.createLinearGradient(0, 0, W * 0.85, H);
      grad.addColorStop(0, hi);
      grad.addColorStop(0.32, base);
      grad.addColorStop(0.84, dark);
      grad.addColorStop(1, '#090c11');
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);

      // Fine anisotropic brushed-metal grain
      g.fillStyle = 'rgba(255,255,255,0.025)';
      for (let y = 0; y < H; y += 2) g.fillRect(0, y, W, 1);
      g.fillStyle = 'rgba(0,0,0,0.08)';
      for (let y = 1; y < H; y += 5) g.fillRect(0, y, W, 1);

      // Subtle weathered grime & scuffing patches
      for (let i = 0; i < 28; i++) {
        const sx = ((i * 97) % (W - 60)) + 20;
        const sy = ((i * 61) % (H - 60)) + 20;
        const sr = 18 + (i % 5) * 14;
        const rg = g.createRadialGradient(sx, sy, 2, sx, sy, sr);
        rg.addColorStop(0, i % 2 === 0 ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.03)');
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = rg;
        g.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
      }

      // Crisp recessed panel seams with dual-edge bevel highlights
      g.strokeStyle = 'rgba(0,0,0,0.68)';
      g.lineWidth = 3;
      g.strokeRect(8, 8, W - 16, H - 16);
      g.beginPath();
      g.moveTo(8, H * 0.5);
      g.lineTo(W - 8, H * 0.5);
      g.moveTo(W * 0.5, 8);
      g.lineTo(W * 0.5, H - 8);
      g.stroke();

      g.strokeStyle = 'rgba(255,255,255,0.12)';
      g.lineWidth = 1.5;
      g.strokeRect(11, 11, W - 22, H - 22);
      g.beginPath();
      g.moveTo(11, H * 0.5 + 2.5);
      g.lineTo(W - 11, H * 0.5 + 2.5);
      g.moveTo(W * 0.5 + 2.5, 11);
      g.lineTo(W * 0.5 + 2.5, H - 11);
      g.stroke();

      // Flush latches near the panels' corners
      const latches = [
        [24, 24], [W - 24, 24], [24, H - 24], [W - 24, H - 24],
        [W * 0.5 - 18, 24], [W * 0.5 + 18, 24],
        [W * 0.5 - 18, H - 24], [W * 0.5 + 18, H - 24],
        [24, H * 0.5 - 18], [W - 24, H * 0.5 - 18],
        [24, H * 0.5 + 18], [W - 24, H * 0.5 + 18]
      ];
      for (const [lx, ly] of latches) {
        g.fillStyle = 'rgba(0,0,0,0.5)';
        g.fillRect(lx - 7, ly - 2, 14, 4);
        g.fillStyle = 'rgba(255,255,255,0.1)';
        g.fillRect(lx - 7, ly + 2, 14, 1);
      }
    } else if (kind === 'console') {
      // High-res 512x512 Star Wars cockpit switchboard & telemetry console
      const grad = g.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, opts.hi || '#202833');
      grad.addColorStop(0.5, opts.base || '#131820');
      grad.addColorStop(1, '#080b10');
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);

      g.strokeStyle = 'rgba(255,255,255,0.10)';
      g.lineWidth = 3;
      g.strokeRect(6, 6, W - 12, H - 12);

      const c1 = opts.led1 || '#4bc3f7';
      const c2 = opts.led2 || '#ffb347';
      const c3 = opts.led3 || '#5ef29a';

      // Top telemetry bar readout
      g.fillStyle = 'rgba(4, 10, 18, 0.92)';
      g.fillRect(22, 20, W - 44, 64);
      g.strokeStyle = 'rgba(255,255,255,0.14)';
      g.lineWidth = 2;
      g.strokeRect(22, 20, W - 44, 64);
      for (let i = 0; i < 14; i++) {
        const bx = 34 + i * 32;
        const bh = 16 + ((i * 17 + 7) % 30);
        g.fillStyle = i < 9 ? c1 : i < 12 ? c3 : c2;
        g.fillRect(bx, 74 - bh, 22, bh);
        g.fillStyle = 'rgba(255,255,255,0.28)';
        g.fillRect(bx, 74 - bh, 22, 4);
      }

      // 4 rows of recessed illuminated Star Wars rocker switches
      for (let row = 0; row < 4; row++) {
        const y = 104 + row * 96;
        g.fillStyle = 'rgba(5, 8, 13, 0.92)';
        g.fillRect(22, y, W - 44, 78);
        g.strokeStyle = 'rgba(255,255,255,0.12)';
        g.lineWidth = 2;
        g.strokeRect(22, y, W - 44, 78);
        for (let col = 0; col < 7; col++) {
          const x = 36 + col * 64;
          const lit = (row * 5 + col * 3) % 4 !== 0;
          g.fillStyle = '#181e28';
          g.fillRect(x, y + 12, 48, 54);
          g.strokeStyle = 'rgba(0,0,0,0.85)';
          g.lineWidth = 2;
          g.strokeRect(x, y + 12, 48, 54);
          if (lit) {
            const ledCol = (row + col) % 3 === 0 ? c1 : (row + col) % 3 === 1 ? c2 : c3;
            g.fillStyle = ledCol;
            g.fillRect(x + 8, y + 18, 32, 16);
            g.fillStyle = 'rgba(255,255,255,0.52)';
            g.fillRect(x + 12, y + 21, 24, 5);
          } else {
            g.fillStyle = 'rgba(255,255,255,0.06)';
            g.fillRect(x + 8, y + 18, 32, 16);
          }
          g.fillStyle = '#0d1118';
          g.fillRect(x + 10, y + 44, 28, 14);
        }
      }
    } else if (kind === 'bulkhead') {
      // Rear cockpit armored bulkhead with ribs, vents, and avionics modules
      const grad = g.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, opts.hi || '#2b3340');
      grad.addColorStop(0.55, opts.base || '#1a2029');
      grad.addColorStop(1, '#0b0e14');
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);

      // Horizontal armored ribbing & vent louvers
      for (let y = 32; y < H - 32; y += 44) {
        g.fillStyle = 'rgba(0,0,0,0.45)';
        g.fillRect(0, y, W, 14);
        g.fillStyle = 'rgba(255,255,255,0.07)';
        g.fillRect(0, y + 14, W, 3);
      }
    } else if (kind === 'seat') {
      // Ribbed flight cushion for the pilot's seat and headrest
      const grad = g.createLinearGradient(0, 0, W, 0);
      grad.addColorStop(0, '#12151a');
      grad.addColorStop(0.5, opts.base || '#232830');
      grad.addColorStop(1, '#12151a');
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
      for (let y = 20; y < H; y += 52) {
        g.fillStyle = 'rgba(0,0,0,0.55)';
        g.fillRect(16, y, W - 32, 8);
        g.fillStyle = 'rgba(255,255,255,0.06)';
        g.fillRect(16, y + 8, W - 32, 4);
      }
    } else if (kind === 'hull') {
      // Weathered starfighter exterior nose / wing plating with squadron stripe
      const grad = g.createLinearGradient(0, 0, W, 0);
      grad.addColorStop(0, opts.dark || '#4e5662');
      grad.addColorStop(0.5, opts.base || '#9ba5b3');
      grad.addColorStop(1, opts.dark || '#4e5662');
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
      if (opts.stripe) {
        g.fillStyle = opts.stripe;
        g.fillRect(W * 0.42, 0, W * 0.16, H);
        g.fillStyle = 'rgba(0,0,0,0.34)';
        g.fillRect(W * 0.42, 0, 3, H);
        g.fillRect(W * 0.58 - 3, 0, 3, H);
      }
      g.strokeStyle = 'rgba(0,0,0,0.42)';
      g.lineWidth = 3;
      for (let y = 48; y < H; y += 72) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(W, y);
        g.stroke();
      }
      g.fillStyle = 'rgba(14,18,24,0.16)';
      for (let i = 0; i < 24; i++) {
        const sx = ((i * 73) % (W - 36)) + 12;
        const sy = ((i * 53) % (H - 48)) + 12;
        g.fillRect(sx, sy, 22, 34);
      }
    } else if (kind === 'wall') {
      // (drawn at 512 and scaled up, so a canvas twice the size keeps the same look with sharper small parts)
      g.save();
      g.scale(W / 512, H / 512);
      paintWall(g, opts.texture, 512, 512, opts.colors, opts.accent);
      g.restore();
    } else if (kind === 'r2dome') {
      // Astromech R2 unit dome texture (weathered white/silver with royal blue panels & red eye)
      g.fillStyle = '#cfd6de';
      g.fillRect(0, 0, W, H);
      g.fillStyle = '#1f54a8';
      g.fillRect(0, H * 0.18, W, H * 0.12);
      for (let x = 24; x < W; x += 64) {
        g.fillRect(x, H * 0.40, 36, H * 0.28);
      }
      g.fillStyle = '#151922';
      g.fillRect(W * 0.44, H * 0.36, W * 0.12, H * 0.22);
      g.fillStyle = '#ff3828';
      g.beginPath();
      g.arc(W * 0.5, H * 0.47, 16, 0, Math.PI * 2);
      g.fill();
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  buildProceduralCockpit(shipType = '') {
    const variant = CockpitView.variantForShip(shipType);
    if (this.built && this.builtVariant === variant) return;
    if (this.built) this.disposeGroup(this.procedural);
    this.scopes = []; // (their textures went with the group)
    this.built = true;
    this.builtVariant = variant;

    const isImperial = variant.startsWith('tie_');
    const isTieBall = isImperial && variant !== 'tie_phantom';
    const isZann = variant.startsWith('zann_') || variant === 'slave1';
    const isIg2000 = variant === 'zann_ig2000';
    const isPhantom = variant === 'tie_phantom';
    // one of the styles the mods' craft are flown from (sfcockpitthemes.js)
    const theme = THEMES[variant] || null;
    const shades = ([base, dark, hi]) => ({ base, dark, hi });

    const mfdBounce = theme
      ? theme.glow
      : isPhantom
      ? [0.42, 0.34, 0.85]
      : isIg2000
        ? [0.76, 0.16, 0.16]
        : isImperial
          ? [0.22, 0.56, 0.36]
          : isZann
            ? [0.68, 0.44, 0.18]
            : [0.22, 0.50, 0.72];

    const mats = {};
    const getMat = (key, opts) => (mats[key] ||= new THREE.MeshBasicMaterial(opts));
    const addMesh = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, parent = this.procedural, lightOpts = null) => {
      if (mat.vertexColors && !geo.getAttribute('color')) {
        // Bake lighting in cockpit-space orientation so directional highlights match real 3D normals
        const baked = geo.index ? geo.toNonIndexed() : geo;
        if (baked !== geo) geo.dispose();
        const m4 = new THREE.Matrix4().compose(
          new THREE.Vector3(x, y, z),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
          new THREE.Vector3(1, 1, 1)
        );
        baked.applyMatrix4(m4);
        baked.computeVertexNormals();
        bakeCockpitLighting(baked, { mfdColor: mfdBounce, ...(lightOpts || {}) });
        const m = new THREE.Mesh(baked, mat);
        m.userData.exterior = !!lightOpts?.exterior;
        m.renderOrder = 10;
        m.frustumCulled = false;
        parent.add(m);
        return m;
      }
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.renderOrder = 10;
      m.frustumCulled = false;
      parent.add(m);
      return m;
    };

    // Ship- and faction-specific dark matte sRGB textures (vertexColors provides crisp 3D volume)
    const strutTex = CockpitView.makePanelTexture('metal', theme ? shades(theme.frame) : isPhantom
      ? { base: '#181c28', dark: '#0b0e16', hi: '#2f3750' }
      : isIg2000
        ? { base: '#343940', dark: '#171a1f', hi: '#5f6874' }
        : variant === 'tie_advanced'
          ? { base: '#1a1f29', dark: '#0c0f15', hi: '#30394a' }
          : isImperial
            ? { base: '#212834', dark: '#11151d', hi: '#364152' }
            : isZann
              ? { base: '#342920', dark: '#1a140f', hi: '#524132' }
              : { base: '#2a3340', dark: '#151a22', hi: '#445266' });
    const trimTex = CockpitView.makePanelTexture('trim', theme ? shades(theme.trim) : isPhantom
      ? { base: '#2f3854', dark: '#171c2b', hi: '#566494' }
      : isIg2000
        ? { base: '#626b76', dark: '#2d3238', hi: '#9aa6b5' }
        : variant === 'rebel_awing' || variant === 'rebel_vwing'
          ? { base: '#6b2826', dark: '#361312', hi: '#9e3e3b' }
          : variant === 'tie_advanced'
            ? { base: '#2c3342', dark: '#151922', hi: '#4c576e' }
            : isImperial
              ? { base: '#354052', dark: '#1c222d', hi: '#586880' }
              : isZann
                ? { base: '#6e5233', dark: '#362717', hi: '#9c774c' }
                : { base: '#49586b', dark: '#242c38', hi: '#70849c' });
    const cowlTex = CockpitView.makePanelTexture('cowl', theme ? shades(theme.dash) : isPhantom
      ? { base: '#131621', dark: '#080a10', hi: '#23293d' }
      : isIg2000
        ? { base: '#1c2026', dark: '#0c0e12', hi: '#323842' }
        : isImperial
          ? { base: '#181e27', dark: '#0c0f15', hi: '#2b3444' }
          : isZann
            ? { base: '#241c16', dark: '#100c09', hi: '#3c2f24' }
            : { base: '#1f2631', dark: '#0e1219', hi: '#333f50' });
    const consoleTex = CockpitView.makePanelTexture('console', theme
      ? { base: theme.console[0], hi: theme.console[1], led1: theme.lights[0], led2: theme.lights[1], led3: theme.lights[2] }
      : isPhantom
      ? { base: '#111421', hi: '#1e243a', led1: '#8672ff', led2: '#4cd6ff', led3: '#b08aff' }
      : isIg2000
        ? { base: '#161417', hi: '#282226', led1: '#ff3434', led2: '#ff7048', led3: '#d8e4f0' }
        : variant === 'tie_advanced'
          ? { base: '#14151c', hi: '#242632', led1: '#ff3838', led2: '#ffaa38', led3: '#68b8ff' }
          : variant === 'tie_defender'
            ? { base: '#121822', hi: '#243040', led1: '#70e4ff', led2: '#e8f6ff', led3: '#44e08a' }
            : variant === 'tie_bomber'
              ? { base: '#151920', hi: '#252c36', led1: '#ffaa38', led2: '#ff4f4f', led3: '#ffd258' }
              : isImperial
                ? { base: '#121720', hi: '#222b38', led1: '#44e08a', led2: '#ff4f4f', led3: '#68b8ff' }
                : isZann
                  ? { base: '#1a140f', hi: '#2e231a', led1: '#ffaa38', led2: '#ff6438', led3: '#72e89a' }
                  : { base: '#121923', hi: '#243040', led1: '#56dcff', led2: '#ffb347', led3: '#6ef29c' });
    const bulkheadLook = isPhantom
      ? { base: '#151926', hi: '#262e45', accent: '#7c6aff', warn: '#4cd6ff' }
      : isIg2000
        ? { base: '#1d2128', hi: '#313742', accent: '#ff3434', warn: '#ff8a48' }
        : isImperial
          ? { base: '#19202a', hi: '#2b3545', accent: variant === 'tie_defender' ? '#70e4ff' : variant === 'tie_advanced' ? '#ff3c3c' : '#44e08a', warn: variant === 'tie_bomber' ? '#ffaa38' : '#ff4f4f' }
          : isZann
            ? { base: '#241c16', hi: '#3c2f24', accent: '#ffaa38', warn: '#ff5d38' }
            : { base: '#1e2632', hi: '#323f52', accent: '#56dcff', warn: '#ffb347' };
    const bulkheadTex = theme
      ? CockpitView.makePanelTexture('wall', { w: 1024, h: 1024, texture: theme.texture, colors: theme.wall, accent: theme.texture === 'plates' || theme.texture === 'inlay' || theme.texture === 'unsc' ? theme.trim[theme.texture === 'inlay' ? 2 : 0] : theme.lights[0] })
      : CockpitView.makePanelTexture('bulkhead', bulkheadLook);
    const seatTex = CockpitView.makePanelTexture('seat', {
      base: theme ? theme.seat || '#1a1f27' : isImperial ? '#1a1f27' : isIg2000 ? '#2b3138' : isZann ? '#2a2018' : '#232933'
    });

    const strutMat = getMat('strut', { map: strutTex, color: 0xffffff, vertexColors: true });
    const trimMat = getMat('trim', { map: trimTex, color: 0xffffff, vertexColors: true });
    const cowlMat = getMat('cowl', { map: cowlTex, color: 0xffffff, vertexColors: true });
    const bulkheadMat = getMat('bulkhead', { map: bulkheadTex, color: 0xffffff, vertexColors: true });
    const seatMat = getMat('seat', { map: seatTex, color: 0xffffff, vertexColors: true });
    const consoleMat = getMat('console', { map: consoleTex, color: 0xffffff });
    const darkRecessMat = getMat('recess', { color: theme ? 0x0a0c10 : isImperial ? 0x090c11 : isZann ? 0x100c09 : 0x0a0e15 });
    const ledLMat = getMat('ledL', {
      color: theme ? theme.led[0] : isPhantom ? 0x8672ff : isIg2000 ? 0xff2e2e : variant === 'tie_advanced' ? 0xff3b3b : variant === 'tie_defender' ? 0x70e4ff : variant === 'tie_bomber' ? 0xffaa38 : variant === 'tie_interceptor' ? 0xff3b3b : isImperial ? 0x3ef08a : isZann ? 0xffa038 : 0x56dcff
    });
    const ledRMat = getMat('ledR', {
      color: theme ? theme.led[1] : isPhantom ? 0x4cd6ff : isIg2000 ? 0xff2e2e : variant === 'tie_advanced' ? 0xffaa38 : variant === 'tie_defender' ? 0xe8f6ff : variant === 'tie_bomber' ? 0xff5238 : isImperial ? 0xff4c4c : isZann ? 0xffcf54 : 0xffb347
    });

    // Mounts a targeting computer at a top corner of the dashboard, on an arm up from behind it: near enough to read,
    // clear of the dashboard's button strips and of the aim, and turned to the pilot. The view is narrow (about 46
    // degrees high), so anything much farther out than this is off the sides of a 16:10 screen. `side`: -1 left, 1 right. Its screen is live: the
    // cockpit's own in sfcockpitscopes.js (or with `pair` that one's second).
    const mountScope = ({ key, side = -1, shape = 'box', size = 0.108, pair = false }) => {
      const style = SCOPES[variant] || SCOPES.rebel_xwing;
      const scTex = this.makeScope((pair && style.pair) || style);
      const scMat = getMat(key, { map: scTex, color: 0xffffff });
      const x = side * 0.286,
        y = -0.03,
        z = -0.5,
        d = 0.06;
      const box = new THREE.Group();
      box.position.set(x, y, z);
      box.rotation.set(-0.06, -side * 0.48, 0, 'YXZ');
      this.procedural.add(box);
      // the arm, from the back of the housing down behind the dashboard
      addMesh(new THREE.CylinderGeometry(0.01, 0.014, 0.2, 10), strutMat, x + side * 0.03, y - 0.1, z - 0.085);
      addMesh(new THREE.BoxGeometry(0.036, 0.036, 0.05), trimMat, 0, 0, -d - 0.02, 0, 0, 0, box);
      if (shape === 'cyl') {
        const r = size * 0.5;
        addMesh(new THREE.CylinderGeometry(r, r * 0.9, d, 28).rotateX(Math.PI / 2), cowlMat, 0, 0, -d * 0.5, 0, 0, 0, box).userData.screen = true;
        addMesh(new THREE.RingGeometry(r * 0.88, r, 28), trimMat, 0, 0, 0.001, 0, 0, 0, box);
        addMesh(new THREE.CircleGeometry(r * 0.88, 28), scMat, 0, 0, 0.002, 0, 0, 0, box);
      } else {
        addMesh(new THREE.BoxGeometry(size, size, d), cowlMat, 0, 0, -d * 0.5, 0, 0, 0, box).userData.screen = true;
        // a hood over the screen
        addMesh(new THREE.BoxGeometry(size + 0.008, 0.008, 0.045), trimMat, 0, size * 0.5, 0.012, 0, 0, 0, box);
        addMesh(new THREE.PlaneGeometry(size * 0.9, size * 0.9), scMat, 0, 0, 0.002, 0, 0, 0, box);
      }
    };

    // =========================================================================
    // 1. SHARED 360° PILOT SEAT (cleanly behind z = +0.32 for great rear free-look)
    // =========================================================================
    // (none in a droid's socket)
    if (!theme || theme.seat) {
      addMesh(new THREE.BoxGeometry(0.40, 0.50, 0.065), seatMat, 0, -0.28, 0.36, -0.12, 0, 0);
      addMesh(new THREE.BoxGeometry(0.20, 0.14, 0.055), seatMat, 0, 0.03, 0.38, -0.06, 0, 0);
      addMesh(new THREE.BoxGeometry(0.06, 0.44, 0.085), seatMat, -0.21, -0.25, 0.34, -0.12, 0.22, 0);
      addMesh(new THREE.BoxGeometry(0.06, 0.44, 0.085), seatMat, 0.21, -0.25, 0.34, -0.12, -0.22, 0);
      addMesh(new THREE.BoxGeometry(0.44, 0.54, 0.028), cowlMat, 0, -0.26, 0.415, -0.12, 0, 0);
      addMesh(new THREE.BoxGeometry(0.12, 0.12, 0.028), trimMat, 0, 0.03, 0.422, -0.06, 0, 0);
    }

    // =========================================================================
    // 2. CLEAN ZERO-OVERLAP RECESSED MFD BAY & GLARE-SHIELD DASHBOARD
    // =========================================================================
    const mfdOuter = [
      [-0.258, -0.084], [0.258, -0.084],
      [0.268, -0.074], [0.268, 0.074],
      [0.258, 0.084], [-0.258, 0.084],
      [-0.268, 0.074], [-0.268, -0.074]
    ];
    const mfdInner = [
      [-0.233, -0.066], [0.233, -0.066],
      [0.233, 0.066], [-0.233, 0.066]
    ];
    const mfdBezelGeo = createExtrudedFrameGeo(mfdOuter, mfdInner, 0.026, 0.005);
    addMesh(mfdBezelGeo, trimMat, 0, -0.156, -0.551, -0.11, 0, 0);
    addMesh(new THREE.BoxGeometry(0.48, 0.142, 0.014), darkRecessMat, 0, -0.156, -0.568, -0.11, 0, 0);

    for (const side of [-1, 1]) {
      const px = side * 0.292;
      addMesh(new THREE.BoxGeometry(0.036, 0.138, 0.028), cowlMat, px, -0.156, -0.556, -0.11, 0, 0);
      const lMat = side < 0 ? ledLMat : ledRMat;
      for (let k = 0; k < 3; k++) {
        addMesh(new THREE.BoxGeometry(0.016, 0.012, 0.008), lMat, px, -0.122 - k * 0.034, -0.540, -0.11, 0, 0);
      }
    }

    const dashRings = [
      [[-0.56, -0.52, -0.585], [-0.32, -0.52, -0.585], [0, -0.52, -0.585], [0.32, -0.52, -0.585], [0.56, -0.52, -0.585]],
      [[-0.58, -0.22, -0.585], [-0.35, -0.235, -0.585], [0, -0.232, -0.585], [0.35, -0.235, -0.585], [0.58, -0.22, -0.585]],
      [[-0.57, -0.23, -0.74], [-0.36, -0.255, -0.74], [0, -0.250, -0.74], [0.36, -0.255, -0.74], [0.57, -0.23, -0.74]],
      [[-0.55, -0.26, -0.92], [-0.34, -0.29, -0.92], [0, -0.285, -0.92], [0.34, -0.29, -0.92], [0.55, -0.26, -0.92]],
      [[-0.52, -0.52, -0.92], [-0.30, -0.52, -0.92], [0, -0.52, -0.92], [0.30, -0.52, -0.92], [0.52, -0.52, -0.92]]
    ];
    addMesh(createLoftedShellGeo(dashRings, false, false), cowlMat, 0, 0, 0, 0, 0, 0, this.procedural, { ambient: 0.38, keyStrength: 0.62 });
    addMesh(new THREE.BoxGeometry(0.62, 0.27, 0.03), cowlMat, 0, -0.382, -0.575, 0.06, 0, 0);

    // =========================================================================
    // 3. FACTION & PER-FIGHTER UNIQUE 360° ARCHITECTURE + ICONIC SILHOUETTES
    // =========================================================================
    if (theme) {
      const hullTex = CockpitView.makePanelTexture('hull', { base: theme.wall[2], dark: theme.wall[0], stripe: theme.trim[0] });
      buildTheme(variant, {
        add: (geo, mat, lit = null, at = [0, 0, 0], turn = [0, 0, 0]) => addMesh(geo, mat, ...at, ...turn, this.procedural, lit),
        beam: (pts, w, h, closed, mat) => addMesh(createSweptBeamGeo(pts, w, h, closed), mat, 0, 0, 0, 0, 0, 0, this.procedural, { ambient: 0.46, keyStrength: 0.68 }),
        boxUv: geo => applyBoxProjectedUVs(geo, 1.8),
        wall: bulkheadMat,
        trim: trimMat,
        frame: strutMat,
        dash: cowlMat,
        seat: seatMat,
        console: consoleMat,
        hull: getMat('hull', { map: hullTex, color: 0xffffff, vertexColors: true }),
        ledL: ledLMat,
        ledR: ledRMat
      });
      const at = { gen_droid: 1, gen_republic: 1, gen_chiss: 1, gen_gunboat: 1, halo_broadsword: 1, halo_seraph: 1 };
      mountScope({ key: 'theme_sc', side: at[variant] || -1, shape: theme.square <= 2 && variant !== 'gen_droid' ? 'cyl' : 'box' });
    } else if (isTieBall) {
      // --- GALACTIC EMPIRE SPHERICAL TIE POD FAMILY (TIE/ln, Interceptor, Advanced x1, Bomber, Defender) ---
      const isDefender = variant === 'tie_defender';
      const isBomber = variant === 'tie_bomber';
      const isAdvanced = variant === 'tie_advanced';
      const isInt = variant === 'tie_interceptor';
      const isStandard = variant === 'tie_standard';

      const sides = isDefender ? 6 : 8;
      const ringCY = 0.05;
      const ringZ = -0.74;
      const rInner = isDefender ? 0.43 : 0.41;
      const rOuter = isDefender ? 0.50 : 0.48;
      const angOff = isDefender ? Math.PI / 6 : Math.PI / 8;

      // Single watertight beveled octagonal / hexagonal TIE viewport frame
      const outerPoly = makeRegularPoly(sides, rOuter, rOuter, 0, ringCY, angOff);
      const innerPoly = makeRegularPoly(sides, rInner, rInner, 0, ringCY, angOff);
      addMesh(createExtrudedFrameGeo(outerPoly, innerPoly, 0.062, 0.008), strutMat, 0, 0, ringZ, 0, 0, 0, this.procedural, { ambient: 0.44, keyStrength: 0.68 });

      const trimOuter = makeRegularPoly(sides, rInner + 0.014, rInner + 0.014, 0, ringCY, angOff);
      const trimInner = makeRegularPoly(sides, rInner - 0.002, rInner - 0.002, 0, ringCY, angOff);
      addMesh(createExtrudedFrameGeo(trimOuter, trimInner, 0.022, 0.003), trimMat, 0, 0, ringZ + 0.024, 0, 0, 0, this.procedural, { ambient: 0.48, keyStrength: 0.70 });

      // Classic TIE/ln & TIE Advanced spoked-wheel viewport (thin spoke bars + concentric inner ring.)
      if (isStandard || isAdvanced) {
        const hubR = isAdvanced ? 0.165 : 0.145;
        const hubOut = makeRegularPoly(8, hubR, hubR, 0, ringCY, Math.PI / 8);
        const hubIn = makeRegularPoly(8, hubR - 0.013, hubR - 0.013, 0, ringCY, Math.PI / 8);
        addMesh(createExtrudedFrameGeo(hubOut, hubIn, 0.014, 0.002), trimMat, 0, 0, ringZ + 0.004, 0, 0, 0, this.procedural, { ambient: 0.44, keyStrength: 0.64 });
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          addMesh(createSweptBeamGeo([
            [Math.cos(a) * (hubR - 0.003), ringCY + Math.sin(a) * (hubR - 0.003), ringZ + 0.004],
            [Math.cos(a) * (rInner + 0.004), ringCY + Math.sin(a) * (rInner + 0.004), ringZ + 0.004]
          ], 0.006, 0.008, false), strutMat, 0, 0, 0, 0, 0, 0, this.procedural, { ambient: 0.44, keyStrength: 0.66 });
        }
      }

      // TIE Bomber heavy armored brow cross-brace + amber ordnance bank
      if (isBomber) {
        addMesh(createSweptBeamGeo([
          [-0.36, 0.28, ringZ + 0.022],
          [0.36, 0.28, ringZ + 0.022]
        ], 0.020, 0.022, false), strutMat, 0, 0, 0, 0, 0, 0, this.procedural, { ambient: 0.44, keyStrength: 0.68 });
      }

      // Clean radial TIE pod ribs sweeping from viewport vertices along spherical pod back to rear bulkhead
      const podR = 0.72;
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2 + angOff;
        const ca = Math.cos(a), sa = Math.sin(a);
        const ribPts = [
          [ca * (rOuter - 0.006), ringCY + sa * (rOuter - 0.006), ringZ + 0.01],
          [ca * (podR * 0.88), ringCY + sa * (podR * 0.88), -0.42],
          [ca * podR, ringCY + sa * podR, 0.0],
          [ca * (podR * 0.86), ringCY + sa * (podR * 0.86), 0.36],
          [ca * 0.46, ringCY + sa * 0.46, 0.56]
        ];
        addMesh(createSweptBeamGeo(ribPts, 0.020, 0.022, false), strutMat, 0, 0, 0, 0, 0, 0, this.procedural, { ambient: 0.44, keyStrength: 0.68 });
      }

      // Watertight spherical TIE pod shell
      const podRings = [];
      const zSteps = [
        { z: ringZ + 0.018, r: rInner + 0.022 },
        { z: -0.44, r: 0.68 },
        { z: -0.02, r: 0.74 },
        { z: 0.36, r: 0.66 },
        { z: 0.56, r: 0.44 },
        { z: 0.60, r: 0.04 }
      ];
      const segs = sides * 2;
      for (let si = 0; si < zSteps.length; si++) {
        const st = zSteps[si];
        const ring = [];
        for (let j = 0; j < segs; j++) {
          const a = (j / segs) * Math.PI * 2 + angOff;
          const rUse = si === 0 ? st.r * (j % 2 === 1 ? Math.cos(Math.PI / sides) : 1.0) : st.r;
          ring.push([Math.cos(a) * rUse, ringCY + Math.sin(a) * rUse, st.z]);
        }
        podRings.push(ring);
      }
      addMesh(createLoftedShellGeo(podRings, true, true), bulkheadMat, 0, 0, 0, 0, 0, 0, this.procedural, { ambient: 0.42, keyStrength: 0.64 });

      // overhead circular TIE top access hatch ring
      const hatchOuter = makeRegularPoly(12, 0.30, 0.30, 0, 0, 0);
      const hatchInner = makeRegularPoly(12, 0.23, 0.23, 0, 0, 0);
      addMesh(createExtrudedFrameGeo(hatchOuter, hatchInner, 0.036, 0.005), trimMat, 0, 0.68, -0.02, Math.PI * 0.5, 0, 0, this.procedural, { ambient: 0.46, keyStrength: 0.68 });
      addMesh(new THREE.CylinderGeometry(0.228, 0.228, 0.016, 12), darkRecessMat, 0, 0.705, -0.02);

      // Overhead Imperial targeting sensor brow physically bolted into pod ceiling & upper viewport frame
      addMesh(new THREE.BoxGeometry(0.38, 0.056, 0.16), cowlMat, 0, 0.485, -0.57, 0.22, 0, 0);
      addMesh(new THREE.PlaneGeometry(0.30, 0.038), consoleMat, 0, 0.474, -0.486, 0.22, 0, 0);
      for (const side of [-1, 1]) {
        addMesh(new THREE.BoxGeometry(0.024, 0.13, 0.036), strutMat, side * 0.145, 0.555, -0.56, 0.18, 0, 0);
        addMesh(new THREE.BoxGeometry(0.024, 0.028, 0.14), trimMat, side * 0.145, 0.505, -0.66, 0.08, 0, 0);
      }

      // Targeting computers
      if (isAdvanced) {
        mountScope({ key: 'tadv_sc', side: -1 });
      } else if (isBomber) {
        mountScope({ key: 'tbmb_sc', side: 1 });
      } else if (isDefender) {
        mountScope({ key: 'tdef_sc', side: -1 });
      } else if (isInt) {
        mountScope({ key: 'tint_sc', side: 1 });
      }

      if (isStandard) mountScope({ key: 'tie_sc', side: 1, shape: 'cyl' });

      // Classic Star Wars twin-grip TIE flight yoke anchored cleanly into cockpit floor below MFD
      addMesh(new THREE.CylinderGeometry(0.016, 0.022, 0.26, 8), trimMat, 0, -0.39, -0.468, 0.22, 0, 0);
      addMesh(new THREE.BoxGeometry(0.24, 0.024, 0.026), strutMat, 0, -0.275, -0.435, 0.12, 0, 0);
      addMesh(new THREE.CylinderGeometry(0.014, 0.016, 0.10, 8), cowlMat, -0.115, -0.255, -0.432, 0.14, 0, 0.18);
      addMesh(new THREE.CylinderGeometry(0.014, 0.016, 0.10, 8), cowlMat, 0.115, -0.255, -0.432, 0.14, 0, -0.18);
      addMesh(new THREE.BoxGeometry(0.014, 0.014, 0.014), ledRMat, -0.122, -0.212, -0.425);
      addMesh(new THREE.BoxGeometry(0.014, 0.014, 0.014), ledRMat, 0.122, -0.212, -0.425);

      // Side TIE control consoles + pylon interior bulkheads
      for (const side of [-1, 1]) {
        addMesh(new THREE.BoxGeometry(0.12, 0.20, 0.88), cowlMat, side * 0.57, -0.29, -0.18, 0, side * 0.08, 0);
        addMesh(new THREE.PlaneGeometry(0.46, 0.13), consoleMat, side * 0.502, -0.23, -0.32, -0.24, -side * Math.PI * 0.44, 0);
        addMesh(new THREE.CylinderGeometry(0.18, 0.20, 0.05, 12).rotateZ(Math.PI / 2), trimMat, side * 0.69, 0.04, 0.02, 0, 0, 0, this.procedural, { ambient: 0.46, keyStrength: 0.68 });
        addMesh(new THREE.CylinderGeometry(0.12, 0.12, 0.06, 12).rotateZ(Math.PI / 2), darkRecessMat, side * 0.68, 0.04, 0.02);
      }

      // Rear TIE bulkhead Imperial telemetry strips
      addMesh(new THREE.BoxGeometry(0.08, 0.42, 0.06), trimMat, -0.28, 0.08, 0.50, 0, 0.25, 0);
      addMesh(new THREE.BoxGeometry(0.08, 0.42, 0.06), trimMat, 0.28, 0.08, 0.50, 0, -0.25, 0);
      addMesh(new THREE.BoxGeometry(0.02, 0.24, 0.02), ledLMat, -0.26, 0.10, 0.47);
      addMesh(new THREE.BoxGeometry(0.02, 0.24, 0.02), ledRMat, 0.26, 0.10, 0.47);

      // --- CONNECTED EXTERIOR TIE AIRFRAMES & MUZZLE-ALIGNED CANNONS (ZERO FLOATING PARTS.) ---
      const wingTex = CockpitView.makePanelTexture('metal', { base: '#465266', dark: '#1c222d', hi: '#73859e' });
      const wingMat = getMat('wing', { map: wingTex, color: 0xffffff, vertexColors: true });
      const solarMat = getMat('solar', { color: 0x0f141e });

      // Helper for vertical hexagonal TIE/ln solar wing (in YZ plane)
      const makeHexWingGeo = (halfZ, halfY, thick) => {
        const s = new THREE.Shape();
        s.moveTo(-halfZ * 0.58, halfY);
        s.lineTo(halfZ * 0.58, halfY);
        s.lineTo(halfZ, 0);
        s.lineTo(halfZ * 0.58, -halfY);
        s.lineTo(-halfZ * 0.58, -halfY);
        s.lineTo(-halfZ, 0);
        s.closePath();
        const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
        g.translate(0, 0, -thick * 0.5);
        g.rotateY(Math.PI / 2);
        return applyBoxProjectedUVs(g, 1.2);
      };

      // Helper for bent TIE Advanced / TIE Bomber solar wing (vertical center + inward-canted upper/lower panels)
      const addBentTieWing = (side, hubX, zCenter = -0.42, lenZ = 2.18, midH = 0.42, wingH = 0.62) => {
        // Central vertical spine bolted directly onto the wing pylon
        addMesh(new THREE.BoxGeometry(0.056, midH, lenZ), wingMat, side * hubX, 0.02, zCenter, 0, 0, 0, this.procedural, { exterior: true });
        addMesh(new THREE.BoxGeometry(0.022, midH - 0.08, lenZ - 0.18), solarMat, side * (hubX - 0.026), 0.02, zCenter, 0, 0, 0);
        // Upper and lower inward-bent solar wing panels (28-deg inward cant)
        for (const ud of [-1, 1]) {
          const bendAng = side * ud * 0.48;
          const pX = side * (hubX - Math.sin(0.48) * wingH * 0.5);
          const pY = 0.02 + ud * (midH * 0.48 + Math.cos(0.48) * wingH * 0.5);
          addMesh(new THREE.BoxGeometry(0.050, wingH, lenZ * 0.88), wingMat, pX, pY, zCenter, 0, 0, bendAng, this.procedural, { exterior: true });
          addMesh(new THREE.BoxGeometry(0.020, wingH - 0.09, lenZ * 0.78), solarMat, pX - side * 0.022 * Math.cos(0.48), pY - ud * 0.022 * Math.sin(0.48), zCenter, 0, 0, bendAng);
        }
      };

      if (isStandard) {
        // Classic TIE/ln: solid horizontal wing-pylon arms bolted from pod sides into vertical hexagonal solar wings.
        for (const side of [-1, 1]) {
          addMesh(new THREE.CylinderGeometry(0.085, 0.11, 0.52, 10).rotateZ(-side * Math.PI / 2), trimMat, side * 1.01, 0.04, -0.05, 0, 0, 0, this.procedural, { exterior: true });
          addMesh(makeHexWingGeo(1.36, 0.92, 0.054), wingMat, side * 1.26, 0.04, -0.42, 0, 0, 0, this.procedural, { exterior: true });
          addMesh(makeHexWingGeo(1.22, 0.82, 0.022), solarMat, side * 1.225, 0.04, -0.42, 0, 0, 0);
        }
      } else if (isAdvanced) {
        // Darth Vader's TIE Advanced x1: solid horizontal pylons + inward-bent solar wings + twin chin cannons.
        for (const side of [-1, 1]) {
          addMesh(new THREE.CylinderGeometry(0.085, 0.115, 0.48, 10).rotateZ(-side * Math.PI / 2), trimMat, side * 0.99, 0.02, -0.08, 0, 0, 0, this.procedural, { exterior: true });
          addBentTieWing(side, 1.20, -0.44, 2.24, 0.44, 0.64);
          // Twin chin-mounted heavy laser cannons tucked cleanly beneath cockpit pod
          addMesh(new THREE.CylinderGeometry(0.016, 0.024, 0.85, 8).rotateX(-Math.PI / 2), trimMat, side * 0.20, -0.42, -1.12, -0.02, 0, 0, this.procedural, { exterior: true });
        }
      } else if (isInt) {
        // TIE Interceptor: solid horizontal wing pylons bolted from pod sides into bent 4-point forward-swept dagger wings + 4 muzzle-aligned laser cannons.
        for (const side of [-1, 1]) {
          addMesh(new THREE.CylinderGeometry(0.085, 0.11, 0.48, 10).rotateZ(-side * Math.PI / 2), trimMat, side * 0.99, 0.02, -0.08, 0, 0, 0, this.procedural, { exterior: true });
          addMesh(new THREE.BoxGeometry(0.08, 0.62, 1.12), wingMat, side * 1.20, 0.02, -0.08, 0, 0, 0, this.procedural, { exterior: true });
          for (const ud of [-1, 1]) {
            const tipY = ud > 0 ? 0.14 : -0.34;
            const hubY = ud > 0 ? 0.24 : -0.20;
            const bladeGeo = createTaperedWingGeo(
              [side * 1.20, hubY, -0.48],
              [side * 1.20, hubY, 0.42],
              [side * 0.96, tipY, -1.25],
              [side * 0.94, tipY, -2.18],
              0.042
            );
            addMesh(bladeGeo, wingMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
            addMesh(new THREE.CylinderGeometry(0.015, 0.022, 0.72, 8).rotateX(-Math.PI / 2), trimMat, side * 0.94, tipY, -2.36, 0, 0, 0, this.procedural, { exterior: true });
          }
        }
      } else if (isBomber) {
        // TIE Bomber: solid horizontal armored cross-bridge connecting cockpit pod to full starboard twin-hull ordnance pod + symmetrical bent solar wings.
        const podTex = CockpitView.makePanelTexture('hull', { base: '#5f6c80', dark: '#2a3240', stripe: '#384152' });
        const podMat = getMat('pod', { map: podTex, color: 0xffffff, vertexColors: true });
        addMesh(new THREE.BoxGeometry(0.36, 0.28, 0.92), trimMat, 0.94, -0.08, -0.18, 0, 0, 0, this.procedural, { exterior: true });
        addMesh(new THREE.CylinderGeometry(0.32, 0.36, 2.55, 14).rotateX(-Math.PI / 2), podMat, 1.12, -0.08, -0.68, 0, 0, 0, this.procedural, { exterior: true });
        addMesh(new THREE.CylinderGeometry(0.24, 0.32, 0.32, 14).rotateX(-Math.PI / 2), trimMat, 1.12, -0.08, -2.10, 0, 0, 0, this.procedural, { exterior: true });
        // Port bent solar wing bolted to cockpit pod
        addMesh(new THREE.CylinderGeometry(0.085, 0.11, 0.48, 10).rotateZ(Math.PI / 2), trimMat, -0.99, 0.02, -0.08, 0, 0, 0, this.procedural, { exterior: true });
        addBentTieWing(-1, 1.22, -0.45, 2.15, 0.42, 0.58);
        // Starboard bent solar wing bolted to outer side of ordnance pod
        addMesh(new THREE.CylinderGeometry(0.085, 0.11, 0.42, 10).rotateZ(-Math.PI / 2), trimMat, 1.56, 0.02, -0.08, 0, 0, 0, this.procedural, { exterior: true });
        addBentTieWing(1, 1.76, -0.45, 2.15, 0.42, 0.58);
      } else if (isDefender) {
        // TIE Defender: 3 solid radial wing-pylon arms bolted directly from TIE pod into the 3 tri-wing solar arrays + tip cannons.
        addMesh(new THREE.CylinderGeometry(0.075, 0.095, 0.26, 10), trimMat, 0, 0.93, -0.10, 0, 0, 0, this.procedural, { exterior: true });
        const topBlade = createTaperedWingGeo(
          [-0.14, 0.96, -0.48],
          [-0.14, 0.96, 0.42],
          [0.14, 0.96, 0.42],
          [0.14, 0.96, -0.48],
          0.06
        );
        addMesh(topBlade, wingMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
        const topForward = createTaperedWingGeo(
          [-0.13, 0.96, -0.46],
          [0.13, 0.96, -0.46],
          [0.08, 0.66, -2.28],
          [-0.08, 0.66, -2.28],
          0.045
        );
        addMesh(topForward, wingMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
        addMesh(new THREE.CylinderGeometry(0.016, 0.024, 0.68, 8).rotateX(-Math.PI / 2), trimMat, 0, 0.66, -2.48, 0, 0, 0, this.procedural, { exterior: true });

        // 2 & 3) Lower-left & lower-right radial pylons aligned precisely from pod (side*0.75, -0.25) to lower wing root (side*1.12, -0.40).
        for (const side of [-1, 1]) {
          addMesh(new THREE.CylinderGeometry(0.075, 0.095, 0.42, 10).rotateZ(-side * 1.955), trimMat, side * 0.943, -0.329, -0.10, 0, 0, 0, this.procedural, { exterior: true });
          const lowBlade = createTaperedWingGeo(
            [side * 1.12, -0.40, -0.48],
            [side * 1.12, -0.40, 0.42],
            [side * 0.92, -0.24, -1.25],
            [side * 0.86, -0.24, -2.24],
            0.045
          );
          addMesh(lowBlade, wingMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
          addMesh(new THREE.CylinderGeometry(0.016, 0.024, 0.68, 8).rotateX(-Math.PI / 2), trimMat, side * 0.86, -0.24, -2.46, 0, 0, 0, this.procedural, { exterior: true });
        }
      }
    } else {
      // --- 360° FIGHTER COCKPIT TUB (Rebel Alliance, Zann Consortium & V38 TIE Phantom) ---
      const tubCrossSection = (z, wScale = 1.0, yOff = 0) => [
        [-0.58 * wScale, -0.17 + yOff, z],
        [-0.56 * wScale, -0.24 + yOff, z],
        [-0.43 * wScale, -0.30 + yOff, z],
        [-0.40 * wScale, -0.52 + yOff, z],
        [0.40 * wScale, -0.52 + yOff, z],
        [0.43 * wScale, -0.30 + yOff, z],
        [0.56 * wScale, -0.24 + yOff, z],
        [0.58 * wScale, -0.17 + yOff, z]
      ];
      const tubRings = [
        tubCrossSection(-0.92, 0.94, -0.04),
        tubCrossSection(-0.56, 1.00, 0.0),
        tubCrossSection(-0.08, 1.02, 0.0),
        tubCrossSection(0.36, 0.98, 0.01),
        tubCrossSection(0.56, 0.90, 0.03)
      ];
      addMesh(createLoftedShellGeo(tubRings, false, true), cowlMat, 0, 0, 0, 0, 0, 0, this.procedural, { ambient: 0.38, keyStrength: 0.58 });

      for (const side of [-1, 1]) {
        addMesh(new THREE.PlaneGeometry(0.36, 0.12), consoleMat, side * 0.492, -0.264, -0.24, 0, -side * Math.PI * 0.5, 0);
        addMesh(new THREE.PlaneGeometry(0.30, 0.11), consoleMat, side * 0.494, -0.260, 0.16, 0, -side * Math.PI * 0.5, 0);
      }
      addMesh(new THREE.BoxGeometry(0.065, 0.048, 0.13), trimMat, -0.49, -0.255, -0.48);
      addMesh(new THREE.BoxGeometry(0.082, 0.024, 0.034), strutMat, -0.475, -0.215, -0.49, 0.22, 0, 0);
      addMesh(new THREE.BoxGeometry(0.065, 0.048, 0.12), trimMat, 0.49, -0.255, -0.48);

      // Flight controls: pedals, and a stick (two grips on a bar in an underworld ship)
      for (const side of [-1, 1]) addMesh(new THREE.BoxGeometry(0.1, 0.13, 0.016), trimMat, side * 0.16, -0.43, -0.5, -0.5, 0, 0);
      if (isZann) {
        addMesh(new THREE.CylinderGeometry(0.016, 0.024, 0.25, 8), trimMat, 0, -0.395, -0.468, 0.22, 0, 0);
        addMesh(new THREE.BoxGeometry(0.2, 0.026, 0.03), strutMat, 0, -0.285, -0.44, 0.12, 0, 0);
        for (const side of [-1, 1]) addMesh(new THREE.BoxGeometry(0.024, 0.085, 0.03), cowlMat, side * 0.1, -0.262, -0.436, 0.14, 0, -side * 0.3);
      } else {
        addMesh(new THREE.CylinderGeometry(0.03, 0.042, 0.05, 10), trimMat, 0, -0.495, -0.4);
        addMesh(new THREE.CylinderGeometry(0.011, 0.014, 0.17, 8), strutMat, 0, -0.4, -0.415, -0.16, 0, 0);
        addMesh(new THREE.CylinderGeometry(0.019, 0.016, 0.1, 10), cowlMat, 0, -0.285, -0.434, -0.1, 0, 0);
        addMesh(new THREE.BoxGeometry(0.014, 0.008, 0.014), ledRMat, 0, -0.232, -0.439);
      }

      // Complete watertight rear bulkhead (on X-Wing leave top window open so R2 dome is visible.)
      const rearTopY = variant === 'rebel_xwing' ? 0.14 : 0.45;
      const rearWallShape = new THREE.Shape();
      rearWallShape.moveTo(-0.56, -0.52);
      rearWallShape.lineTo(0.56, -0.52);
      rearWallShape.lineTo(0.56, -0.14);
      rearWallShape.lineTo(0.42, rearTopY);
      rearWallShape.lineTo(-0.42, rearTopY);
      rearWallShape.lineTo(-0.56, -0.14);
      rearWallShape.closePath();
      const rearWallGeo = new THREE.ExtrudeGeometry(rearWallShape, { depth: 0.05, bevelEnabled: false });
      applyBoxProjectedUVs(rearWallGeo, 1.4);
      addMesh(rearWallGeo, bulkheadMat, 0, 0, 0.52, 0, 0, 0, this.procedural, { ambient: 0.40, keyStrength: 0.58 });

      addMesh(new THREE.BoxGeometry(0.06, variant === 'rebel_xwing' ? 0.36 : 0.64, 0.05), strutMat, -0.32, variant === 'rebel_xwing' ? -0.06 : 0.06, 0.505);
      addMesh(new THREE.BoxGeometry(0.06, variant === 'rebel_xwing' ? 0.36 : 0.64, 0.05), strutMat, 0.32, variant === 'rebel_xwing' ? -0.06 : 0.06, 0.505);
      if (variant !== 'rebel_xwing') {
        addMesh(new THREE.BoxGeometry(0.16, 0.14, 0.055), trimMat, -0.17, 0.25, 0.50);
        addMesh(new THREE.BoxGeometry(0.16, 0.14, 0.055), trimMat, 0.17, 0.25, 0.50);
        addMesh(new THREE.BoxGeometry(0.018, 0.10, 0.012), ledLMat, -0.23, 0.25, 0.47);
        addMesh(new THREE.BoxGeometry(0.018, 0.10, 0.012), ledRMat, 0.23, 0.25, 0.47);
      }

      // Rear canopy arch hoop & side canopy sill rails
      const rearHoop = [
        [-0.56, -0.20, 0.46],
        [-0.51, 0.18, 0.48],
        [-0.36, 0.44, 0.50],
        [0.0, 0.49, 0.51],
        [0.36, 0.44, 0.50],
        [0.51, 0.18, 0.48],
        [0.56, -0.20, 0.46]
      ];
      addMesh(createSweptBeamGeo(rearHoop, 0.028, 0.030, false), strutMat);
      for (const side of [-1, 1]) {
        const sillPts = [
          [side * 0.545, -0.21, -0.84],
          [side * 0.58, -0.175, -0.45],
          [side * 0.59, -0.168, 0.02],
          [side * 0.56, -0.175, 0.48]
        ];
        addMesh(createSweptBeamGeo(sillPts, 0.026, 0.022, false), trimMat);
      }

      if (isPhantom) {
        // --- V38 TIE PHANTOM STEALTH PRISM COCKPIT ---
        // Sharp angular stealth diamond-prism canopy (not a round TIE ball.)
        const frontPrism = [
          [-0.545, -0.23, -0.83],
          [-0.46, 0.24, -0.78],
          [-0.18, 0.44, -0.72],
          [0.0, 0.47, -0.69],
          [0.18, 0.44, -0.72],
          [0.46, 0.24, -0.78],
          [0.545, -0.23, -0.83]
        ];
        addMesh(createSweptBeamGeo(frontPrism, 0.024, 0.028, false), strutMat);
        // Stealth faceted roof ribs
        addMesh(createSweptBeamGeo([[0.0, 0.47, -0.69], [0.0, 0.50, -0.10], [0.0, 0.49, 0.51]], 0.022, 0.020, false), strutMat);
        mountScope({ key: 'tph_sc', side: -1 });
        for (const side of [-1, 1]) {
          addMesh(createSweptBeamGeo([
            [side * 0.46, 0.24, -0.78],
            [side * 0.48, 0.34, -0.14],
            [side * 0.36, 0.44, 0.50]
          ], 0.018, 0.020, false), trimMat);
          // Glowing blue-violet cloaking capacitor coils on side consoles.
          addMesh(new THREE.CylinderGeometry(0.026, 0.026, 0.26, 10).rotateX(-Math.PI / 2), trimMat, side * 0.485, -0.195, -0.36);
          for (let c = 0; c < 4; c++) {
            addMesh(new THREE.CylinderGeometry(0.030, 0.030, 0.022, 10).rotateX(-Math.PI / 2), ledLMat, side * 0.485, -0.195, -0.45 + c * 0.06);
          }
          // Connected V38 stealth delta wings bolted cleanly into cockpit fuselage sides (aligned to EaW muzzles [±0.38, -0.35, -0.94])
          const stealthWing = createTaperedWingGeo(
            [side * 0.62, -0.30, -0.82],
            [side * 0.62, -0.26, 0.45],
            [side * 1.12, -0.58, -0.65],
            [side * 0.82, -0.52, -2.22],
            0.048
          );
          addMesh(stealthWing, strutMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
          addMesh(new THREE.CylinderGeometry(0.016, 0.024, 0.55, 6).rotateX(-Math.PI / 2), trimMat, side * 0.82, -0.52, -2.42, 0, 0, 0, this.procedural, { exterior: true });
        }
        // Connected stealth dorsal nose prism ridge tapering forward from cockpit dash (z = -0.78 to -2.46)
        const phantomNose = new THREE.CylinderGeometry(0.02, 0.26, 1.68, 3);
        phantomNose.rotateY(Math.PI);
        phantomNose.scale(1.15, 1.0, 0.72);
        phantomNose.rotateX(-Math.PI / 2);
        addMesh(phantomNose, strutMat, 0, -0.35, -1.62, -0.04, 0, 0, this.procedural, { exterior: true });
      } else if (isZann) {
        // --- ZANN CONSORTIUM / UNDERWORLD (6 UNIQUE CONNECTED AIRFRAMES) ---
        const hullTex = CockpitView.makePanelTexture('hull', {
          base: variant === 'zann_starviper' ? '#7b7166'
            : variant === 'zann_ig2000' ? '#7e8894'
            : variant === 'zann_houndstooth' ? '#9e7c58'
            : variant === 'zann_pirate' ? '#7e6954'
            : variant === 'slave1' ? '#6e574f'
            : '#857562',
          dark: variant === 'zann_ig2000' ? '#2c323a' : '#332b24',
          stripe: variant === 'slave1' || variant === 'zann_ig2000' ? '#a62c24'
            : variant === 'zann_houndstooth' ? '#7a3d1e'
            : variant === 'zann_pirate' ? '#7d3327'
            : '#d69128'
        });
        const hullMat = getMat('hull', { map: hullTex, color: 0xffffff, vertexColors: true });

        if (variant === 'zann_starviper') {
          // MandalMotors Virago: diamond-chevron canopy + connected fuselage shoulders, lower mandibles & upper folding crescent wing-blades.
          const frontArch = [
            [-0.545, -0.23, -0.83],
            [-0.44, 0.28, -0.76],
            [0.0, 0.46, -0.68],
            [0.44, 0.28, -0.76],
            [0.545, -0.23, -0.83]
          ];
          addMesh(createSweptBeamGeo(frontArch, 0.024, 0.028, false), strutMat);
          const innerArch = [
            [-0.515, -0.22, -0.81],
            [-0.42, 0.26, -0.74],
            [0.0, 0.435, -0.665],
            [0.42, 0.26, -0.74],
            [0.515, -0.22, -0.81]
          ];
          addMesh(createSweptBeamGeo(innerArch, 0.009, 0.012, false), trimMat);
          addMesh(createSweptBeamGeo([[0.0, 0.46, -0.68], [0.0, 0.51, -0.10], [0.0, 0.49, 0.51]], 0.020, 0.020, false), strutMat);
          mountScope({ key: 'sv_sc', side: -1 });
          for (const side of [-1, 1]) {
            addMesh(createSweptBeamGeo([
              [side * 0.44, 0.28, -0.76],
              [side * 0.46, 0.38, -0.14],
              [side * 0.36, 0.44, 0.50]
            ], 0.018, 0.018, false), strutMat);
            // Solid side fuselage shoulder connecting cockpit tub (|x|=0.62) to both mandibles & folding wing-blades.
            addMesh(new THREE.BoxGeometry(0.28, 0.26, 1.38), cowlMat, side * 0.76, -0.24, -0.18, 0, 0, 0, this.procedural, { exterior: true });
            // Connected lower forward mandible extending smoothly from shoulder (z = -0.78) to tip (z = -2.38)
            const lowerMand = createTaperedWingGeo(
              [side * 0.56, -0.32, -0.78],
              [side * 0.78, -0.32, -0.78],
              [side * 0.52, -0.38, -2.38],
              [side * 0.38, -0.38, -2.38],
              0.085
            );
            addMesh(lowerMand, hullMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
            // Connected upper folding Virago crescent wing-blade sweeping from shoulder hub (z = +0.35..-0.45) up & forward to blade tip (z = -2.18)
            const upperBlade = createTaperedWingGeo(
              [side * 0.78, -0.14, -0.45],
              [side * 0.78, -0.14, 0.38],
              [side * 1.14, 0.24, -1.15],
              [side * 0.86, 0.24, -2.18],
              0.048
            );
            addMesh(upperBlade, hullMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
            // Blaster barrel bolted directly onto the upper wing-blade tip (aligned to EaW StarViper muzzles)
            addMesh(new THREE.CylinderGeometry(0.016, 0.022, 0.52, 8).rotateX(-Math.PI / 2), trimMat, side * 0.86, 0.24, -2.38, 0, 0, 0, this.procedural, { exterior: true });
          }
        } else if (variant === 'zann_skipray') {
          // GAT-12 Skipray Blastboat: connected gunship prow + armored cannon sponsons + dorsal fin & side stabilizer wings.
          const frontArch = [
            [-0.55, -0.23, -0.83],
            [-0.50, 0.34, -0.74],
            [-0.32, 0.42, -0.70],
            [0.32, 0.42, -0.70],
            [0.50, 0.34, -0.74],
            [0.55, -0.23, -0.83]
          ];
          addMesh(createSweptBeamGeo(frontArch, 0.032, 0.036, false), strutMat);
          addMesh(createSweptBeamGeo([[-0.30, 0.395, -0.68], [0.30, 0.395, -0.68]], 0.012, 0.014, false), trimMat);
          mountScope({ key: 'skip_sc', side: 1 });
          for (const side of [-1, 1]) {
            addMesh(createSweptBeamGeo([
              [side * 0.32, 0.42, -0.70],
              [side * 0.36, 0.47, -0.12],
              [side * 0.36, 0.44, 0.50]
            ], 0.024, 0.022, false), strutMat);
            // Armored cannon sponsons bolted directly into the prow + dual forward ion/laser barrels.
            addMesh(new THREE.BoxGeometry(0.14, 0.12, 0.72), cowlMat, side * 0.36, -0.37, -1.18, -0.025, 0, 0, this.procedural, { exterior: true });
            addMesh(new THREE.CylinderGeometry(0.036, 0.048, 1.55, 10).rotateX(-Math.PI / 2), trimMat, side * 0.36, -0.39, -1.96, -0.025, 0, 0, this.procedural, { exterior: true });
            addMesh(new THREE.CylinderGeometry(0.022, 0.026, 0.52, 8).rotateX(-Math.PI / 2), strutMat, side * 0.36, -0.41, -2.85, -0.025, 0, 0, this.procedural, { exterior: true });
            // Side stabilizer wings bolted to gunship fuselage
            const stabWing = createTaperedWingGeo(
              [side * 0.62, -0.28, -0.52],
              [side * 0.62, -0.28, 0.45],
              [side * 1.42, -0.34, 0.15],
              [side * 1.38, -0.34, -0.32],
              0.055
            );
            addMesh(stabWing, hullMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
          }
          const turOut = makeRegularPoly(10, 0.28, 0.28, 0, 0, 0);
          const turIn = makeRegularPoly(10, 0.22, 0.22, 0, 0, 0);
          addMesh(createExtrudedFrameGeo(turOut, turIn, 0.032, 0.004), trimMat, 0, 0.48, -0.22, Math.PI * 0.5, 0, 0);
          // Transverse roof cross-struts physically bracing the overhead dorsal turret ring into the roof rails
          addMesh(new THREE.BoxGeometry(0.72, 0.024, 0.048), strutMat, 0, 0.475, -0.22);
          // tall Skipray dorsal stabilizer fin rising cleanly behind the dorsal turret
          addMesh(new THREE.BoxGeometry(0.06, 0.95, 0.90), hullMat, 0, 0.92, 1.1, -0.18, 0, 0, this.procedural, { exterior: true });
          // Connected armored gunship prow extending smoothly from cockpit nose (z = -0.82 to -2.42)
          addMesh(new THREE.BoxGeometry(0.92, 0.20, 1.62), hullMat, 0, -0.44, -1.62, -0.03, 0, 0, this.procedural, { exterior: true });
        } else if (variant === 'zann_houndstooth') {
          // Bossk's YV-666 Hound's Tooth: broad 3-pane bridge + connected long weathered tan-rust freighter prow.
          const frontArch = [
            [-0.56, -0.23, -0.83],
            [-0.54, 0.36, -0.76],
            [0.54, 0.36, -0.76],
            [0.56, -0.23, -0.83]
          ];
          addMesh(createSweptBeamGeo(frontArch, 0.030, 0.034, false), strutMat);
          mountScope({ key: 'ht_sc', side: 1 });
          for (const side of [-1, 1]) {
            addMesh(createSweptBeamGeo([
              [side * 0.28, -0.24, -0.84],
              [side * 0.24, 0.36, -0.76]
            ], 0.018, 0.022, false), trimMat);
            addMesh(createSweptBeamGeo([
              [side * 0.34, 0.36, -0.76],
              [side * 0.36, 0.45, -0.10],
              [side * 0.36, 0.44, 0.50]
            ], 0.024, 0.022, false), strutMat);
          }
          // Overhead bridge telemetry console mounted flush against roof rails (zero gap)
          addMesh(new THREE.BoxGeometry(0.70, 0.054, 0.18), cowlMat, 0, 0.388, -0.62, 0.18, 0, 0);
          addMesh(new THREE.PlaneGeometry(0.56, 0.036), consoleMat, 0, 0.376, -0.526, 0.18, 0, 0);
          // Connected long weathered tan-rust YV-666 freighter prow extending from cockpit nose (z = -0.82 to -3.38)
          addMesh(new THREE.BoxGeometry(1.14, 0.22, 2.58), hullMat, 0, -0.46, -2.10, -0.02, 0, 0, this.procedural, { exterior: true });
          addMesh(new THREE.BoxGeometry(0.14, 0.12, 2.52), trimMat, -0.57, -0.38, -2.08, -0.02, 0, 0, this.procedural, { exterior: true });
          addMesh(new THREE.BoxGeometry(0.14, 0.12, 2.52), trimMat, 0.57, -0.38, -2.08, -0.02, 0, 0, this.procedural, { exterior: true });
        } else if (variant === 'zann_ig2000') {
          // IG-88's IG-2000: cold optical slit visor + connected forward armored bridge + elongated twin lance-cannon prongs.
          const visorOuter = [
            [-0.56, -0.22], [0.56, -0.22],
            [0.52, 0.36], [0.24, 0.44],
            [-0.24, 0.44], [-0.52, 0.36]
          ];
          const visorInner = [
            [-0.45, -0.10], [0.45, -0.10],
            [0.42, 0.24], [0.20, 0.30],
            [-0.20, 0.30], [-0.42, 0.24]
          ];
          addMesh(createExtrudedFrameGeo(visorOuter, visorInner, 0.056, 0.007), strutMat, 0, 0.02, -0.78);
          mountScope({ key: 'ig_sc', side: 1 });
          // Solid armored forward fuselage deck connecting cockpit nose (z = -0.82) to both lance prongs.
          addMesh(new THREE.BoxGeometry(0.92, 0.18, 0.72), cowlMat, 0, -0.34, -1.14, -0.025, 0, 0, this.procedural, { exterior: true });
          for (const side of [-1, 1]) {
            addMesh(new THREE.BoxGeometry(0.016, 0.22, 0.014), ledLMat, side * 0.46, 0.08, -0.748);
            addMesh(createSweptBeamGeo([
              [side * 0.24, 0.44, -0.76],
              [side * 0.32, 0.48, -0.12],
              [side * 0.36, 0.44, 0.50]
            ], 0.022, 0.022, false), strutMat);
            // Twin long forward lance-cannon prongs bolted cleanly into the forward deck (z = -0.82 to -3.65)
            addMesh(new THREE.BoxGeometry(0.11, 0.095, 2.55), hullMat, side * 0.39, -0.32, -2.08, -0.025, -side * 0.02, 0, this.procedural, { exterior: true });
            addMesh(new THREE.CylinderGeometry(0.020, 0.030, 0.88, 8).rotateX(-Math.PI / 2), trimMat, side * 0.37, -0.35, -3.55, -0.025, 0, 0, this.procedural, { exterior: true });
          }
        } else if (variant === 'zann_pirate') {
          // Scrappy Outer Rim Pirate Fighter: connected nose, muzzle-aligned close-set nose cannons & stub wings, mended
          // with plating off other ships
          const patchTex = CockpitView.makePanelTexture('hull', { base: '#63747a', dark: '#2b363b' });
          const patchMat = getMat('patch', { map: patchTex, color: 0xffffff, vertexColors: true });
          const frontArch = [
            [-0.545, -0.23, -0.83],
            [-0.45, 0.34, -0.74],
            [-0.24, 0.45, -0.68],
            [0.24, 0.45, -0.68],
            [0.45, 0.34, -0.74],
            [0.545, -0.23, -0.83]
          ];
          addMesh(createSweptBeamGeo(frontArch, 0.026, 0.028, false), strutMat);
          addMesh(createSweptBeamGeo([
            [0.14, 0.44, -0.69],
            [0.47, 0.16, -0.77]
          ], 0.016, 0.018, false), patchMat);
          addMesh(new THREE.BoxGeometry(0.76, 0.026, 0.045), patchMat, 0, -0.235, -0.64, -0.18, 0, 0);
          mountScope({ key: 'pir_sc', side: -1 });
          for (const side of [-1, 1]) {
            addMesh(createSweptBeamGeo([
              [side * 0.24, 0.45, -0.68],
              [side * 0.32, 0.48, -0.12],
              [side * 0.36, 0.44, 0.50]
            ], 0.018, 0.018, false), strutMat);
            // Twin close-set nose cannons bolted directly to nose (aligned to EaW muzzles [±0.10, -0.11, -0.31])
            addMesh(new THREE.CylinderGeometry(0.018, 0.024, 1.38, 8).rotateX(-Math.PI / 2), trimMat, side * 0.19, -0.32, -1.62, -0.02, 0, 0, this.procedural, { exterior: true });
            // Connected stub raider wings bolted to fuselage sides
            const stubWing = createTaperedWingGeo(
              [side * 0.62, -0.26, -0.62],
              [side * 0.62, -0.26, 0.42],
              [side * 1.28, -0.30, 0.12],
              [side * 1.22, -0.30, -0.42],
              0.045
            );
            addMesh(stubWing, hullMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
          }
          // Connected salvaged nose tapering forward smoothly from cockpit (z = -0.80 to -2.36) + a plate off another ship & sensor mast
          const pirNose = new THREE.CylinderGeometry(0.10, 0.28, 1.56, 6);
          pirNose.rotateY(Math.PI / 6);
          pirNose.scale(1.08, 1.0, 0.78);
          pirNose.rotateX(-Math.PI / 2);
          addMesh(pirNose, hullMat, 0, -0.38, -1.58, -0.035, 0, 0, this.procedural, { exterior: true });
          addMesh(new THREE.BoxGeometry(0.22, 0.07, 0.82), patchMat, -0.20, -0.34, -1.42, -0.035, 0.08, 0.22, this.procedural, { exterior: true });
          addMesh(new THREE.CylinderGeometry(0.012, 0.018, 0.65, 6).rotateX(-Math.PI / 2), trimMat, -0.26, -0.33, -1.92, -0.02, 0, 0, this.procedural, { exterior: true });
        } else {
          // Slave I (Firespray-31): curved wrap-around Firespray canopy + rounded armored prow + twin chin cannons & side stabilizer wings.
          const frontArch = [
            [-0.56, -0.22, -0.82],
            [-0.52, 0.16, -0.78],
            [-0.36, 0.39, -0.72],
            [0.0, 0.46, -0.68],
            [0.36, 0.39, -0.72],
            [0.52, 0.16, -0.78],
            [0.56, -0.22, -0.82]
          ];
          addMesh(createSweptBeamGeo(frontArch, 0.026, 0.030, false), strutMat);
          addMesh(createSweptBeamGeo([[0.0, 0.46, -0.68], [0.0, 0.50, -0.10], [0.0, 0.49, 0.51]], 0.022, 0.022, false), strutMat);
          mountScope({ key: 'slv_sc', side: -1 });
          for (const side of [-1, 1]) {
            addMesh(createSweptBeamGeo([
              [side * 0.36, 0.39, -0.72],
              [side * 0.38, 0.46, -0.12],
              [side * 0.36, 0.44, 0.50]
            ], 0.020, 0.020, false), trimMat);
            // stubby Firespray side stabilizer wings bolted to hull flanks
            const fireWing = createTaperedWingGeo(
              [side * 0.62, -0.28, -0.45],
              [side * 0.62, -0.28, 0.38],
              [side * 1.32, -0.30, 0.14],
              [side * 1.24, -0.30, -0.32],
              0.055
            );
            addMesh(fireWing, hullMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
            // Twin chin blaster cannons tucked below curved Firespray prow
            addMesh(new THREE.CylinderGeometry(0.018, 0.026, 1.15, 8).rotateX(-Math.PI / 2), trimMat, side * 0.22, -0.48, -2.05, -0.04, 0, 0, this.procedural, { exterior: true });
          }
          // Rounded curved Firespray-31 armored prow sloping cleanly downward from cockpit dash
          const prowGeo = new THREE.CylinderGeometry(0.26, 0.48, 1.65, 10);
          prowGeo.scale(1.18, 1.0, 0.36);
          prowGeo.rotateX(-Math.PI / 2);
          addMesh(prowGeo, hullMat, 0, -0.42, -1.58, -0.05, 0, 0, this.procedural, { exterior: true });
        }
      } else {
        // --- REBEL ALLIANCE (7 UNIQUE SHIPS) ---
        const hullTex = CockpitView.makePanelTexture('hull', {
          base: variant === 'rebel_ywing' ? '#b0b5bd'
            : variant === 'rebel_z95' ? '#b8c0cb'
            : variant === 'rebel_falcon' ? '#c2c0b8'
            : '#bcc4cf',
          dark: '#525b68',
          stripe: variant === 'rebel_ywing' ? '#dfa728'
            : variant === 'rebel_z95' ? '#2c64b0'
            : variant === 'rebel_bwing' ? '#606d7d'
            : variant === 'rebel_falcon' ? '#8c3c2e'
            : '#b8322a'
        });
        const hullMat = getMat('hull', { map: hullTex, color: 0xffffff, vertexColors: true });

        if (variant === 'rebel_awing') {
          // A-Wing RZ-1: wide bubble canopy + connected wedge hull, twin red-and-white nose forks & side wingtip blaster pods.
          const frontArch = [
            [-0.58, -0.22, -0.80],
            [-0.52, 0.36, -0.68],
            [-0.24, 0.51, -0.58],
            [0.24, 0.51, -0.58],
            [0.52, 0.36, -0.68],
            [0.58, -0.22, -0.80]
          ];
          addMesh(createSweptBeamGeo(frontArch, 0.015, 0.018, false), strutMat);
          mountScope({ key: 'aw_sc', side: -1 });
          // Connected central nose bridge sloping cleanly from cockpit tub (z = -0.82) into the twin nose forks
          addMesh(new THREE.BoxGeometry(0.86, 0.16, 0.45), hullMat, 0, -0.35, -0.96, -0.04, 0, 0, this.procedural, { exterior: true });
          for (const side of [-1, 1]) {
            addMesh(createSweptBeamGeo([
              [side * 0.24, 0.51, -0.58],
              [side * 0.32, 0.52, -0.06],
              [side * 0.36, 0.44, 0.50]
            ], 0.014, 0.014, false), strutMat);
            // twin red-and-white A-Wing forward nose forks smoothly extending from the nose bridge
            const fork = createTaperedWingGeo(
              [side * 0.14, -0.34, -0.92],
              [side * 0.48, -0.34, -0.92],
              [side * 0.32, -0.40, -2.35],
              [side * 0.12, -0.40, -2.35],
              0.11
            );
            addMesh(fork, hullMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
            // Connected side wedge hull & pivoting side blaster pod (aligned to EaW muzzles [±0.37, -0.14, +0.12])
            const sideWedge = createTaperedWingGeo(
              [side * 0.62, -0.28, -0.85],
              [side * 0.62, -0.28, 0.48],
              [side * 0.96, -0.30, 0.35],
              [side * 0.88, -0.30, -0.45],
              0.085
            );
            addMesh(sideWedge, hullMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
            addMesh(new THREE.CylinderGeometry(0.022, 0.028, 0.72, 8).rotateX(-Math.PI / 2), trimMat, side * 0.92, -0.26, -0.58, 0, 0, 0, this.procedural, { exterior: true });
          }
          addMesh(new THREE.BoxGeometry(0.68, 0.018, 0.032), trimMat, 0, -0.238, -0.62, -0.14, 0, 0);
        } else if (variant === 'rebel_vwing') {
          // Alpha-3 Nimbus V-Wing: narrow Republic interceptor canopy + tapered arrowhead prow + twin vertical radiator wing fins.
          const frontArch = [
            [-0.545, -0.23, -0.83],
            [-0.44, 0.30, -0.74],
            [-0.18, 0.46, -0.66],
            [0.18, 0.46, -0.66],
            [0.44, 0.30, -0.74],
            [0.545, -0.23, -0.83]
          ];
          addMesh(createSweptBeamGeo(frontArch, 0.020, 0.024, false), strutMat);
          addMesh(createSweptBeamGeo([[0, 0.46, -0.66], [0, 0.49, -0.08], [0, 0.49, 0.51]], 0.018, 0.018, false), trimMat);
          mountScope({ key: 'vw_sc', side: -1 });
          // Tapered V-Wing wedge arrowhead nose extending cleanly from cockpit dash (z = -0.80 to -2.85)
          const vwNose = new THREE.CylinderGeometry(0.045, 0.26, 2.05, 4);
          vwNose.rotateY(Math.PI / 4);
          vwNose.scale(1.25, 1.0, 0.52);
          vwNose.rotateX(-Math.PI / 2);
          addMesh(vwNose, hullMat, 0, -0.34, -1.82, -0.045, 0, 0, this.procedural, { exterior: true });
          addMesh(new THREE.BoxGeometry(0.10, 0.012, 1.55), trimMat, 0, -0.258, -1.68, -0.068, 0, 0, this.procedural, { exterior: true });
          for (const side of [-1, 1]) {
            addMesh(createSweptBeamGeo([
              [side * 0.18, 0.46, -0.66],
              [side * 0.28, 0.48, -0.10],
              [side * 0.36, 0.44, 0.50]
            ], 0.016, 0.016, false), strutMat);
            // Solid short horizontal wing stub connecting fuselage (|x|=0.62) to vertical outer radiator fin (|x|=1.06)
            const wingStub = createTaperedWingGeo(
              [side * 0.62, -0.24, -0.58],
              [side * 0.62, -0.24, 0.46],
              [side * 1.06, -0.24, 0.24],
              [side * 1.06, -0.24, -0.44],
              0.052
            );
            addMesh(wingStub, hullMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
            // vertical outer V-Wing radiator stabilizer wing fin
            addMesh(new THREE.BoxGeometry(0.045, 1.06, 1.18), hullMat, side * 1.06, -0.18, -0.18, 0, 0, side * 0.08, this.procedural, { exterior: true });
            addMesh(new THREE.BoxGeometry(0.022, 0.92, 0.98), trimMat, side * 1.035, -0.18, -0.18, 0, 0, side * 0.08);
            // Twin double-barrel blaster cannons bolted onto wing root
            addMesh(new THREE.CylinderGeometry(0.014, 0.020, 0.92, 8).rotateX(-Math.PI / 2), trimMat, side * 0.78, -0.18, -0.92, 0, 0, 0, this.procedural, { exterior: true });
            addMesh(new THREE.CylinderGeometry(0.014, 0.020, 0.92, 8).rotateX(-Math.PI / 2), trimMat, side * 0.78, -0.30, -0.92, 0, 0, 0, this.procedural, { exterior: true });
          }
        } else if (variant === 'rebel_ywing') {
          // Y-Wing BTL-A4: connected armored forward fuselage + solid shoulder pylons into twin Koensayr nacelles + chin lasers.
          const frontArch = [
            [-0.545, -0.23, -0.83],
            [-0.47, 0.37, -0.74],
            [-0.34, 0.44, -0.70],
            [0.34, 0.44, -0.70],
            [0.47, 0.37, -0.74],
            [0.545, -0.23, -0.83]
          ];
          addMesh(createSweptBeamGeo(frontArch, 0.030, 0.034, false), strutMat);
          addMesh(createSweptBeamGeo([[-0.32, 0.415, -0.68], [0.32, 0.415, -0.68]], 0.012, 0.014, false), trimMat);
          // The bombsight
          mountScope({ key: 'yw_sc', side: 1 });
          for (const side of [-1, 1]) {
            addMesh(createSweptBeamGeo([
              [side * 0.34, 0.44, -0.70],
              [side * 0.36, 0.48, -0.10],
              [side * 0.36, 0.44, 0.50]
            ], 0.024, 0.022, false), strutMat);
            addMesh(new THREE.CylinderGeometry(0.012, 0.012, 0.96, 8).rotateX(-Math.PI / 2), trimMat, side * 0.535, -0.155, -0.22);
            // Thick armored structural shoulder pylons connecting cockpit fuselage directly into twin Koensayr engine nacelles.
            addMesh(new THREE.BoxGeometry(0.46, 0.18, 0.85), trimMat, side * 0.88, -0.20, -0.45, 0, 0, 0, this.procedural, { exterior: true });
            addMesh(new THREE.CylinderGeometry(0.20, 0.24, 2.45, 12).rotateX(-Math.PI / 2), hullMat, side * 1.12, -0.14, -0.95, 0, 0, 0, this.procedural, { exterior: true });
            addMesh(new THREE.CylinderGeometry(0.16, 0.16, 0.05, 12).rotateX(-Math.PI / 2), darkRecessMat, side * 1.12, -0.14, -2.18);
            // Forward chin laser cannon barrels bolted cleanly to nose
            addMesh(new THREE.CylinderGeometry(0.016, 0.022, 0.85, 8).rotateX(-Math.PI / 2), trimMat, side * 0.16, -0.40, -2.42, -0.035, 0, 0, this.procedural, { exterior: true });
          }
          const ionOut = makeRegularPoly(8, 0.24, 0.24, 0, 0, Math.PI / 8);
          const ionIn = makeRegularPoly(8, 0.19, 0.19, 0, 0, Math.PI / 8);
          addMesh(createExtrudedFrameGeo(ionOut, ionIn, 0.032, 0.004), trimMat, 0, 0.48, -0.26, Math.PI * 0.5, 0, 0);
          // Transverse roof cross-struts physically bracing both the ion turret ring and overhead console into the roof rails
          addMesh(new THREE.BoxGeometry(0.72, 0.024, 0.044), strutMat, 0, 0.475, -0.26);
          addMesh(new THREE.BoxGeometry(0.70, 0.026, 0.040), strutMat, 0, 0.452, -0.58);
          addMesh(new THREE.BoxGeometry(0.42, 0.05, 0.14), cowlMat, 0, 0.450, -0.58, 0.16, 0, 0);
          addMesh(new THREE.PlaneGeometry(0.32, 0.032), consoleMat, 0, 0.439, -0.506, 0.16, 0, 0);
          // Connected armored forward Y-Wing nose sloping cleanly from cockpit (z = -0.82 to -2.38)
          addMesh(new THREE.BoxGeometry(0.62, 0.22, 1.56), hullMat, 0, -0.40, -1.58, -0.035, 0, 0, this.procedural, { exterior: true });
          addMesh(new THREE.BoxGeometry(0.50, 0.15, 0.26), trimMat, 0, -0.43, -2.42, -0.035, 0, 0, this.procedural, { exterior: true });
        } else if (variant === 'rebel_bwing') {
          // B-Wing: cylindrical gyro-pod drum + solid starboard collar & main wing spar bolted directly into the cockpit pod.
          const outer10 = makeRegularPoly(10, 0.54, 0.47, 0, 0.06, Math.PI / 10);
          const inner10 = makeRegularPoly(10, 0.48, 0.41, 0, 0.06, Math.PI / 10);
          addMesh(createExtrudedFrameGeo(outer10, inner10, 0.054, 0.007), strutMat, 0, 0, -0.76);
          // (a hoop over the pilot, from sill to sill)
          addMesh(createSweptBeamGeo([
            [0.585, -0.17, -0.26],
            ...[0, 1, 2, 3, 4, 5, 6].map(k => [Math.cos((k * Math.PI) / 6) * 0.55, 0.06 + Math.sin((k * Math.PI) / 6) * 0.48, -0.26]),
            [-0.585, -0.17, -0.26]
          ], 0.018, 0.02, false), trimMat);
          mountScope({ key: 'bw_sc', side: -1 });
          for (const ang of [Math.PI * 0.2, Math.PI * 0.4, Math.PI * 0.6, Math.PI * 0.8]) {
            addMesh(createSweptBeamGeo([
              [Math.cos(ang) * 0.51, 0.06 + Math.sin(ang) * 0.44, -0.74],
              [Math.cos(ang) * 0.55, 0.06 + Math.sin(ang) * 0.48, -0.14],
              [Math.cos(ang) * 0.46, 0.06 + Math.sin(ang) * 0.42, 0.50]
            ], 0.017, 0.018, false), trimMat);
          }
          // Solid gyro-trunnion arm connecting starboard cockpit pod (x = 0.64) directly to main wing & heavy laser pod (x = 1.34).
          addMesh(new THREE.CylinderGeometry(0.14, 0.16, 0.70, 12).rotateZ(-Math.PI / 2), trimMat, 0.99, -0.06, -0.25, 0, 0, 0, this.procedural, { exterior: true });
          addMesh(new THREE.BoxGeometry(0.28, 1.56, 1.85), hullMat, 1.34, -0.04, -0.82, 0, 0, 0, this.procedural, { exterior: true });
          // B-Wing tall vertical cross-foil S-blade extending above/below the starboard wing hub
          addMesh(new THREE.BoxGeometry(0.08, 2.65, 1.05), trimMat, 1.38, -0.04, -0.58, 0, 0, 0, this.procedural, { exterior: true });
          addMesh(new THREE.CylinderGeometry(0.044, 0.056, 1.25, 10).rotateX(-Math.PI / 2), trimMat, 1.26, -0.18, -2.28, 0, 0, 0, this.procedural, { exterior: true });
        } else if (variant === 'rebel_z95') {
          // Z-95 Headhunter: connected straight Incom wings bolted to fuselage + muzzle-aligned wingtip lasers + twin round scopes.
          const frontArch = [
            [-0.545, -0.23, -0.83],
            [-0.45, 0.30, -0.75],
            [-0.28, 0.45, -0.68],
            [0.28, 0.45, -0.68],
            [0.45, 0.30, -0.75],
            [0.545, -0.23, -0.83]
          ];
          addMesh(createSweptBeamGeo(frontArch, 0.024, 0.026, false), strutMat);
          for (const side of [-1, 1]) {
            addMesh(createSweptBeamGeo([
              [side * 0.28, 0.45, -0.68],
              [side * 0.34, 0.48, -0.10],
              [side * 0.36, 0.44, 0.50]
            ], 0.019, 0.019, false), strutMat);
            // Twin dials, one each side
            mountScope({ key: 'z95sc' + side, side, shape: 'cyl', pair: side < 0 });
            // Solid straight horizontal Incom wing connecting fuselage (|x|=0.62) to wingtip (|x|=1.58).
            const z95Wing = createTaperedWingGeo(
              [side * 0.62, -0.22, -0.58],
              [side * 0.62, -0.22, 0.55],
              [side * 1.58, -0.22, 0.25],
              [side * 1.58, -0.22, -0.42],
              0.055
            );
            addMesh(z95Wing, hullMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
            // Wingtip laser cannon bolted directly onto wingtip (aligned to EaW muzzles [±0.65, -0.09, 0])
            addMesh(new THREE.CylinderGeometry(0.018, 0.028, 1.85, 8).rotateX(-Math.PI / 2), trimMat, side * 1.58, -0.22, -1.25, 0, 0, 0, this.procedural, { exterior: true });
          }
          // Connected sleek Incom Z-95 nose cone tapering forward from z = -0.80 to -2.38
          const z95Nose = new THREE.CylinderGeometry(0.09, 0.26, 1.60, 8);
          z95Nose.rotateY(Math.PI / 8);
          z95Nose.scale(1.12, 1.0, 0.72);
          z95Nose.rotateX(-Math.PI / 2);
          addMesh(z95Nose, hullMat, 0, -0.36, -1.58, -0.035, 0, 0, this.procedural, { exterior: true });
        } else if (variant === 'rebel_falcon') {
          // Millennium Falcon (YT-1300): conical multi-pane greenhouse cockpit + asymmetric port saucer & twin cargo mandibles.
          const gOut = makeRegularPoly(12, 0.42, 0.40, 0, 0.06, Math.PI / 12);
          const gIn = makeRegularPoly(12, 0.36, 0.34, 0, 0.06, Math.PI / 12);
          addMesh(createExtrudedFrameGeo(gOut, gIn, 0.044, 0.006), strutMat, 0, 0, -0.82);
          // Radial conical YT-1300 greenhouse mullions sweeping from front circular frame back to rear canopy hoop
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
            if (Math.sin(a) < -0.55) continue; // keep bottom dash clear
            addMesh(createSweptBeamGeo([
              [Math.cos(a) * 0.39, 0.06 + Math.sin(a) * 0.37, -0.80],
              [Math.cos(a) * 0.54, 0.06 + Math.sin(a) * 0.46, -0.18],
              [Math.cos(a) * 0.48, 0.06 + Math.sin(a) * 0.42, 0.48]
            ], 0.015, 0.017, false), strutMat);
          }
          mountScope({ key: 'yt_sc', side: -1 });
          // Overhead YT-1300 switch console physically braced between upper greenhouse mullions
          addMesh(new THREE.BoxGeometry(0.46, 0.048, 0.16), cowlMat, 0, 0.43, -0.44, 0.18, 0, 0);
          addMesh(new THREE.PlaneGeometry(0.36, 0.034), consoleMat, 0, 0.418, -0.356, 0.18, 0, 0);
          // Asymmetric starboard-mounted cockpit perspective: port corridor neck + curved YT-1300 saucer hull + twin forward mandibles.
          addMesh(new THREE.BoxGeometry(0.72, 0.36, 0.92), trimMat, -1.14, -0.26, -0.25, 0, 0.18, 0, this.procedural, { exterior: true });
          // Curved YT-1300 primary saucer disc flank visible on the port (left) side
          addMesh(new THREE.CylinderGeometry(1.18, 1.24, 0.34, 18), hullMat, -2.05, -0.30, -0.35, 0, 0, 0, this.procedural, { exterior: true });
          // Twin forward YT-1300 cargo mandibles extending forward to port (with central docking notch between them.)
          const innerMand = createTaperedWingGeo(
            [-1.12, -0.34, -0.95],
            [-1.56, -0.34, -0.95],
            [-1.52, -0.38, -3.25],
            [-1.24, -0.38, -3.25],
            0.16
          );
          const outerMand = createTaperedWingGeo(
            [-1.82, -0.34, -0.95],
            [-2.28, -0.34, -0.95],
            [-2.06, -0.38, -3.25],
            [-1.78, -0.38, -3.25],
            0.16
          );
          addMesh(innerMand, hullMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
          addMesh(outerMand, hullMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
          // Port docking ring collar detail
          addMesh(new THREE.CylinderGeometry(0.24, 0.24, 0.10, 12), trimMat, -1.65, -0.14, -1.65, 0, 0, 0, this.procedural, { exterior: true });
        } else {
          // --- X-WING T-65 (rebel_xwing) ---
          const frontArch = [
            [-0.545, -0.23, -0.83],
            [-0.43, 0.34, -0.73],
            [-0.31, 0.46, -0.67],
            [0.31, 0.46, -0.67],
            [0.43, 0.34, -0.73],
            [0.545, -0.23, -0.83]
          ];
          addMesh(createSweptBeamGeo(frontArch, 0.024, 0.028, false), strutMat);
          const innerTrim = [
            [-0.515, -0.22, -0.81],
            [-0.408, 0.325, -0.714],
            [-0.295, 0.438, -0.656],
            [0.295, 0.438, -0.656],
            [0.408, 0.325, -0.714],
            [0.515, -0.22, -0.81]
          ];
          addMesh(createSweptBeamGeo(innerTrim, 0.008, 0.011, false), trimMat);
          for (const side of [-1, 1]) {
            addMesh(createSweptBeamGeo([
              [side * 0.31, 0.46, -0.67],
              [side * 0.35, 0.48, -0.10],
              [side * 0.36, 0.44, 0.50]
            ], 0.020, 0.020, false), strutMat);
          }

          // Targeting computer
          mountScope({ key: 'xscope', side: -1 });

          // T-65 long faceted hexagonal wedge nose extending smoothly from cockpit dash (z = -0.76 to -3.72)
          // Wide hexagonal base embedded cleanly into dash, tapering forward to a sharp sensor tip (rotateX(-PI/2) puts radiusTop forward.).
          const noseGeo = new THREE.CylinderGeometry(0.055, 0.26, 2.65, 6);
          noseGeo.rotateY(Math.PI / 6); // flat top & bottom faces (T-65 hexagonal fuselage cross-section)
          noseGeo.scale(1.22, 1.0, 0.72); // wider, lower sleek profile instead of a tall round tube
          noseGeo.rotateX(-Math.PI / 2);
          addMesh(noseGeo, hullMat, 0, -0.345, -2.08, -0.042, 0, 0, this.procedural, { exterior: true });
          const tipGeo = new THREE.CylinderGeometry(0.020, 0.055, 0.36, 6);
          tipGeo.rotateY(Math.PI / 6);
          tipGeo.scale(1.18, 1.0, 0.72);
          tipGeo.rotateX(-Math.PI / 2);
          addMesh(tipGeo, cowlMat, 0, -0.405, -3.57, -0.042, 0, 0, this.procedural, { exterior: true });
          // Red-leader dorsal stripe plate flush along the flat top facet of the T-65 nose (zero gap, zero Z-fighting)
          addMesh(new THREE.BoxGeometry(0.11, 0.012, 2.08), trimMat, 0, -0.252, -1.96, -0.071, 0, 0, this.procedural, { exterior: true });

          // FULL CONNECTED 3D S-FOIL WINGS + 4 TURBINE INTAKE NACELLES + MUZZLE-ALIGNED KX9 LASER CANNONS.
          // Real EaW X-Wing muzzles: upper [±0.49, +0.08, -0.09], lower [±0.49, -0.30, -0.09]
          for (const side of [-1, 1]) {
            for (const ud of [-1, 1]) {
              const tipY = ud > 0 ? 0.24 : -0.62;
              const rootY = ud > 0 ? -0.16 : -0.30;
              // Solid 3D S-foil wing sweeping cleanly from fuselage root (|x|=0.62, z=-0.35..+0.85) to wingtip (|x|=1.58, z=-0.65..+0.45).
              const sFoilGeo = createTaperedWingGeo(
                [side * 0.62, rootY, -0.32],
                [side * 0.62, rootY, 0.88],
                [side * 1.58, tipY, 0.45],
                [side * 1.58, tipY, -0.55],
                0.048
              );
              addMesh(sFoilGeo, hullMat, 0, 0, 0, 0, 0, 0, this.procedural, { exterior: true });
              // Cylindrical Incom 4L4 turbine intake nacelle mounted cleanly at the wing root
              addMesh(new THREE.CylinderGeometry(0.11, 0.12, 0.82, 12).rotateX(-Math.PI / 2), trimMat, side * 0.72, rootY + ud * 0.06, 0.18, 0, 0, 0, this.procedural, { exterior: true });
              addMesh(new THREE.CylinderGeometry(0.085, 0.085, 0.04, 12).rotateX(-Math.PI / 2), darkRecessMat, side * 0.72, rootY + ud * 0.06, -0.235);
              // Full-length KX9 laser cannon physically bolted to the outer S-foil wingtip (z = +0.25 to -2.48).
              addMesh(new THREE.CylinderGeometry(0.022, 0.032, 1.35, 8).rotateX(-Math.PI / 2), cowlMat, side * 1.58, tipY, -0.65, 0, 0, 0, this.procedural, { exterior: true });
              addMesh(new THREE.CylinderGeometry(0.015, 0.022, 1.35, 8).rotateX(-Math.PI / 2), trimMat, side * 1.58, tipY, -1.85, 0, 0, 0, this.procedural, { exterior: true });
              addMesh(new THREE.BoxGeometry(0.055, 0.018, 0.16), hullMat, side * 1.58, tipY, -2.52, 0, 0, 0, this.procedural, { exterior: true });
            }
          }

          // R2 Astromech Dome silhouette behind the pilot seat (visible when looking back in free-look)
          const r2Tex = CockpitView.makePanelTexture('r2dome');
          const r2Mat = getMat('r2dome', { map: r2Tex, color: 0xffffff, vertexColors: true });
          addMesh(new THREE.SphereGeometry(0.22, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), r2Mat, 0, 0.16, 0.72, 0, Math.PI, 0, this.procedural, { exterior: true });
          addMesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 16), r2Mat, 0, 0.10, 0.72, 0, Math.PI, 0, this.procedural, { exterior: true });
        }
      }
    }
  }

  update(camera, active, yawRate = 0, pitchRate = 0, dt = 1 / 60, scene = null, shipQuat = null, rollRate = 0, shipType = '', accelNorm = 0, boostVisual = 0, mfdState = null) {
    if (!camera) return;
    if (scene && this.root.parent !== scene) {
      scene.add(this.root);
    } else if (!scene && this.camera !== camera) {
      this.camera = camera;
      camera.add(this.root);
    }
    if (active) {
      this.buildProceduralCockpit(shipType);
      if (!this.mfdMesh) this.initMfdScreens();
      this.procedural.visible = true;
    }
    this.root.visible = !!active;
    if (!active) return;

    // Update live cockpit MFD screens at ~8 Hz (cuts WebGPU CanvasTexture readback bandwidth in half)
    this.mfdTimer += dt;
    if (this.mfdMesh && this.mfdTimer >= 0.125) {
      this.mfdTimer = 0;
      this.drawMfdScreens(mfdState);
    }

    // The targeting computers, at 20 Hz, and all of them from the one solution
    this.scopeTimer += dt;
    if (this.scopes.length && this.scopeTimer >= 0.05) {
      this.scopeTimer = 0;
      const q = shipQuat || camera.quaternion,
        sol = scopeSolution(mfdState, camera.position, q),
        time = performance.now() / 1000,
        roll = mfdState?.fighter?.roll || 0;
      for (const sc of this.scopes) {
        // (with no target, a screen nothing moves on need not be drawn again)
        if (!sol && sc.blank && !sc.style.moves) continue;
        sc.blank = !sol;
        drawScope(sc.ctx, sc.style, sol, time, roll);
        sc.tex.needsUpdate = true;
      }
    }

    // Smooth G-force / angular inertia sway + longitudinal accel/decel punch + subtle boost rumble.
    const targetX = Math.max(-0.025, Math.min(0.025, -yawRate * 0.018));
    const targetY = Math.max(-0.02, Math.min(0.02, -pitchRate * 0.015));
    const targetZ = Math.max(-0.04, Math.min(0.05, -accelNorm * 0.042 - boostVisual * 0.018));
    const targetRoll = Math.max(-0.032, Math.min(0.032, rollRate * 0.024));
    const k = Math.min(1, 1 - Math.exp(-10 * dt));
    this.swayX += (targetX - this.swayX) * k;
    this.swayY += (targetY - this.swayY) * k;
    this.swayZ += (targetZ - this.swayZ) * k;
    this.swayRoll += (targetRoll - this.swayRoll) * k;

    const rumble = boostVisual > 0.05 ? boostVisual * 0.0028 : 0;
    const rx = rumble ? Math.sin(performance.now() * 0.09) * rumble : 0;
    const ry = rumble ? Math.cos(performance.now() * 0.11) * rumble : 0;

    if (scene) {
      this.root.position.copy(camera.position);
      // Lock cockpit to the ship's orientation so Free-Look rotates only the pilot's head.
      this.root.quaternion.copy(shipQuat || camera.quaternion);
      this.interior.position.set(this.swayX + rx, this.swayY + ry, this.swayZ);
      this.interior.rotation.set(0, 0, this.swayRoll);
      this.root.updateMatrixWorld(true);
    } else {
      this.root.position.set(this.swayX + rx, this.swayY + ry, this.swayZ);
      this.interior.position.set(0, 0, 0);
      this.interior.rotation.set(0, 0, this.swayRoll);
      this.root.updateMatrixWorld(true);
    }
  }
}
