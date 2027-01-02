// The water of a battle over land, flown low over and seen from close by: it mirrors strongly across its surface and
// little straight down, where its bed shows and goes dark with depth. Its waves and colours are the map's. Lava, ice and
// water drawn by a mod's own effect stay as the land game has them (terrain.js), over this battle's ground.
import * as THREE from 'three';
import { loadTexture } from '../dds.js';
import { gfx } from '../gfx.js';
import { lighting } from '../model.js';
import { loadModEffect } from '../d3d9/material.js';
import { buildWater, WATER_ORDER } from './terrain.js';
import { waterMaterials, wavingMaterials } from './groundmaterials.js';
import { drawnBy, turnedBy, weatherOnWater } from './waterweather.js';

const PIECE = 2400; // how wide the pieces of the surface are
const EDGE = 5; // how deep it is where all of it is there: it fades in over this
const CRAFT_FAR = 1500, // a craft is mirrored this near to the eye
  CRAFT_HIGH = 500; // and this low over the water
const UNDER_EYE = 2;
const MOST_BEND = 3.5, // of the waves and ripples of the water's shader together
  SEA_BENDS = 3; // and how much the slope of its <Waves> does, against those
const NO_PICTURE = 'w_water_fallback_blue';

const textureFile = name => (name ? (/\.\w+$/.test(name) ? name : name + '.tga') : '');

// The squares of the ground with a corner under water, in pieces: for each its corners (triangle by triangle) and how
// deep it is there.
export function waterPieces({ xs, ys, columns, rows, heights }, level) {
  const pieces = new Map();
  for (let row = 0; row < rows - 1; row++)
    for (let column = 0; column < columns - 1; column++) {
      const at = row * columns + column;
      if (Math.min(heights[at], heights[at + 1], heights[at + columns], heights[at + columns + 1]) >= level) continue;
      const key = Math.floor(xs[column] / PIECE) + '|' + Math.floor(ys[row] / PIECE);
      let piece = pieces.get(key);
      if (!piece) pieces.set(key, (piece = { position: [], depth: [] }));
      for (const corner of [at, at + 1, at + columns + 1, at, at + columns + 1, at + columns]) {
        piece.position.push(xs[corner % columns], ys[(corner / columns) | 0], level);
        piece.depth.push(level - heights[corner]);
      }
    }
  return [...pieces.values()];
}

