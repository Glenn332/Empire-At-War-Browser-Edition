// A finer sky for battles in space, for modes with <Space_Sky>, and the planet low under the battle for <Map_Objects
// Planet="Low"> (mapskies.js reads the first, mapobjects.js the second). The sky of a map is a small picture made for a
// camera that looks down on the fleet; from a cockpit it is blocks and smears. main.js makes it once the map's sky is there,
// and render.js calls `frame` before each picture. Only the drawing changes.
//
// The nebula keeps the colours, places and brightness of the map's own sky, or of the one <Skies> chose. Its threads and dust
// are made from numbers, once, into six pictures. Every player gets the same ones from the name of the map.
import * as THREE from 'three';
import { texturesReady } from '../dds.js';
import { gfx } from '../gfx.js';
import { buildModel, getModelData, lighting } from '../model.js';
import { SKY_FACES } from '../skyreflect.js';
import { FACE_EDGE, bakeMaterial, skyMaterial, starMaterial } from './spaceskymaterials.js';

const GUIDE_SIDE = 96; // of the small pictures the map's own sky is read from
const SIDES = [1536, 1024, 768]; // of the six pictures, by the texture setting
const FINE = 12; // dots a degree: a nebula with a picture this fine is kept
const STARS = 9000;
const STAR_FAR = 900;
const SMALLEST_DOT = 0.65; // of a star on a low screen, in times that on one of 1440 lines
const PLANET_DOWN = 80; // degrees below the battle its middle is
const PLANET_WIDE = 70; // degrees from its middle to its edge
const AHEAD = 10; // in the order of drawing
const BAND = 0.2; // how bright the band of far stars is on a map whose sky is only stars

const { degToRad, radToDeg } = THREE.MathUtils;
const value = given => ({ value: given });

// The same numbers for every player.
function numbersFrom(seed) {
  let last = seed >>> 0 || 1;
  return () => ((last = (Math.imul(last, 1664525) + 1013904223) >>> 0), ((last ^ (last >>> 15)) >>> 0) / 4294967296);
}

// The axis of the band the stars crowd along.
const bandOf = next => new THREE.Vector3(next() - 0.5, next() - 0.5, 0.35 + next()).normalize();

function starColor(warm) {
  if (warm < 0.2) return [1, 0.78, 0.56];
  if (warm < 0.34) return [1, 0.92, 0.8];
  return warm < 0.7 ? [0.95, 0.97, 1] : [0.7, 0.82, 1];
}

// Most stars are faint and a few strong. Every third is drawn toward the band.
function starGeometry(seed, many) {
  const next = numbersFrom(seed),
    band = bandOf(next),
    way = new THREE.Vector3(),
    position = new Float32Array(many * 12),
    uv = new Float32Array(many * 8),
    color = new Float32Array(many * 16),
    index = new Uint32Array(many * 6);
  for (let i = 0; i < many; i++) {
    const z = next() * 2 - 1,
      turn = next() * Math.PI * 2,
      flat = Math.sqrt(1 - z * z);
    way.set(flat * Math.cos(turn), flat * Math.sin(turn), z);
    if (i % 3 === 0) way.addScaledVector(band, -way.dot(band) * (0.72 + 0.2 * next())).normalize();
    // (as in a real sky there are four times as many of half the light)
    const power = Math.min(2.2, 0.36 / Math.sqrt(next() + 0.004)),
      tint = starColor(next()).map(part => part * power),
      dots = 2.3 + 1.2 * Math.min(1.2, power);
    for (let k = 0; k < 4; k++) {
      const at = i * 4 + k;
      position.set([way.x * STAR_FAR, way.y * STAR_FAR, way.z * STAR_FAR], at * 3);
      uv.set([k & 1 ? 1 : -1, k & 2 ? 1 : -1], at * 2);
      color.set([...tint, dots], at * 4);
    }
    index.set(
      [0, 1, 2, 2, 1, 3].map(k => i * 4 + k),
      i * 6
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 4));
  return geometry.setIndex(new THREE.BufferAttribute(index, 1));
}

