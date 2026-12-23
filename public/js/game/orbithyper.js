// The way out of hyperspace as seen from inside a transport coming in to the space battle (see orbitride.js): the
// troop bay's windows full of the hyperspace tunnel (star streaks rushing past, the tunnel's blue light turning
// round them) while the transport is still out in hyperspace, the streaks stretching as it drops out, then a
// flash and the streaks shrinking back to stars as it comes out among the fleets. Drawn in the space game's own
// scene round the eye (its own three.js), along the transport's way in. It follows the transport's own arrival
// (the space game's hyperspace frames, see sim.js HYPER): `f` frames into it, shown from `show` on.
//  - streaks: how many, from `inner` to `outer` times the bay's length off the way, `length` times its length
//    long at the most, rushing past at `speed` times its length a second (`drop` times faster dropping out)
//  - tunnel: the turning blue light, `turn` turns a second
//  - out: how many frames after the transport comes out the streaks take to shrink away; flash: how many the flash
//    takes to fade, and how bright it starts
//  - drop: the frames before `show` in which the transport drops out (the streaks stretch)

const HYPER_VIEW = {
  streaks: 420,
  inner: 1.4,
  outer: 9,
  length: 30,
  speed: 60,
  dropSpeed: 4,
  tunnel: { radius: 7, length: 200, turn: 0.35, opacity: 1 },
  out: 14,
  flash: { frames: 8, peak: 0.85 },
  drop: 10
};

// a streaky tunnel texture: the deep blue of hyperspace with bright bands along the way (drawn along x, round the
// tunnel along y: the canvas is turned, a cylinder's texture running round it first)
function tunnelTexture(THREE) {
  const W = 512,
    H = 128,
    cv = document.createElement('canvas');
  cv.width = H;
  cv.height = W;
  const x = cv.getContext('2d');
  x.setTransform(0, 1, 1, 0, 0, 0);
  const bg = x.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#06102e');
  bg.addColorStop(0.5, '#0d2260');
  bg.addColorStop(1, '#06102e');
  x.fillStyle = bg;
  x.fillRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) {
    const v = Math.random() * H,
      g = x.createLinearGradient(0, v - 6, 0, v + 6);
    g.addColorStop(0, 'rgba(60,110,230,0)');
    g.addColorStop(0.5, `rgba(70,${120 + Math.random() * 60},255,${0.2 + Math.random() * 0.3})`);
    g.addColorStop(1, 'rgba(60,110,230,0)');
    x.fillStyle = g;
    x.fillRect(0, v - 6, W, 12);
  }
  for (let i = 0; i < 260; i++) {
    const u = Math.random() * W,
      v = Math.random() * H,
      len = 16 + Math.random() * 90,
      a = 0.35 + Math.random() * 0.65,
      g = x.createLinearGradient(u, 0, u + len, 0);
    g.addColorStop(0, 'rgba(120,170,255,0)');
    g.addColorStop(0.5, `rgba(${190 + Math.random() * 65},${215 + Math.random() * 40},255,${a})`);
    g.addColorStop(1, 'rgba(120,170,255,0)');
    x.fillStyle = g;
    x.fillRect(u, v, len, 1 + Math.random() * 2);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 10);
  return t;
}