function geometryOf({ position, depth }) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('depth', new THREE.Float32BufferAttribute(depth, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

// The part [x, y, wide, high] of a picture of `width` by `height` dots that water within `boxes` takes what it mirrors from. mirror:
// from the world to the picture, 0 to 1 across. bend: how far the waves can turn aside what is mirrored (groundmaterials.js waterTop).
// drawn: how far up and down rough water draws it out besides, as a share of the picture
export function mirroredPart({ elements }, boxes, level, bend, width, height, drawn = 0) {
  const low = [1, 1],
    high = [0, 0];
  for (const { min, max } of boxes) {
    // (its corners as the picture has them, cut off where they come too near the eye)
    const corners = [
      [min.x, min.y],
      [max.x, min.y],
      [max.x, max.y],
      [min.x, max.y]
    ].map(([x, y]) => [0, 1, 3].map(row => elements[row] * x + elements[row + 4] * y + elements[row + 8] * level + elements[row + 12]));
    corners.forEach((corner, i) => {
      const next = corners[(i + 1) % 4],
        ends = corner[2] > 1 ? [corner] : [];
      if (corner[2] > 1 !== next[2] > 1) {
        const share = (1 - corner[2]) / (next[2] - corner[2]);
        ends.push(corner.map((value, c) => value + (next[c] - value) * share));
      }
      for (const [x, y, deep] of ends)
        for (const [c, value] of [x, y].entries()) {
          const aside = (MOST_BEND * bend) / deep + c * drawn;
          low[c] = Math.min(low[c], value / deep - aside);
          high[c] = Math.max(high[c], value / deep + aside);
        }
    });
  }
  const from = [width, height].map((dots, c) => Math.max(0, Math.floor(low[c] * dots) - 2)),
    to = [width, height].map((dots, c) => Math.min(dots, Math.ceil(high[c] * dots) + 2));
  return [Math.min(from[0], width - 4), Math.min(from[1], height - 4), Math.max(4, to[0] - from[0]), Math.max(4, to[1] - from[1])];
}

// Makes a projection that of the part [x, y, wide, high] of its picture of `width` by `height` dots.
function cropTo({ elements }, [x, y, wide, high], width, height) {
  const cuts = [
    [width / wide, (width - 2 * x - wide) / wide],
    [height / high, (height - 2 * y - high) / high]
  ];
  for (let column = 0; column < 4; column++)
    cuts.forEach(([much, off], row) => (elements[column * 4 + row] = elements[column * 4 + row] * much + elements[column * 4 + 3] * off));
}

// The scene as the water mirrors it.
export class Mirror {
  constructor(level) {
    this.level = level;
    // (with a depth picture of its own: only then is the near plane laid along the water on WebGPU too)
    this.target = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, depthTexture: new THREE.DepthTexture(4, 4) });
    this.target.texture.minFilter = this.target.texture.magFilter = THREE.LinearFilter;
    this.target.texture.colorSpace = THREE.NoColorSpace;
    this.eye = new THREE.PerspectiveCamera();
    this.plain = this.eye.userData.plain = new THREE.Matrix4();
    this.matrix = new THREE.Matrix4();
  }

  sizeTo(renderer, share) {
    renderer.getDrawingBufferSize(size);
    const width = Math.max(4, Math.floor(size.x * share)),
      height = Math.max(4, Math.floor(size.y * share));
    if (this.target.width !== width || this.target.height !== height) this.target.setSize(width, height);
  }

  // Puts the eye where the camera's mirrored one is.
  place(camera, skyFar) {
    const { eye, level, matrix, plain } = this;
    from.setFromMatrixPosition(camera.matrixWorld);
    toward.set(0, 0, -1).transformDirection(camera.matrixWorld).add(from);
    eye.up.set(0, 1, 0).transformDirection(camera.matrixWorld);
    eye.up.z *= -1;
    eye.position.set(from.x, from.y, 2 * level - from.z);
    eye.lookAt(toward.x, toward.y, 2 * level - toward.z);
    eye.near = camera.near;
    eye.far = camera.far;
    eye.updateMatrixWorld();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    // (the sky can stand further off than the camera sees)
    const far = Math.max(camera.far, skyFar + from.length()),
      { near } = camera;
    plain.copy(camera.projectionMatrix);
    plain.elements[10] = -(far + near) / (far - near);
    plain.elements[14] = (-2 * far * near) / (far - near);
    matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
    this.cutAtWater();
  }

  // Lays the near plane along the water, so that nothing under it is mirrored.
  cutAtWater() {
    const { eye, level } = this,
      { elements } = eye.projectionMatrix;
    plane.setFromNormalAndCoplanarPoint(upward, from.set(0, 0, level)).applyMatrix4(eye.matrixWorldInverse);
    cut.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    corner.set((Math.sign(cut.x) + elements[8]) / elements[0], (Math.sign(cut.y) + elements[9]) / elements[5], -1, (1 + elements[10]) / elements[14]);
    cut.multiplyScalar(2 / cut.dot(corner));
    elements[2] = cut.x;
    elements[6] = cut.y;
    elements[10] = cut.z + 1 + 0.00002;
    elements[14] = cut.w;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
  }

  // Only what the water within `boxes` mirrors is drawn: the rest of the picture is not asked for. level: that of the water, which
  // is over the mirror's where the eye is in a trough
  cropTo(boxes, bend, drawn = 0, level = this.level) {
    const { eye, target, matrix, plain } = this,
      { width, height } = target,
      part = mirroredPart(matrix, boxes, level, bend, width, height, drawn);
    cropTo(eye.projectionMatrix, part, width, height);
    cropTo(plain, part, width, height);
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    target.viewport.set(...part);
  }

  draw(renderer, draw) {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.state.buffers.depth.setMask(true);
    renderer.clear();
    draw(this.eye);
    renderer.setRenderTarget(before);
  }

  dispose() {
    this.target.depthTexture.dispose();
    this.target.dispose();
  }
}

const size = new THREE.Vector2(),
  from = new THREE.Vector3(),
  toward = new THREE.Vector3(),
  upward = new THREE.Vector3(0, 0, 1),
  plane = new THREE.Plane(),
  cut = new THREE.Vector4(),
  corner = new THREE.Vector4(),
  viewed = new THREE.Matrix4(),
  frustum = new THREE.Frustum();

function letGo(root) {
  const gone = new Set();
  root.traverse(part => {
    if (!part.isMesh) return;
    gone.add(part.geometry);
    gone.add(part.material);
    part.material.uniforms?.reflection?.value?.dispose?.();
  });
  for (const thing of gone) thing.dispose();
}

