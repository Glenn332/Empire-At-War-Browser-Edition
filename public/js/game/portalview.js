// How the portals of <Portals> look (portalrules.js): a round opening across the way of a ship, solid from both sides, its light
// swirling in a ragged rim with a cloud round it that throws off lightning. The hull ends where the plane cuts it. All of it
// follows from the rules, so every page draws the same one. The WebGPU twin is portalFace in gpu/programs-space.js.
import * as THREE from 'three';
import { PICTURE } from './effectcards.js';
import { isBehindPortal, portalLeft, portalOf } from './portalrules.js';
import { HYPER, LOGIC_FPS } from './sim.js';

const OPENS = 0.85; // seconds it takes to open, and to close behind the ship
const CLOSES = 0.9;
const WIDER = 1.32; // than the hull; its ragged edge is a tenth inside this
const MOST = 128;
const FOLDS = 5.6; // how bright the folds of light in it are, for how wide its rim is
const CUTS = -8; // the fourth number of a tint that is a plane (cutAway in the shaders of the models)
const CLOUDS = { craft: 34, ship: 44, craftSize: 1.3 };
const LIGHTS = { craft: 8, ship: 26 }; // round its rim
const ARCS = { craft: 1, ship: 6, perSecond: 14 };
const LIT = { least: 120, reach: 2.4, power: 1.1, before: 0.3 }; // its light on hulls stands just clear of it

const { sin, cos, min, max, floor, hypot } = Math;
const TURN = Math.PI * 2;
const clamp01 = value => min(1, max(0, value));
const wave = seed => {
  const value = sin(seed * 78.233) * 43758.5453;
  return value - floor(value);
};

// The plane that cuts the hull of a unit in its jump, as the tint of its model, or null.
export function planeOf(unit, isWhole = false) {
  const portal = portalOf(unit);
  if (!portal) return null;
  const { x, y, outX, outY } = portal;
  portal.plane ||= new THREE.Vector4(outX, outY, x * outX + y * outY, CUTS);
  portal.none ||= new THREE.Vector4(0, 0, -1, CUTS);
  return isWhole ? portal.none : portal.plane;
}

// The hangar bay of a ship (capitalbay.js) has paint of its own that no plane cuts, so it is there or not.
const _mouth = new THREE.Vector3();
function hideBay(unit, isWhole) {
  const { flat, root } = unit.model || {},
    bay = (flat || root)?.children.find(({ name }) => name === 'Recessed hangar');
  if (!bay) return null;
  bay.getWorldPosition(_mouth);
  bay.visible = isWhole || !isBehindPortal(unit, _mouth.x, _mouth.y);
  return bay;
}

// A ship destroyed halfway through leaves only the part that was.
export function cutRemains(unit, holder) {
  const plane = planeOf(unit);
  if (!plane) return;
  holder.traverse(part => {
    const { uniforms } = part.material || {};
    if (!part.isMesh || !uniforms?.tint) return;
    const { onBeforeRender, onAfterRender } = part;
    let was = null;
    part.onBeforeRender = function (...given) {
      onBeforeRender.apply(this, given);
      was = this.material.uniforms.tint.value;
      this.material.uniforms.tint.value = plane;
      this.material.uniformsNeedUpdate = true;
    };
    part.onAfterRender = function (...given) {
      onAfterRender.apply(this, given);
      this.material.uniforms.tint.value = was;
      this.material.uniformsNeedUpdate = true;
    };
  });
}

const VERTEX = `attribute vec4 center; attribute vec4 facing; attribute vec4 rim; attribute vec4 deep;
  varying vec2 vUv; varying vec4 vRim; varying vec4 vDeep; varying float vSeed;
  void main() {
    vUv = position.xy; vRim = rim; vDeep = deep; vSeed = facing.w;
    vec3 at = center.xyz + vec3(-facing.y, facing.x, 0.0) * position.x * center.w + vec3(0.0, 0.0, 1.0) * position.y * center.w;
    gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0); }`;