// How fine the picture on a mesh of the sky is: dots a degree as seen from the middle, of its middling triangle.
function dotsADegree({ material, geometry }) {
  const map = material.uniforms?.map?.value,
    side = Math.max(map?.image?.width || 0, map?.mipmaps?.[0]?.width || 0),
    { position, uv } = geometry.attributes,
    { index } = geometry;
  if (!side || !position || !uv) return 0;
  const count = index ? index.count : position.count,
    found = [],
    a = new THREE.Vector3(),
    b = new THREE.Vector3();
  for (let i = 0; i + 2 < count; i += 3 * Math.max(1, Math.floor(count / 900))) {
    const [one, two] = [i, i + 1].map(k => (index ? index.getX(k) : k)),
      turn = a.fromBufferAttribute(position, one).normalize().angleTo(b.fromBufferAttribute(position, two).normalize());
    if (turn > 1e-4) found.push((Math.hypot(uv.getX(one) - uv.getX(two), uv.getY(one) - uv.getY(two)) * side) / radToDeg(turn));
  }
  return found.sort((x, y) => x - y)[found.length >> 1] || 0;
}

// The pictures and colours of a planet's type: its ground, its clouds, its air and the lights of its towns.
export function planetLook(type) {
  const data = type && getModelData(type.str('Space_Model_Name'));
  let own = null;
  if (data)
    buildModel(data).root.traverse(({ isMesh, material }) => {
      if (isMesh && material.userData.planet && material.uniforms?.map?.value) own ||= material.uniforms;
    });
  if (!own) return null;
  const { x, y, z } = own.atmosphere.value,
    most = Math.max(x, y, z),
    air = new THREE.Color(0.45, 0.72, 1);
  if (most > 0.05) air.lerp(new THREE.Color(x / most, y / most, z / most), 0.65);
  return { ground: own.map.value, clouds: own.cloudMap?.value, city: own.cityColor.value, air };
}

const sixPictures = side => {
  const target = new THREE.WebGLRenderTarget(side * 3, side * 2, { depthBuffer: false, generateMipmaps: false });
  target.texture.minFilter = target.texture.magFilter = THREE.LinearFilter;
  target.texture.colorSpace = THREE.NoColorSpace;
  return target;
};

export class SpaceSky {
  // scene, domes: the background of the renderer (render.js) and the models of the map's sky in it. rules: { stars, depth,
  // keep } of <Space_Sky>, all 0 without it. planet: what planetLook gives, or null
  constructor(scene, domes, { seed, rules, planet }) {
    Object.assign(this, { scene, domes, seed, rules, planet });
    this.root = null;
    this.state = '';
    texturesReady().then(() => (this.state ||= 'ready'));
    // Whether the sky stays as the map has it: one the mode keeps, or one with the air of a planet, which has no space in it.
    this.isKept = domes.some(({ model }) => rules.keep.some(word => model.toUpperCase().includes(word)));
    for (const { root } of domes) root.traverse(({ material }) => (this.isKept ||= !!material?.defines?.SKYDOME));
  }

  // Before each picture. The new sky is drawn behind the old one until its programs are made; then it is worked out again
  // and the old one goes. True for the picture in which that happens.
  frame(drawer, camera, height) {
    let isNew = false;
    if (this.state === 'ready') {
      this.state = 'waits';
      if (this.isKept) return false;
      this.make();
      this.bake(drawer);
      Promise.all([drawer.settle?.(), ...this.picturesRead()]).then(() => this.state === 'waits' && (this.state = 'again'));
    } else if (this.state === 'again') {
      this.bake(drawer);
      this.state = 'done';
      for (const mesh of this.replaced) mesh.visible = false;
      // (from now on before what is left of the map's sky)
      for (const mesh of this.root.children) mesh.renderOrder += AHEAD;
      this.freeBake();
      isNew = true;
    }
    if (!this.root) return false;
    this.root.position.copy(camera.position);
    this.root.updateMatrixWorld(true);
    const dot = 2 * THREE.MathUtils.clamp(height / 1440, SMALLEST_DOT, 2);
    this.stars?.material.uniforms.dot2.value.set(dot / (height * camera.aspect), dot / height);
    return isNew;
  }

