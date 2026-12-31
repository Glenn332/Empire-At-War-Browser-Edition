// Orbital Battlefront: the cloud deck between the space battle and the land battle, as banks of cloud the craft
// flies down into (or climbs up out of), seen the same way on either side of the hand-over (see orbitentry.js).
//  - the deck uses a fixed world scale for fighters and cabin clearance for shuttle rides. Banks wrap at the
//    edge of the field and fill a layer `deck` scale units thick, denser low down with a flat
//    underside and billowing tops
//  - where the eye is in it is its height in the deck: 0 its underside, 1 its top (above 1: looking down on it,
//    below 0: under it, the banks overhead)
//  - the banks come in heaps of `heap` cards `spread` times `inner` about each other (`lift` of the deck up or down),
//    each card turned at most `roll` (radians) about the line of sight
//  - a bank is never drawn nearer the eye than `near` times `inner` (the craft's walls and windows stay clear of
//    it), thins away toward the field's rim and fades out `close` times `inner` in front of the eye as it streams
//    past
// One mesh of camera-facing cards, drawn far to near; each card's own opacity is a row of the texture (LEVELS rows
// from faint to full), so either renderer draws it with a plain textured material.
const CLOUD = { scale: 72, count: 240, heap: 6, spread: 2.6, lift: 0.12, roll: 0.22, deck: 8, wide: 30, size: [3, 7], near: 1.05, close: 2.2, lost: 0.9, deep: 4, seed: 7 };

const LEVELS = 16,
  KINDS = 4,
  CELL = 128;