export class GroundWater {
  // isDetailed(): whether this player wants it mirrored at full size every frame, craft too
  // foam: how much of it there is along the land, from 0; byWeather: how much rain, snow and dust do to it (waterweather.js)
  constructor(ground, isDetailed = () => true, foam = 0, byWeather = null) {
    this.ground = ground;
    this.isDetailed = isDetailed;
    this.foam = foam;
    this.byWeather = byWeather;
    this.weather = byWeather && new THREE.Vector2();
    this.root = new THREE.Group();
    this.root.name = 'BattleWater';
    this.time = { value: 0 };
    this.mirror = null;
    this.materials = [];
    this.sheet = null; // the land game's, for lava, ice and a mod's own water
    this.odd = false;
    this.laid = ground.water; // the level its corners are at
    this.movers = null; // what waves and a level that moves give the shaders
  }

  async load() {
    const { ground } = this,
      water = ground.map.terrain.water;
    if (ground.water === null || !water?.mode) return this;
    const isPlain = water.mode === 1 && !(await loadModEffect('Terrain/TerrainWater.fx', gfx.shader | 0));
    if (isPlain) this.makePlain(water);
    else await this.makeSheet(water);
    return this;
  }

  makePlain(map) {
    const ripple = map.ripples[0] || { tile: 150, turn: 0, speed: 0.05, heading: 0 },
      tint = new THREE.Vector3(...map.tint),
      // (many maps name the picture of their waves here, which is no picture of water)
      picture = map.textures[1] && !/bump/i.test(map.textures[1]) ? map.textures[1] : NO_PICTURE,
      ambient = lighting.ambient.value,
      sun = lighting.sunColor.value,
      light = new THREE.Vector3(ambient.r + sun.r * 0.4, ambient.g + sun.g * 0.4, ambient.b + sun.b * 0.4);
    this.mirror = new Mirror(this.ground.water);
    this.bend = map.bend * 0.02 * 200;
    this.looks = {
      mirror: this.mirror.matrix,
      glass: this.mirror.target.texture,
      shore: new THREE.Vector2(map.fade > 0 ? 1 / (map.fade * 2) : 0.1, 1 / EDGE),
      tint,
      sheen: tint.clone().lerp(new THREE.Vector3(1, 1, 1), 0.65),
      body: tint.clone().multiply(light).multiplyScalar(0.85),
      bump: loadTexture(textureFile(map.textures[0])),
      own: loadTexture(textureFile(picture)),
      wave: new THREE.Vector4(ripple.tile > 0 ? ripple.tile : 150, ripple.turn, ripple.speed, ripple.heading),
      bend: this.bend,
      time: this.time,
      foam: this.foam,
      weather: this.weather
    };
    this.layPieces();
  }

  // Water that moves has materials of its own.
  chooseMaterials() {
    const { waves } = this.ground;
    if (this.materials.length && !!this.movers === !!waves) return;
    for (const material of this.materials) material.dispose();
    this.movers = waves && { high: new THREE.Vector4(), phase: new THREE.Vector4(), rise: { value: 0 } };
    const { hides, bed, top } = waves ? wavingMaterials(this.looks, waves, this.movers) : waterMaterials(this.looks);
    this.materials = hides ? [hides, bed, top] : [bed, top];
  }