// (wrap: half a step on, or a division that rounds down leaves the last cell unlike the first, and a hard line where they meet)
const FRAGMENT = `uniform float time; varying vec2 vUv; varying vec4 vRim; varying vec4 vDeep; varying float vSeed;
  float grain(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float wrap(float x, float cells) { return x - cells * floor((x + 0.5) / cells); }
  float noise(vec2 p, float cells) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float x0 = wrap(i.x, cells), x1 = wrap(i.x + 1.0, cells);
    return mix(mix(grain(vec2(x0, i.y)), grain(vec2(x1, i.y)), f.x), mix(grain(vec2(x0, i.y + 1.0)), grain(vec2(x1, i.y + 1.0)), f.x), f.y);
  }
  void main() {
    float away = length(vUv), turn = atan(vUv.y, vUv.x) / 6.2831853 + 0.5, t = time + vSeed;
    float edge = 0.9 + 0.06 * noise(vec2(turn * 14.0, t * 0.9), 14.0) + 0.04 * noise(vec2(turn * 37.0, t * 1.7), 37.0);
    if (away > edge) discard;
    float swirl = turn + 0.35 * log(away + 0.06) - t * 0.03;
    float broad = noise(vec2(swirl * 7.0, away * 2.5 - t * 0.35), 7.0);
    float middle = noise(vec2(swirl * 19.0, away * 5.0 - t * 0.6), 19.0);
    float fine = noise(vec2(swirl * 43.0, away * 7.0 - t * 0.9), 43.0);
    float light = smoothstep(0.42, 0.85, broad * 0.5 + middle * 0.32 + fine * 0.18) * (0.35 + 0.65 * away) + 0.55 * exp(-away * away * 7.0);
    vec3 color = vDeep.rgb * (0.45 + 0.9 * broad) + mix(vRim.rgb, vec3(1.0), 0.35 * light) * light * vDeep.a;
    float inside = (edge - away) / vRim.a;
    color = mix(color, vRim.rgb * 1.1, exp(-inside * inside * 2.2) * 0.85) + vec3(0.8, 0.9, 1.0) * exp(-inside * inside * 22.0) * (0.6 + 0.4 * middle);
    gl_FragColor = vec4(color, 1.0); }`;

// The faces, all in one draw. They are solid, so nothing behind one shows through it.
class PortalFaces {
  constructor(scene) {
    this.scene = scene;
    this.count = 0;
    const geometry = (this.geometry = new THREE.InstancedBufferGeometry());
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.fields = ['center', 'facing', 'rim', 'deep'].map(name => {
      const field = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, field);
      return field;
    });
    geometry.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      name: 'portalFace',
      uniforms: { time: { value: 0 } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: THREE.DoubleSide
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  add({ x, y, z, outX, outY, seed, row }, reach) {
    if (this.count >= MOST) return;
    const [center, facing, rim, deep] = this.fields,
      i = this.count++;
    center.setXYZW(i, x, y, z, reach);
    facing.setXYZW(i, outX, outY, 0, seed);
    rim.setXYZW(i, ...row.color, row.rim);
    deep.setXYZW(i, ...row.deep, row.rim * FOLDS);
  }

  end(time) {
    this.material.uniforms.time.value = time % 1000;
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const field of this.count ? this.fields : []) {
      field.clearUpdateRanges();
      field.addUpdateRange(0, this.count * 4);
      field.needsUpdate = true;
    }
    this.count = 0;
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.geometry.dispose();
    this.material.dispose();
  }
}

export class PortalView {
  constructor(scene) {
    this.faces = new PortalFaces(scene);
    this.portals = new Map(); // by the jump they are for
    this.bays = new Map(); // of the ships in their jump
    this.time = 0;
  }

  begin(seconds) {
    this.time += seconds;
    this.seconds = seconds;
    for (const portal of this.portals.values()) portal.isHeld = false;
  }

  // A ship in its jump, once a frame. isOwn: of the pilot's own squadron, who see the inside of their way instead: theirs are
  // not drawn until they are out.
  unit(unit, isOwn, lights) {
    const { hyper } = unit,
      plan = portalOf(unit);
    const bay = hideBay(unit, isOwn);
    if (bay) this.bays.set(unit, bay);
    if (hyper.shown && unit.obj.scale.x !== unit.scale) {
      unit.obj.scale.setScalar(unit.scale);
      unit.obj.updateMatrix();
    }
    // it opens a moment before the ship reaches it, and closes as soon as the ship is through
    if (!isOwn && !hyper.out && (hyper.f < HYPER.show - OPENS * LOGIC_FPS || plan.far - portalLeft(unit, hyper.f, 0) >= plan.through))
      return;
    let portal = this.portals.get(hyper);
    if (!portal) {
      portal = { row: plan.row, isSmall: !!unit.isFighter, seed: wave(hyper.tx + hyper.ty * 3.7) * 100, open: 0 };
      this.portals.set(hyper, portal);
    }
    // (it moves and grows when the model of the ship comes late)
    Object.assign(portal, { x: plan.x, y: plan.y, outX: plan.outX, outY: plan.outY, reach: hypot(plan.wide, plan.tall) * WIDER + 1 });
    portal.isHeld = true;
    portal.z = (unit.z || 0) + plan.high;
    portal.isHidden = isOwn;
    if (isOwn) {
      // the pilot's own closes behind their view; one of a wingman, beside it, has been closing since that was clear of it
      const clear = ((hyper.f - HYPER.show) / (HYPER.frames - HYPER.show)) * plan.seconds - plan.steady;
      portal.open = unit === unit.squad?.fighters[0] ? 1 : 1 - clamp01(clear / CLOSES);
      return;
    }
    const { x, y, z, outX, outY, reach, open, row } = portal;
    lights?.add(
      x + outX * reach * LIT.before,
      y + outY * reach * LIT.before,
      z,
      max(LIT.least, reach * LIT.reach),
      ...row.color,
      LIT.power * min(1, open * 1.5)
    );
  }

