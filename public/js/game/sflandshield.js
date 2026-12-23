// The shield over a ground base's command center (sflandraid.js domeOf): a dome of energy that stops shots and destroys
// craft until the base's shield generators are gone. Drawing only: what it stops is sflandhit.js's and sfordnance.js's,
// by the same ball. It is made of what the ground game's own base shields are (their web of energy and its stirring, from
// the player's game files or the mod's), but clear in the middle and bright at the rim, as it is flown at from the side,
// over snow and bright sky too, and is deadly.
import * as THREE from 'three';
import { db } from '../gamedata.js';
import { loadTexture } from '../dds.js';
import { getModelData, preloadModels } from '../model.js';

const HITS = 6, // ripples at once
  RIPPLE = 0.8, // how long the least of them lasts (s)
  FALL = 1.5, // how long it takes to burn away (s)
  STRIP = [0.86, 0.94, 0.98, 1, 1.02, 1.06, 1.14, 1.3, 1.5, 1.75, 2, 2.2]; // the light it throws on the ground, by its radius

// (gpu/programs-sf.js has its twin for WebGPU: change both together)
const VERT = `
  varying vec3 vN, vP; varying vec2 vF;
  void main() { vN = position; vF = uv; vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAG = `
  uniform vec3 tint; uniform vec4 look; uniform vec4 h0, h1, h2, h3, h4, h5;
  uniform sampler2D web, warp;
  varying vec3 vN, vP; varying vec2 vF;
  float hash(float p) { return fract(sin(p * 127.1) * 43758.5453); }
  float unsteady(float t) { float i = floor(t); return mix(hash(i), hash(i + 1.0), smoothstep(0.0, 1.0, t - i)); }
  float bump(float x) { return exp(-x * x); }
  // (a hit: rings running out from it as far as it is strong, the energy round it stirred up, and a small bright middle)
  vec2 ripple(vec4 h, vec3 n) {
    if (h.w < 0.0) return vec2(0.0);
    float s = length(h.xyz), d = distance(n, h.xyz / s), k = 1.0 - h.w, e = 1.0 - k * k, w = 0.008 + 0.05 * s;
    return vec2((bump((d - s * e) / w) + 0.6 * bump((d - s * e * 0.62) / w)) * k + 0.8 * bump(d / (s * 0.2)) * k * k * k, bump(d / (s * 0.9)) * k);
  }
  void main() {
    float t = look.x, weak = look.z, fall = look.w, lit = look.y * mix(1.0, 0.5 + 0.5 * unsteady(t * 9.0), weak);
    vec3 n = normalize(vN);
    float s = dot(n, normalize(cameraPosition - vP)), f = 1.0 - abs(s);
    vec2 q = n.xy / (1.0 + n.z);
    float band = floor(n.z * 16.0 + t * 2.0);
    q += weak * step(0.8, hash(band + floor(t * 8.0) * 7.0)) * 0.05 * (hash(band) - 0.5);
    vec2 w = texture2D(warp, q * 1.3 + vec2(t * 0.03, -t * 0.021)).xy - 0.5;
    float a1 = texture2D(web, q * 3.4 + w * 0.2 + vec2(t * 0.012, t * 0.02)).r, a2 = texture2D(web, q * 5.3 - w * 0.16 + vec2(0.37 - t * 0.017, t * 0.009)).r;
    float net = smoothstep(0.42, 1.0, a1) * 0.8 + smoothstep(0.45, 1.0, a2) * 0.55;
    float up = max(n.z - vF.x, 0.0), foot = 0.55 * exp(-up * 11.0) + 0.7 * exp(-up * 60.0), rim = f * f * f;
    float sweep = 1.15 - fract(t * 0.13) * 1.5, wave = n.z > sweep ? exp((sweep - n.z) * 9.0) : bump((n.z - sweep) / 0.02);
    vec2 hit = ripple(h0, n) + ripple(h1, n) + ripple(h2, n) + ripple(h3, n) + ripple(h4, n) + ripple(h5, n);
    float a = 0.12 + net * (0.27 + 0.34 * f + 0.3 * wave + 0.7 * hit.y) + rim * 0.6 + foot * 0.6;
    float thin = texture2D(warp, q * 0.33 + vec2(t * 0.05, -t * 0.035)).g + 0.16 * sin(t * 5.0 + n.x * 4.0);
    a *= mix(1.0, 0.22 + 0.78 * smoothstep(0.38, 0.62, thin), weak);
    a += weak * net * 0.75 * exp(-abs(thin - 0.5) * 16.0);
    if (vF.y > 0.5) {
      float d = length(vN) - 1.0, e = (0.85 * exp(-abs(d) * 45.0) + 0.3 * exp(-abs(d) * 8.0)) * lit;
      e = mix(e, 0.9 * bump((d - fall * 1.15) / 0.07) * (1.0 - fall) + e * (1.0 - fall), step(0.0001, fall)) * (1.0 - smoothstep(1.0, 1.2, d));
      gl_FragColor = vec4(mix(tint, vec3(0.8, 0.94, 1.0), clamp(e * 0.8, 0.0, 1.0)) * e, e * 0.8);
      return;
    }
    float burn = fall * 1.55 - 0.5 * (1.0 - n.z) - 0.9 * a1 * a1 - 0.08, edge = fall > 0.0 ? 1.6 * exp(-abs(burn) * 9.0) + 1.1 * exp(-fall * 8.0) : 0.0;
    a = (fall > 0.0 && burn > 0.0 ? 0.0 : a) + edge * (0.35 + net * 0.6);
    a = clamp(a * lit * (s < 0.0 ? 0.5 : 1.0) + min(hit.x, 1.0) * 0.6, 0.0, 0.94);
    vec3 c = mix(tint, vec3(0.82, 0.95, 1.0), clamp(net * (0.2 + 0.35 * f) + rim * f * 0.55 + foot * 0.45 + hit.x + edge * 0.7, 0.0, 1.0));
    gl_FragColor = vec4(c * a, a);
  }`;

// What the base shields of `faction` are made of: their textures and colour, as its own shield generator's model has them.
export async function shieldLook(faction) {
  const own = [...db.types.values()].filter(t => /BASE_SHIELD/i.test(t.str('LandBehavior')) && t.str('Land_Model_Name')),
    type = own.find(t => t.str('Affiliation').toUpperCase().includes(String(faction).toUpperCase())) || own[0],
    model = type?.str('Land_Model_Name');
  if (model) await preloadModels([model]).catch(() => {});
  const p =
      getModelData(model)
        ?.meshes.flatMap(m => m.subs)
        .find(s => /shield/i.test(s.material?.shader || ''))?.material.params || {},
    c = (type?.str('Shield_Normal_Color') || '0.2, 0.2, 0.8').split(/[\s,]+/).map(Number),
    most = Math.max(...c.slice(0, 3)) || 1;
  // (as bright as its colour goes, and a little of the sky's blue in it: on snow the game's own would hardly be seen)
  const tint = new THREE.Color(c[0] / most, c[1] / most, c[2] / most).lerp(new THREE.Color(0, 0.62, 1), 0.45);
  return { web: loadTexture(p.BaseTexture || 'NB_ShieldBase.tga'), warp: loadTexture(p.DistortionTexture || 'NB_ShieldRipple.tga'), tint };
}

export class BaseShield {
  constructor(land, scene, look) {
    this.land = land;
    this.time = 0;
    this.hits = Array.from({ length: HITS }, () => ({ at: new THREE.Vector4(0, 0, 1, -1), life: RIPPLE }));
    this.next = 0;
    this.gone = Infinity; // seconds since it fell
    const D = land.dome;
    this.material = new THREE.ShaderMaterial({
      name: 'sfDome',
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        tint: { value: look.tint },
        look: { value: new THREE.Vector4(0, 1, 0, 0) },
        web: { value: look.web },
        warp: { value: look.warp },
        ...Object.fromEntries(this.hits.map((h, i) => ['h' + i, { value: h.at }]))
      }
    });
    // the dome itself, each point of it with how high it meets the ground below (`uv`.x)
    const ball = new THREE.SphereGeometry(1, 96, 48, 0, Math.PI * 2, 0, Math.PI * 0.6).rotateX(Math.PI / 2),
      P = ball.attributes.position,
      meets = new Map();
    const foot = a => {
      const k = Math.round((a * 96) / (Math.PI * 2));
      if (!meets.has(k)) {
        let z = 0;
        for (let i = 0; i < 4; i++) {
          const c = Math.sqrt(Math.max(0, 1 - z * z));
          z = Math.max(-0.55, Math.min(0.9, (land.surfaceAt(D.x + Math.cos(a) * c * D.r, D.y + Math.sin(a) * c * D.r) - D.z) / D.r));
        }
        meets.set(k, z);
      }
      return meets.get(k);
    };
    for (let i = 0; i < P.count; i++) ball.attributes.uv.setXY(i, foot(Math.atan2(P.getY(i), P.getX(i))), 0);
    // and the light it throws on the ground round it, which lies on the ground as it is
    const N = 144,
      at = [],
      uv = [],
      index = [];
    for (let j = 0; j < STRIP.length; j++)
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2,
          x = Math.cos(a) * STRIP[j],
          y = Math.sin(a) * STRIP[j];
        at.push(x, y, (land.surfaceAt(D.x + x * D.r, D.y + y * D.r) + 2.5 - D.z) / D.r);
        uv.push(0, 1);
        if (j && i) {
          const k = j * (N + 1) + i;
          index.push(k, k - 1, k - N - 1, k - 1, k - N - 2, k - N - 1);
        }
      }
    const strip = new THREE.BufferGeometry();
    strip.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    strip.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    strip.setIndex(index);
    this.meshes = [strip, ball].map((g, k) => {
      const m = new THREE.Mesh(g, this.material);
      m.renderOrder = 3 + k;
      m.visible = false;
      m.position.set(D.x, D.y, D.z);
      m.scale.setScalar(D.r);
      scene.add(m);
      return m;
    });
  }

  // A shot, or a craft, met it at (x, y, z): a ripple as wide as what hit it is strong.
  splash(x, y, z, size = 10) {
    const D = this.land.dome,
      l = Math.hypot(x - D.x, y - D.y, z - D.z) || 1,
      // (a gun's every shot the same: only what blows up on it makes a large one)
      s = size > 40 ? Math.min(0.6, 0.12 + size * 0.0022) : 0.085,
      // (shots that land together make one)
      same = this.hits.find(h => h.at.w >= 0 && h.at.w < 0.45 && Math.abs(h.size - s) < 0.01 && Math.hypot(h.at.x / s - (x - D.x) / l, h.at.y / s - (y - D.y) / l, h.at.z / s - (z - D.z) / l) < s * 0.8);
    if (same) return;
    const h = this.hits[this.next++ % HITS];
    h.size = s;
    h.at.set(((x - D.x) / l) * s, ((y - D.y) / l) * s, ((z - D.z) / l) * s, 0);
    h.life = RIPPLE * (0.7 + s);
  }

  // Whether (x, y, z) is on it.
  on(x, y, z, room = 6) {
    const D = this.land.dome;
    return D.up && Math.abs(Math.hypot(x - D.x, y - D.y, z - D.z) - D.r) < room;
  }

  frame(dt) {
    const D = this.land.dome;
    this.time = (this.time + dt) % 1000;
    for (const h of this.hits) if (h.at.w >= 0 && (h.at.w += dt / h.life) >= 1) h.at.w = -1;
    if (D.up) this.gone = -1;
    // (a page that joins after it fell sees none of it)
    else if (this.gone === -1) this.gone = 0;
    else this.gone += dt;
    const on = D.up || this.gone < FALL;
    for (const m of this.meshes) m.visible = on;
    this.material.uniforms.look.value.set(this.time, 1, D.left < D.of ? 1 : 0, D.up ? 0 : Math.min(1, 0.001 + this.gone / FALL));
  }
}