// the light at the tunnel's far end: white in the middle, through blue, out to nothing
function glowTexture(THREE) {
  const N = 128,
    cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const x = cv.getContext('2d'),
    g = x.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(190,220,255,0.9)');
  g.addColorStop(0.6, 'rgba(60,110,240,0.5)');
  g.addColorStop(1, 'rgba(20,50,160,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, N, N);
  return new THREE.CanvasTexture(cv);
}

export class HyperView {
  // THREE: the space game's own; scene: its scene; size: the troop bay's length (space units)
  constructor(THREE, scene, size) {
    this.THREE = THREE;
    this.scene = scene;
    this.size = size;
    const V = HYPER_VIEW,
      N = V.streaks;
    this.root = new THREE.Group();
    this.root.frustumCulled = false;
    // the streaks: each its angle round the way, its distance off it and its place along it (0..1 of the way)
    this.lines = Array.from({ length: N }, () => ({ a: Math.random() * Math.PI * 2, r: V.inner + Math.random() ** 1.6 * (V.outer - V.inner), s: Math.random(), w: 0.5 + Math.random() * 0.5 }));
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(N * 6);
    this.col = new Float32Array(N * 6);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.streaks = new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })
    );
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 2;
    // the tunnel: an open cylinder along the way, seen from inside
    const T = V.tunnel;
    this.tex = tunnelTexture(THREE);
    const cyl = new THREE.CylinderGeometry(T.radius, T.radius, T.length, 32, 1, true);
    cyl.rotateZ(-Math.PI / 2);
    this.tunnel = new THREE.Mesh(
      cyl,
      new THREE.MeshBasicMaterial({ map: this.tex, side: THREE.BackSide, transparent: true, opacity: 0, depthWrite: false, fog: false })
    );
    this.tunnel.frustumCulled = false;
    this.tunnel.renderOrder = 1;
    this.tunnel.scale.setScalar(size);
    // the light at its far end
    this.glowTex = glowTexture(THREE);
    const cap = new THREE.CircleGeometry(T.radius * 1.05, 32);
    cap.rotateY(-Math.PI / 2);
    cap.translate(T.length / 2 - 1, 0, 0);
    this.glow = new THREE.Mesh(cap, new THREE.MeshBasicMaterial({ map: this.glowTex, transparent: true, opacity: 0, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    this.glow.frustumCulled = false;
    this.glow.renderOrder = 1;
    this.glow.scale.setScalar(size);
    // the flash on coming out: a sphere round the eye, over everything
    this.flash = new THREE.Mesh(
      new THREE.SphereGeometry(size * 0.6, 16, 8),
      new THREE.MeshBasicMaterial({ color: 0xdfeaff, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false })
    );
    this.flash.renderOrder = 1e6;
    this.flash.frustumCulled = false;
    this.root.add(this.tunnel, this.glow, this.streaks, this.flash);
    scene.add(this.root);
    this.t = 0;
  }

  // Each frame: the way in (radians), the transport's hyperspace frames so far and the one it comes out on (f null
  // once it is out), dt (real seconds). False once there is nothing left to draw.
  step(heading, f, show, dt) {
    const V = HYPER_VIEW,
      L = this.size;
    this.t += dt;
    // how much of the tunnel there is (1 in hyperspace, down to 0 coming out), how fast the streaks rush past,
    // how long they are, the flash
    let k = 1,
      speed = V.speed,
      stretch = 0.45,
      flash = 0;
    if (f === null) k = 0;
    else if (f < show - V.drop) stretch = 0.45;
    else if (f < show) {
      const d = (f - (show - V.drop)) / V.drop;
      stretch = 0.45 + d * 0.55;
      speed *= 1 + d * (V.dropSpeed - 1);
    } else {
      const o = (f - show) / V.out;
      k = Math.max(0, 1 - o);
      stretch = k;
      speed *= Math.max(0.05, k * k);
      flash = Math.max(0, 1 - (f - show) / V.flash.frames) * V.flash.peak;
    }
    this.root.visible = k > 0.001 || flash > 0.001;
    if (!this.root.visible) return false;
    this.root.rotation.set(0, 0, heading);
    // the streaks: along +x (the way in), rushing past toward -x
    const N = this.lines.length,
      span = V.length * L * 2,
      P = this.pos,
      C = this.col;
    for (let i = 0; i < N; i++) {
      const s = this.lines[i];
      s.s = (s.s - (speed * L * dt) / span) % 1;
      if (s.s < 0) s.s += 1;
      const along = (s.s - 0.5) * span,
        len = Math.max(L * 0.02, V.length * L * stretch * s.w),
        ry = Math.cos(s.a) * s.r * L,
        rz = Math.sin(s.a) * s.r * L,
        j = i * 6,
        // brighter near the eye, fading far along the way
        b = Math.min(1, k * (1.4 - Math.abs(s.s - 0.5) * 2) * s.w);
      P[j] = along;
      P[j + 1] = ry;
      P[j + 2] = rz;
      P[j + 3] = along + len;
      P[j + 4] = ry;
      P[j + 5] = rz;
      C[j] = 0.7 * b;
      C[j + 1] = 0.82 * b;
      C[j + 2] = 1 * b;
      C[j + 3] = b;
      C[j + 4] = b;
      C[j + 5] = b;
    }
    this.streaks.geometry.attributes.position.needsUpdate = true;
    this.streaks.geometry.attributes.color.needsUpdate = true;
    // the tunnel's light turning round the way and rushing along it
    this.tex.offset.set(this.t * V.tunnel.turn, (this.run = (this.run || 0) + speed * dt) / (V.tunnel.length / 10));
    this.tunnel.material.opacity = V.tunnel.opacity * k;
    this.glow.material.opacity = k;
    this.flash.material.opacity = flash;
    return true;
  }

  // round the eye as it is drawn (each render: the transport moves far between frames dropping out)
  place(eye) {
    this.root.position.set(eye.x, eye.y, eye.z);
    this.root.updateMatrixWorld(true);
  }

  dispose() {
    this.scene.remove(this.root);
    this.streaks.geometry.dispose();
    this.streaks.material.dispose();
    this.tunnel.geometry.dispose();
    this.tunnel.material.dispose();
    this.glow.geometry.dispose();
    this.glow.material.dispose();
    this.glowTex.dispose();
    this.flash.geometry.dispose();
    this.flash.material.dispose();
    this.tex.dispose();
  }
}