  // The pictures the sky is worked out from may have been let go after an earlier use. The first drawing asks for them, and
  // shows one flat colour until they are read again (dds.js).
  picturesRead() {
    const { nebula, stars } = this.parts,
      used = [...nebula, ...stars].flatMap(({ material }) => Object.values(material.uniforms).map(uniform => uniform.value));
    return [...used, this.planet?.ground, this.planet?.clouds].map(texture => Promise.resolve(texture?.userData?.pictures).catch(() => {}));
  }

  // Which meshes of the map's sky are its stars, its nebula and its sun.
  sort() {
    const { rules, domes } = this,
      parts = { nebula: [], stars: [], painted: [], suns: [], kept: 0 };
    for (const { root, model } of domes)
      root.traverse(mesh => {
        if (!mesh.isMesh || !mesh.visible || !mesh.material.uniforms?.map) return;
        if (/^SUN/i.test(mesh.name) || /^SUN/i.test(mesh.parent?.name || '')) parts.suns.push(mesh);
        else if (mesh.material.transparent) {
          if (rules.depth > 0 && dotsADegree(mesh) < FINE) parts.nebula.push(mesh);
          else parts.kept++;
        } else if (rules.stars > 0 && !/skybox/i.test(model)) parts.stars.push(mesh);
        else parts.painted.push(mesh);
      });
    return parts;
  }