  end({ smoke }, sprites, bolts) {
    // (a jump can end between two pictures, while the bay was still behind the portal)
    for (const [unit, bay] of this.bays) {
      if (unit.hyper) continue;
      bay.visible = true;
      this.bays.delete(unit);
    }
    for (const [jump, portal] of this.portals) {
      if (portal.isHeld) portal.open = min(1, portal.open + this.seconds / OPENS);
      else {
        portal.isHidden = false;
        portal.open -= this.seconds / CLOSES;
        if (portal.open <= 0) this.portals.delete(jump);
      }
      if (portal.isHidden || portal.open <= 0) continue;
      const reach = portal.reach * (portal.open ** 2 * (3 - 2 * portal.open)) ** 0.7,
        strength = min(1, portal.open * 1.5);
      this.faces.add(portal, reach);
      this.cloud(portal, reach, strength, smoke);
      this.rim(portal, reach, strength, sprites, bolts);
    }
    this.faces.end(this.time);
  }

  // The cloud that boils round the rim, a little before and behind the plane, gives it a thickness to be seen from the side.
  cloud({ x, y, z, outX, outY, row, isSmall, seed }, reach, strength, smoke) {
    const count = isSmall ? CLOUDS.craft : CLOUDS.ship,
      fat = isSmall ? CLOUDS.craftSize : 1,
      { time } = this;
    for (let i = 0; i < count; i++) {
      const own = wave(i * 1.37 + seed),
        swell = sin(time * (1.3 + own) + i * 1.1),
        turn = ((i + 0.6 * own) / count) * TURN - time * 0.16,
        away = reach * (1.015 + 0.035 * sin(time * (0.9 + 0.8 * own) + i * 2.4)),
        out = (i % 2 ? 1 : -1) * reach * (0.09 + 0.06 * sin(time * 0.7 + i * 0.9)),
        aside = cos(turn) * away,
        lit = 0.55 + 0.35 * own + 0.2 * swell;
      smoke.add(
        x - outY * aside + outX * out,
        y + outX * aside + outY * out,
        z + sin(turn) * away,
        reach * fat * (0.11 + 0.06 * own) * (1 + 0.25 * swell),
        row.color.map(value => value * lit),
        (isSmall ? 0.8 : 0.6) * strength,
        PICTURE.smoke + (i & 3),
        { turn: own * 6 + time * (own - 0.5) * 0.8, hides: 0.3 }
      );
    }
  }

  // Its light and lightning.
  rim({ x, y, z, outX, outY, row, isSmall, seed }, reach, strength, sprites, bolts) {
    const [red, green, blue] = row.color,
      { time } = this,
      count = isSmall ? LIGHTS.craft : LIGHTS.ship,
      beat = floor(time * ARCS.perSecond),
      at = (turn, away) => [x - outY * cos(turn) * away, y + outX * cos(turn) * away, z + sin(turn) * away];
    for (let i = 0; i < count; i++) {
      const boil = sin(time * (2 + 2 * wave(i + seed)) + i * 1.7);
      sprites.add(
        ...at((i / count) * TURN - time * 0.25, reach * (1 + 0.05 * boil)),
        reach * (isSmall ? 0.4 : 0.24) * (1 + 0.35 * boil),
        red,
        green,
        blue,
        0.3 * strength
      );
    }
    for (let i = 0; i < (isSmall ? ARCS.craft : ARCS.ship); i++) {
      if (wave(beat * 7 + i + seed) < 0.35) continue; // it crackles
      let turn = wave(beat * 3 + i * 11 + seed) * TURN,
        away = reach * 0.97,
        last = null;
      for (let bend = 0; bend < 5; bend++) {
        const next = at(turn, away);
        if (last) bolts.add(...last, ...next, reach * 0.012, red * strength, green * strength, blue * strength);
        last = next;
        away += reach * (0.03 + 0.08 * wave(beat + i * 5 + bend));
        turn += (wave(beat * 2 + i * 3 + bend * 17) - 0.5) * 0.3;
      }
    }
  }

  dispose() {
    this.faces.dispose();
    this.portals.clear();
  }
}