const smooth = (a, b, v) => {
  const k = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The banks' texture: KINDS shapes across, each LEVELS times down from faint to full. A shape is a heap of cloud:
// soft lumps piled into a dome over a flat base (the wider kinds lower and longer), lit from above, grey toward the
// base, its edges broken up.
function cloudTexture(T, doc) {
  const canvas = doc.createElement('canvas');
  canvas.width = CELL * KINDS;
  canvas.height = CELL * LEVELS;
  const g = canvas.getContext('2d'),
    rand = rng(CLOUD.seed),
    one = doc.createElement('canvas');
  one.width = one.height = CELL;
  const o = one.getContext('2d'),
    base = 0.7;
  for (let k = 0; k < KINDS; k++) {
    o.globalCompositeOperation = 'source-over';
    o.clearRect(0, 0, CELL, CELL);
    const flat = k / (KINDS - 1),
      half = 0.3 + 0.12 * flat,
      tall = 0.42 - 0.2 * flat,
      n = 46;
    for (let i = 0; i < n; i++) {
      // (a lump on the dome: its top highest in the middle, lower toward the ends; the big ones first, low down)
      const x = 0.5 + (rand() * 2 - 1) * half,
        across = (x - 0.5) / half,
        crown = base - tall * Math.pow(Math.max(0, 1 - across * across), 0.7) * (0.6 + 0.4 * rand()),
        y = crown + (base - crown) * Math.pow(rand(), 0.6),
        r = (0.045 + rand() * 0.075) * (1.25 - 0.5 * (i / n)),
        lit = Math.max(0, Math.min(1, (y - (base - tall)) / tall)),
        shade = Math.round(255 - 78 * lit * lit),
        grad = o.createRadialGradient(x * CELL, (y - r * 0.35) * CELL, 0, x * CELL, y * CELL, r * CELL);
      grad.addColorStop(0, `rgba(${shade},${shade},${shade},0.75)`);
      grad.addColorStop(0.6, `rgba(${shade},${shade},${shade},0.45)`);
      grad.addColorStop(1, `rgba(${shade},${shade},${shade},0)`);
      o.fillStyle = grad;
      o.fillRect(0, 0, CELL, CELL);
    }
    // (its edges broken up: small bites taken out round about)
    o.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 40; i++) {
      const x = rand(),
        y = rand() * base * 1.05,
        r = 0.015 + rand() * 0.035,
        grad = o.createRadialGradient(x * CELL, y * CELL, 0, x * CELL, y * CELL, r * CELL);
      grad.addColorStop(0, 'rgba(0,0,0,0.25)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      o.fillStyle = grad;
      o.fillRect(0, 0, CELL, CELL);
    }
    // (a flat base: what hangs below it fades out quickly)
    o.globalCompositeOperation = 'destination-in';
    const cut = o.createLinearGradient(0, (base - 0.04) * CELL, 0, (base + 0.07) * CELL);
    cut.addColorStop(0, 'rgba(0,0,0,1)');
    cut.addColorStop(1, 'rgba(0,0,0,0)');
    o.fillStyle = cut;
    o.fillRect(0, 0, CELL, CELL);
    for (let l = 0; l < LEVELS; l++) {
      g.globalAlpha = (l + 1) / LEVELS;
      g.drawImage(one, k * CELL, l * CELL);
    }
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  return tex;
}

export class CloudDeck {
  // T: the three.js to build with, realm: the window whose arrays its renderer takes, doc: its document
  constructor(T, realm, doc) {
    const rand = rng(CLOUD.seed + 1),
      n = CLOUD.count;
    this.T = T;
    this.banks = [];
    // (in heaps of `heap` cards, with clear air between: each heap somewhere in the field, its cards about it)
    for (let i = 0; i < n; i += CLOUD.heap) {
      const cx = rand() * 2 - 1,
        cy = rand() * 2 - 1,
        // (more of them low down: a flat underside, its tops billowing up thinner)
        ch = 1 - Math.sqrt(rand()),
        spread = CLOUD.spread / CLOUD.wide;
      for (let j = 0; j < CLOUD.heap && i + j < n; j++) {
        this.banks.push({
          x: cx + (rand() * 2 - 1) * spread,
          y: cy + (rand() * 2 - 1) * spread,
          h: Math.max(0, Math.min(1, ch + (rand() * 2 - 1) * CLOUD.lift)),
          size: CLOUD.size[0] + rand() * (CLOUD.size[1] - CLOUD.size[0]),
          kind: Math.floor(rand() * KINDS),
          // (turned a little only: lit from above, flat below)
          roll: (rand() * 2 - 1) * CLOUD.roll,
          alpha: 0.55 + rand() * 0.45,
          // where it is from the eye this frame (wx, wy, wz), how far in front (depth), how strongly drawn (seen)
          // and how far drawn in from past the camera's reach (pull)
          wx: 0,
          wy: 0,
          wz: 0,
          depth: 0,
          seen: 0,
          pull: 1
        });
      }
    }
    this.order = [];
    const geo = new T.BufferGeometry(),
      index = new realm.Uint16Array(n * 6);
    for (let i = 0; i < n; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    geo.setAttribute('position', new T.BufferAttribute(new realm.Float32Array(n * 12), 3));
    geo.setAttribute('uv', new T.BufferAttribute(new realm.Float32Array(n * 8), 2));
    geo.setIndex(new T.BufferAttribute(index, 1));
    geo.setDrawRange(0, 0);
    this.material = new T.MeshBasicMaterial({ map: cloudTexture(T, doc), transparent: true, depthWrite: false, fog: false });
    this.mesh = new T.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 40;
    this.mesh.visible = false;
    // (the cards' corners about the eye's view, kept from frame to frame)
    this.right = new T.Vector3();
    this.up = new T.Vector3();
    this.fwd = new T.Vector3();
    this.normal = new T.Vector3();
  }

  // The surface uses a different origin, bearing and unit scale. Carry the
  // seeded banks across in camera-clearance units, then track local travel.
  followDeck(previous, bearing) {
    this.anchor = previous ? {
      x: previous.x, y: previous.y, cosine: Math.cos(bearing), sine: Math.sin(bearing), eye: null
    } : null;
  }

  // Shown in `scene` round `camera` (its position the eye): the eye `at` its height in the deck, `inner` what the
  // craft keeps clear round it, `amount` how much of the cloud there is (0 to 1), `tint` its colour (r, g, b),
  // `far` the camera's reach (banks past it are drawn nearer along the line of sight, as large to the eye), `reach`
  // the air's (banks past it are lost in the cloud: `lost` of them gone by `deep` times as far).
  draw(scene, camera, at, inner, amount, tint, far = Infinity, reach = Infinity, cloudHeight = null, unitScale = 1) {
    const mesh = this.mesh;
    if (!(amount > 0.004) || !(inner > 0)) {
      mesh.visible = false;
      return;
    }
    if (mesh.parent !== scene) scene.add(mesh);
    mesh.visible = true;
    this.material.color.setRGB(tint[0], tint[1], tint[2]);
    // During manual flight the camera can swing through the whole chase
    // distance on a pull-up. Keep the banks at fixed world positions and sizes.
    const scale = cloudHeight == null ? inner : CLOUD.scale * unitScale;
    const eye = camera.position,
      e = camera.matrixWorld.elements,
      R = this.right.set(e[0], e[1], e[2]).normalize(),
      U = this.up.set(e[4], e[5], e[6]).normalize(),
      F = this.fwd.set(-e[8], -e[9], -e[10]).normalize(),
      wide = scale * CLOUD.wide,
      deck = scale * CLOUD.deck,
      near = inner * CLOUD.near,
      close = inner * CLOUD.close,
      keep = far * 0.9,
      order = this.order;
    const anchor = this.anchor;
    let fieldX = eye.x, fieldY = eye.y;
    if (anchor) {
      anchor.eye ||= eye.clone();
      const dx = eye.x - anchor.eye.x, dy = eye.y - anchor.eye.y;
      fieldX = anchor.x * scale + dx * anchor.cosine + dy * anchor.sine;
      fieldY = anchor.y * scale + dy * anchor.cosine - dx * anchor.sine;
    }
    this.x = fieldX / scale;
    this.y = fieldY / scale;
    order.length = 0;
    for (const b of this.banks) {
      // (each bank's place across the field held still in the world, the field wrapping round the eye)
      let x = b.x * wide - (fieldX % (2 * wide)),
        y = b.y * wide - (fieldY % (2 * wide));
      x -= Math.round(x / (2 * wide)) * 2 * wide;
      y -= Math.round(y / (2 * wide)) * 2 * wide;
      if (anchor) {
        const previousX = x;
        x = previousX * anchor.cosine - y * anchor.sine;
        y = previousX * anchor.sine + y * anchor.cosine;
      }
      const z = cloudHeight == null ? (b.h - at) * deck : cloudHeight - eye.z + (b.h - 0.5) * deck,
        depth = x * F.x + y * F.y + z * F.z,
        size = b.size * scale,
        // (thinning toward the field's rim and toward the deck's top, out of the way in front of the eye)
        rim = 1 - smooth(0.55, 1, Math.hypot(x, y) / wide),
        top = 1 - smooth(0.6, 1, b.h) * 0.6,
        by = smooth(near + size * 0.15, close + size * 0.25, depth),
        lost = Number.isFinite(reach) ? 1 - CLOUD.lost * smooth(reach, reach * CLOUD.deep, depth) : 1,
        seen = b.alpha * rim * top * by * lost * amount;
      if (seen < 0.5 / LEVELS || depth < near) continue;
      // (the whole card within the camera's reach: one that faces the eye from off to the side has corners farther on
      // than its middle)
      const past = cloudHeight == null ? 0 : (size * Math.SQRT1_2 * Math.sqrt(Math.max(0, x * x + y * y + z * z - depth * depth))) / Math.hypot(x, y, z),
        pull = depth + past > keep ? keep / (depth + past) : 1;
      b.wx = x * pull;
      b.wy = y * pull;
      b.wz = z * pull;
      b.pull = pull;
      b.depth = depth;
      b.seen = seen;
      order.push(b);
    }
    order.sort((a, b) => b.depth - a.depth);
    const geo = mesh.geometry,
      P = geo.attributes.position.array,
      UV = geo.attributes.uv.array,
      du = 1 / KINDS,
      dv = 1 / LEVELS,
      pad = 0.5 / CELL;
    for (let i = 0; i < order.length; i++) {
      const b = order[i];
      if (cloudHeight != null) {
        // Face the observer from the bank, independent of cockpit pitch and roll.
        const normal = this.normal.set(-b.wx, -b.wy, -b.wz).normalize();
        R.set(-normal.y, normal.x, 0);
        if (R.lengthSq() < 1e-8) R.set(1, 0, 0);
        else R.normalize();
        U.crossVectors(normal, R);
      }
      const h = (b.size * scale * b.pull) / 2,
        c = Math.cos(b.roll) * h,
        s = Math.sin(b.roll) * h,
        // (its corners in the view's plane, the card turned its own way about the line of sight)
        ax = R.x * c + U.x * s,
        ay = R.y * c + U.y * s,
        az = R.z * c + U.z * s,
        bx = U.x * c - R.x * s,
        by = U.y * c - R.y * s,
        bz = U.z * c - R.z * s,
        cx = eye.x + b.wx,
        cy = eye.y + b.wy,
        cz = eye.z + b.wz,
        p = i * 12;
      P[p] = cx - ax - bx;
      P[p + 1] = cy - ay - by;
      P[p + 2] = cz - az - bz;
      P[p + 3] = cx + ax - bx;
      P[p + 4] = cy + ay - by;
      P[p + 5] = cz + az - bz;
      P[p + 6] = cx + ax + bx;
      P[p + 7] = cy + ay + by;
      P[p + 8] = cz + az + bz;
      P[p + 9] = cx - ax + bx;
      P[p + 10] = cy - ay + by;
      P[p + 11] = cz - az + bz;
      // (its row: how strongly it is drawn; the texture's rows run top down, its v bottom up)
      const level = Math.max(0, Math.min(LEVELS - 1, Math.round(b.seen * LEVELS) - 1)),
        u0 = b.kind * du + pad,
        u1 = (b.kind + 1) * du - pad,
        v1 = 1 - level * dv - pad,
        v0 = 1 - (level + 1) * dv + pad,
        q = i * 8;
      UV[q] = u0;
      UV[q + 1] = v0;
      UV[q + 2] = u1;
      UV[q + 3] = v0;
      UV[q + 4] = u1;
      UV[q + 5] = v1;
      UV[q + 6] = u0;
      UV[q + 7] = v1;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.uv.needsUpdate = true;
    geo.setDrawRange(0, order.length * 6);
  }

  hide() {
    this.mesh.visible = false;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.map?.dispose();
    this.material.dispose();
  }
}