  layPieces() {
    const { ground } = this,
      { waves } = ground;
    this.laid = waves ? waves.level.most : ground.water;
    this.wide = 0;
    this.chooseMaterials();
    for (const geometry of new Set(this.root.children.map(mesh => mesh.geometry))) geometry.dispose();
    this.root.clear();
    for (const piece of waterPieces(ground.far, this.laid)) {
      const geometry = geometryOf(piece);
      this.materials.forEach((material, i) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.renderOrder = WATER_ORDER + i * 0.01;
        mesh.matrixAutoUpdate = false;
        this.root.add(mesh);
      });
    }
  }

  // The land game's own, over the whole of this ground at once.
  async makeSheet(water) {
    const all = { position: [], depth: [] };
    this.laid = this.ground.waves?.level.most ?? this.ground.water;
    for (const piece of waterPieces(this.ground.far, this.laid)) {
      for (const value of piece.position) all.position.push(value);
      for (const value of piece.depth) all.depth.push(value);
    }
    if (!all.position.length) return;
    const white = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat);
    white.needsUpdate = true;
    this.white = white;
    this.sheet = await buildWater(
      { size: 2, fog: white, water: { ...water, level: this.laid, fade: (water.fade || 10) * 2 } },
      geometryOf(all)
    );
    if (!this.sheet) return;
    this.sheet.userData.laid = this.laid;
    this.root.add(this.sheet);
  }

  followLevels() {
    if (this.mirror) this.layPieces();
  }

  step(seconds) {
    this.time.value = (this.time.value + seconds) % 36000;
    this.sheet?.userData.tick(seconds);
    const { waves } = this.ground;
    if (waves) this.move(waves);
  }

  // Brings the water to where its waves and its level are now.
  move(waves) {
    if (this.mirror) {
      if (!this.movers || this.laid !== waves.level.most) this.layPieces();
      this.widen(waves.crest + this.laid - Math.min(waves.level.now, waves.level.to));
      this.movers.rise.value = waves.level.now - this.laid;
      waves.waves.forEach(({ now, phase }, i) => {
        this.movers.high.setComponent(i, now);
        this.movers.phase.setComponent(i, phase);
      });
    } else if (this.sheet) {
      if (this.laid < waves.level.most && !this.isLaying) this.layAgain();
      this.sheet.position.z = waves.level.now - this.sheet.userData.laid;
    }
  }

  // Makes the boxes of its pieces so much larger that none is taken for out of sight when it is high or low.
  widen(by) {
    if (this.wide >= by) return;
    for (const { boundingBox, boundingSphere } of new Set(this.root.children.map(mesh => mesh.geometry))) {
      boundingBox.expandByScalar(by - this.wide);
      boundingBox.getBoundingSphere(boundingSphere);
    }
    this.wide = by;
  }

  // Lava, ice and a mod's own water that is to rise higher than it was laid.
  layAgain() {
    const { sheet, white } = this;
    this.isLaying = true;
    this.makeSheet(this.ground.map.terrain.water)
      .then(() => {
        if (this.sheet === sheet) return;
        this.root.remove(sheet);
        letGo(sheet);
        white.dispose();
        if (this.isGone) this.dispose();
      })
      .finally(() => (this.isLaying = false));
  }

  // kind: what falls, or null; level: how strong the weather is; wind: how strong its wind, or null
  fallOn(kind, level, wind) {
    if (this.weather) weatherOnWater(this.byWeather, kind, level, wind, this.weather);
  }

  // The level it mirrors at: under the eye too where that is in the trough of a wave.
  mirrorLevel(camera) {
    const { water, waves } = this.ground,
      eye = camera.matrixWorld.elements[14];
    return waves && eye > water - waves.crest ? Math.min(water, eye - UNDER_EYE) : water;
  }

  // The boxes round the pieces of it that are in view.
  seenIn(camera) {
    if (camera.matrixWorld.elements[14] <= this.mirrorLevel(camera)) return [];
    frustum.setFromProjectionMatrix(viewed.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return [...new Set(this.root.children.map(mesh => mesh.geometry.boundingBox))].filter(box => frustum.intersectsBox(box));
  }

  // Draws what the water mirrors. units: those of the battle; draw(eye, craft): draws the sky, the land and those craft
  reflect(renderer, camera, skyFar, units, draw) {
    if (this.sheet) {
      this.root.visible = false;
      this.sheet.userData.mirror(renderer, camera, eye => draw(eye, []));
      this.root.visible = true;
      return;
    }
    const boxes = this.mirror ? this.seenIn(camera) : [];
    if (!boxes.length) {
      this.odd = false;
      return;
    }
    const isDetailed = this.isDetailed();
    this.odd = !this.odd;
    if (!isDetailed && !this.odd) return;
    const craft = isDetailed ? units.filter(unit => this.mirrors(unit, camera)) : [];
    this.mirror.sizeTo(renderer, isDetailed ? 1 : 0.5);
    this.mirror.level = this.mirrorLevel(camera);
    this.mirror.place(camera, skyFar);
    // (one drawn for two frames is asked for by the next one too, from another place)
    if (isDetailed) {
      const turned = turnedBy(this.weather) + SEA_BENDS * (this.ground.waves?.steepest || 0);
      this.mirror.cropTo(boxes, Math.abs(this.bend) * (1 + turned / MOST_BEND), drawnBy(this.weather), this.ground.water);
    }
    this.root.visible = false;
    this.mirror.draw(renderer, eye => draw(eye, craft));
    this.root.visible = true;
  }

  mirrors(unit, { matrixWorld: { elements } }) {
    return unit.isFighter && !unit.dead && !!unit.obj && unit.z < this.ground.water + CRAFT_HIGH && Math.hypot(unit.x - elements[12], unit.y - elements[13]) < CRAFT_FAR;
  }

  dispose() {
    this.isGone = true;
    this.mirror?.dispose();
    this.white?.dispose();
    letGo(this.root);
  }
}