  make() {
    const parts = this.sort(),
      { seed, planet, rules } = this;
    this.replaced = [...parts.nebula, ...parts.stars, ...parts.suns];
    this.parts = parts;
    this.guide = sixPictures(GUIDE_SIDE);
    this.deep = sixPictures(GUIDE_SIDE);
    this.side = SIDES[Math.min(gfx.texMip | 0, SIDES.length - 1)];
    this.baked = sixPictures(this.side);
    const isLeft = parts.painted.length + parts.kept > 0,
      isBare = !parts.nebula.length && !isLeft && rules.stars > 0,
      { globe, globeSun } = this.placePlanet(),
      air = value(planet?.air || new THREE.Color()),
      sun = lighting.sunColor.value,
      most = Math.max(sun.r, sun.g, sun.b, 0.01),
      baked = value(this.baked.texture);
    this.quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      bakeMaterial({
        guide: value(this.guide.texture),
        deep: value(this.deep.texture),
        ground: value(planet?.ground || this.guide.texture),
        clouds: value(planet?.clouds || this.guide.texture),
        ahead: value(new THREE.Vector3()),
        above: value(new THREE.Vector3()),
        band: value(new THREE.Vector4(...bandOf(numbersFrom(seed)).toArray(), isBare ? BAND : 0)),
        look: value(new THREE.Vector4((seed % 97) * 0.37, 1.3 * rules.depth, 1.7 * rules.depth, 0)),
        globe,
        globeSun,
        air,
        city: value(planet?.city || new THREE.Color())
      })
    );
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene().add(this.quad);
    this.root = new THREE.Group();
    const ball = new THREE.Mesh(
      new THREE.BoxGeometry(STAR_FAR, STAR_FAR, STAR_FAR),
      skyMaterial({
        baked,
        sunAt: lighting.sunDir,
        sunTint: value(new THREE.Color(sun.r / most, sun.g / most, sun.b / most)),
        globe,
        globeSun,
        air,
        over: value(isLeft ? 1 : 0)
      })
    );
    ball.renderOrder = -2;
    this.root.add(ball);
    if (rules.stars > 0) {
      this.stars = new THREE.Mesh(
        starGeometry(seed, Math.round(STARS * rules.stars)),
        starMaterial({ baked, dot2: value(new THREE.Vector2()), globe })
      );
      this.stars.renderOrder = -1;
      this.root.add(this.stars);
    }
    for (const mesh of this.root.children) mesh.frustumCulled = false;
    this.scene.add(this.root);
  }

  // The planet is part of the sky, so nothing of the battle is ever behind it or meets it. The light on it comes flatter than
  // that of the battle, or most of it would be in the night.
  placePlanet() {
    const globe = value(new THREE.Vector4(0, 0, 0, 0)), // (its fourth number is how wide it is: 0 is no planet)
      globeSun = value(new THREE.Vector3(0, 0, 1));
    if (!this.planet) return { globe, globeSun };
    const sun = lighting.sunDir.value,
      turn = Math.atan2(sun.y, sun.x) + (sun.z < -0.1 ? Math.PI : (this.seed & 1 ? 1 : -1) * 1.05),
      down = degToRad(PLANET_DOWN);
    globe.value.set(Math.cos(down) * Math.cos(turn), Math.cos(down) * Math.sin(turn), -Math.sin(down), Math.sin(degToRad(PLANET_WIDE)));
    const up = new THREE.Vector3().copy(globe.value).negate();
    globeSun.value
      .copy(sun)
      .addScaledVector(up, 0.1 - sun.dot(up))
      .normalize();
    this.globe = globe.value;
    return { globe, globeSun };
  }

  // Whether the planet is before the sun.
  get hidesSun() {
    return !!this.globe && this.state === 'done' && lighting.sunDir.value.dot(this.globe) > Math.sqrt(1 - this.globe.w ** 2);
  }

  // The map's own sky into six small pictures, and from them the new one into six large.
  bake(drawer) {
    const { scene, quad, quadScene, parts } = this,
      kept = drawer.getRenderTarget(),
      keptClear = drawer.autoClear,
      places = scene.children.map(child => child.position.clone()),
      flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
      shown = [];
    scene.traverse(mesh => {
      if (!mesh.isMesh || !mesh.visible) return;
      shown.push(mesh);
      mesh.visible = false;
    });
    for (const child of scene.children) child.position.set(0, 0, 0);
    drawer.autoClear = false;
    const drawSix = (target, side, draw) => {
      target.viewport.set(0, 0, side * 3, side * 2);
      drawer.setRenderTarget(target);
      drawer.clear();
      SKY_FACES.forEach((face, i) => {
        target.viewport.set((i % 3) * side, Math.floor(i / 3) * side, side, side);
        drawer.setRenderTarget(target);
        draw(face);
      });
      target.viewport.set(0, 0, side * 3, side * 2);
    };
    for (const [target, meshes] of [
      [this.guide, parts.nebula],
      [this.deep, parts.stars]
    ]) {
      for (const mesh of shown) mesh.visible = meshes.includes(mesh);
      drawSix(target, GUIDE_SIDE, ([x, y, z, upX, upY, upZ]) => {
        // (a camera for each: the WebGPU renderer keeps what it worked out for one until the picture is done)
        const eye = new THREE.PerspectiveCamera(radToDeg(2 * Math.atan(FACE_EDGE)), 1, 1, 1e7);
        eye.up.set(upX, upY, upZ);
        eye.lookAt(x, y, z);
        eye.updateMatrixWorld(true);
        drawer.render(scene, eye);
      });
    }
    drawSix(this.baked, this.side, ([x, y, z, upX, upY, upZ]) => {
      quad.material.uniforms.ahead.value.set(x, y, z);
      quad.material.uniforms.above.value.set(upX, upY, upZ);
      quad.material.uniformsNeedUpdate = true;
      drawer.render(quadScene, flat);
    });
    scene.children.forEach((child, i) => child.position.copy(places[i]));
    for (const mesh of shown) mesh.visible = true;
    drawer.setRenderTarget(kept);
    drawer.autoClear = keptClear;
  }

  freeBake() {
    this.guide.dispose();
    this.deep.dispose();
    this.quad.geometry.dispose();
    this.quad.material.dispose();
  }

  dispose() {
    const was = this.state;
    this.state = 'gone';
    if (!this.root) return;
    this.scene.remove(this.root);
    for (const { geometry, material } of this.root.children) {
      geometry.dispose();
      material.dispose();
    }
    if (was !== 'done') this.freeBake();
    this.baked.dispose();
    this.root = null;
  }
}
