// The ships of a battle that is only there to be seen (distantbattle.js), as pictures. While the battle begins each ship is
// photographed once, as it lies, in the light of the map and from where players will see it. From then on it is a flat
// picture that turns to the viewer, and all of them together are one draw, however detailed the models are.
import * as THREE from 'three';
import { db } from '../gamedata.js';
import { buildModel, getModelData, lighting, STEALTH, updateBillboards } from '../model.js';
import { DistantModels } from './distantmodels.js';
import { shipAt } from './distantplan.js';

const WIDE = 2048; // the sheet with all pictures
const BAND = 512; // it is filled in bands of this height
const BANDS = 8;
const FINE = 2; // each picture is taken this many times larger
const SHARP = 1400; // pixels for a radian of the view
const EDGE = 3; // pixels between two pictures
const BUDGET = 5; // milliseconds a frame may spend on pictures
const PER_FRAME = 10;
const FADE = 2.5; // seconds in which the ships appear
const LIGHTER = 1.3; // their dark sides, or a ship lit from behind is a black hole in the sky
const FROM_BELOW = [0.16, 0.2, 0.27]; // the light of a planet under them
const NOWHERE = new THREE.Matrix4().set(0, 0, 0, 9, 0, 0, 0, 9, 0, 0, 0, 9, 0, 0, 0, 1); // outside every shadow
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

const point = new THREE.Vector3();
const place = { x: 0, y: 0, z: 0 };
const axes = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const UP = new THREE.Vector3(0, 0, 1);
const within = (value, low, high) => Math.min(high, Math.max(low, value));

// How a model lies that flies along the ship's course. Its bow points along -y.
function turnOf(ship, out) {
  const [x, y, z] = axes;
  y.set(-ship.dx, -ship.dy, -ship.dz);
  x.crossVectors(y, UP).normalize();
  z.crossVectors(x, y);
  x.applyAxisAngle(y, ship.roll);
  z.applyAxisAngle(y, ship.roll);
  return out.makeBasis(x, y, z);
}

function wholeShip({ type, data, color }) {
  const ship = buildModel(data, { teamColor: color, fresh: true });
  for (const [name, mesh] of ship.meshByName)
    if (/BLAST|GIRDER/.test(name) || name === 'SHIELD' || STEALTH.test(name)) mesh.visible = false;
    else if (name.startsWith('ENGINE')) mesh.visible = true;
  for (const name of type.list('HardPoints')) {
    const part = db.hardpoint(name),
      model = getModelData(part?.str('Model_To_Attach')),
      bone = model && (ship.bone(part.str('Attachment_Bone')) || ship.bone(part.str('Collision_Mesh')));
    if (bone) bone.add(buildModel(model, { teamColor: color, fresh: true }).root);
  }
  return ship;
}

function wholeRoot(kind) {
  const ship = wholeShip(kind);
  ship.syncFromBones();
  return ship.root;
}

function hasTextures(root) {
  let ready = true;
  root.traverse(node => {
    for (const { value } of Object.values(node.material?.uniforms || {})) if (value?.userData?.pending) ready = false;
  });
  return ready;
}

// Puts boxes in rows, tallest first, and says for each which band it is in and where. False when the sheet is too small.
export function packPictures(boxes, wide = WIDE, high = BAND, bands = BANDS) {
  let band = 0,
    x = 0,
    y = 0,
    row = 0;
  for (const box of [...boxes].sort((one, other) => other.high - one.high || other.wide - one.wide)) {
    if (box.wide > wide || box.high > high) return false;
    if (x + box.wide > wide) {
      x = 0;
      y += row;
      row = 0;
    }
    if (y + box.high > high) {
      band++;
      x = y = row = 0;
    }
    if (band >= bands) return false;
    Object.assign(box, { band, x, y });
    x += box.wide;
    row = Math.max(row, box.high);
  }
  return true;
}

export class DistantShips {
  // kinds: for each side what its ships look like, as { type, data, box, scale, color, length }
  // near: how many of the nearest are models, as { most, always }, or null
  constructor(scene, plan, kinds, bounds, near = null) {
    this.scene = scene;
    this.plan = plan;
    this.kinds = kinds;
    this.bounds = bounds;
    this.near = near?.most ? new DistantModels(scene, plan, near) : null;
    this.camera = new THREE.OrthographicCamera();
    this.pictures = plan.ships.map((ship, number) => this.pictureOf(ship, number)).filter(Boolean);
    this.fitPictures();
    this.models = new Map();
    this.next = 0;
    this.cleared = -1;
    this.reading = false;
    this.mesh = null;
    this.shown = 0;
    this.gone = false;
    this.sheet = null;
    this.targets = null;
    this.studio = null;
    this.stand = null;
  }

  get isReady() {
    return !!this.mesh;
  }

  // The camera where most players will be: over the middle of the map, on the ship's side of it. For a ship above or below
  // the map it is right under or over it. True for such a one.
  aim(ship) {
    const { camera, bounds } = this,
      { min, max } = bounds,
      near = (axis, share) => {
        const middle = (min[axis] + max[axis]) / 2,
          half = ((max[axis] - min[axis]) / 2) * share;
        return within(ship[axis], middle - half, middle + half);
      },
      isSteep = Math.hypot(ship.x - near('x', 1), ship.y - near('y', 1)) < Math.abs(ship.z) * 0.8;
    camera.up.set(0, isSteep ? 1 : 0, isSteep ? 0 : 1);
    camera.position.set(isSteep ? ship.x : near('x', 0.5), isSteep ? ship.y : near('y', 0.5), 0);
    camera.lookAt(ship.x, ship.y, ship.z);
    camera.updateMatrixWorld();
    return isSteep;
  }

  // Where the hull is in that view: the middle of it seen from the ship's place, and half its size.
  pictureOf(ship, number) {
    const kind = this.kinds[ship.side][ship.kind];
    if (!kind) return null;
    const isSteep = this.aim(ship),
      right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0),
      up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1),
      turn = turnOf(ship, new THREE.Matrix4()),
      { min, max } = kind.box,
      seen = new THREE.Box2();
    for (const x of [min.x, max.x])
      for (const y of [min.y, max.y])
        for (const z of [min.z, max.z]) {
          point.set(x, y, z).multiplyScalar(kind.scale).applyMatrix4(turn);
          seen.expandByPoint(new THREE.Vector2(point.dot(right), point.dot(up)));
        }
    return {
      number,
      kind,
      steep: isSteep ? Math.sign(ship.z) : 0,
      away: this.camera.position.distanceTo(point.set(ship.x, ship.y, ship.z)),
      x0: seen.min.x,
      x1: seen.max.x,
      y0: seen.min.y,
      y1: seen.max.y
    };
  }

  // As sharp as they fit on the sheet.
  fitPictures() {
    for (let sharp = SHARP; sharp > 20; sharp *= 0.9) {
      for (const picture of this.pictures) {
        const width = picture.x1 - picture.x0,
          height = picture.y1 - picture.y0,
          scale = Math.min(sharp / picture.away, (BAND - 2 * EDGE - 2) / Math.max(width, height));
        picture.wide = Math.ceil(width * scale) + 2 * EDGE + 1;
        picture.high = Math.ceil(height * scale) + 2 * EDGE + 1;
      }
      if (packPictures(this.pictures)) break;
    }
    this.pictures.sort((one, other) => one.band - other.band);
  }

  // Takes the next pictures, a few in each frame.
  step(renderer) {
    if (this.mesh || this.reading || this.gone) return;
    if (!this.pictures.length) return;
    this.openStudio();
    const { band } = this.pictures[this.next];
    if (!this.modelsReady()) return;
    const restore = this.lightStudio(renderer),
      until = performance.now() + BUDGET;
    try {
      if (this.cleared !== band) this.clear(renderer, band);
      for (let count = 0; count < PER_FRAME && this.pictures[this.next]?.band === band; count++) {
        this.take(renderer, this.pictures[this.next++]);
        if (performance.now() > until) break;
      }
    } finally {
      restore();
    }
    if (this.pictures[this.next]?.band !== band) this.read(renderer, band).catch(error => this.fail(error));
  }

  fail(error) {
    if (!this.gone) console.warn(`Distant battle: ${error.message}`);
    this.dispose();
  }

  openStudio() {
    if (this.studio) return;
    this.studio = new THREE.Scene();
    this.stand = new THREE.Group();
    this.stand.matrixAutoUpdate = false;
    this.studio.add(this.stand);
    this.sheet = new Uint8Array(WIDE * BAND * BANDS * 4);
    // the same pictures on black and on white: what is different is the part of the sky that shows through
    this.targets = [0, 1].map(() => new THREE.WebGLRenderTarget(WIDE * FINE, BAND * FINE));
  }

  modelsReady() {
    for (let index = this.next; index < Math.min(this.pictures.length, this.next + PER_FRAME); index++) {
      const { kind } = this.pictures[index];
      if (!this.models.has(kind)) this.models.set(kind, wholeShip(kind));
      if (!hasTextures(this.models.get(kind).root)) return false;
    }
    return true;
  }

  // The light of the map without its shadows and fog, and some from below. Returns what puts everything back.
  lightStudio(renderer) {
    const target = renderer.getRenderTarget(),
      clear = renderer.getClearColor(new THREE.Color()),
      alpha = renderer.getClearAlpha(),
      { autoClear, syncPipelines } = renderer,
      { shadowOn, shadowMatrix, fogRange, ambient, fillDir2, fillColor2 } = lighting,
      shadow = shadowOn.value,
      changed = [shadowMatrix, fogRange, ambient, fillDir2, fillColor2].map(({ value }) => ({ value, before: value.clone() }));
    renderer.autoClear = false;
    renderer.syncPipelines = true;
    // nothing throws a shadow on them, but a hull shades its own far side
    shadowOn.value = 1;
    shadowMatrix.value.copy(NOWHERE);
    fogRange.value.set(0, 0);
    ambient.value.multiplyScalar(LIGHTER);
    fillDir2.value.set(0, 0, -1);
    fillColor2.value.setRGB(...FROM_BELOW);
    return () => {
      shadowOn.value = shadow;
      for (const { value, before } of changed) value.copy(before);
      renderer.autoClear = autoClear;
      renderer.syncPipelines = syncPipelines;
      renderer.setClearColor(clear, alpha);
      renderer.setRenderTarget(target);
    };
  }

  clear(renderer, band) {
    this.cleared = band;
    this.targets.forEach((target, white) => {
      target.viewport.set(0, 0, WIDE * FINE, BAND * FINE);
      renderer.setRenderTarget(target);
      renderer.setClearColor(new THREE.Color(white, white, white), 1);
      renderer.clear();
    });
  }

  take(renderer, picture) {
    const ship = this.plan.ships[picture.number],
      { kind, away } = picture,
      model = this.models.get(kind),
      { camera, stand } = this;
    turnOf(ship, stand.matrix).scale(point.setScalar(kind.scale)).setPosition(ship.x, ship.y, ship.z);
    stand.add(model.root);
    this.aim(ship);
    camera.left = picture.x0;
    camera.right = picture.x1;
    camera.bottom = picture.y0;
    camera.top = picture.y1;
    camera.near = Math.max(1, away - kind.length * 2);
    camera.far = away + kind.length * 2;
    camera.updateProjectionMatrix();
    this.studio.updateMatrixWorld(true);
    updateBillboards(model, camera);
    model.syncFromBones();
    for (const target of this.targets) {
      target.viewport.set((picture.x + EDGE) * FINE, (picture.y + EDGE) * FINE, (picture.wide - 2 * EDGE) * FINE, (picture.high - 2 * EDGE) * FINE);
      renderer.setRenderTarget(target);
      renderer.render(this.studio, camera);
    }
    stand.remove(model.root);
  }

  async read(renderer, band) {
    this.reading = true;
    const wide = WIDE * FINE,
      high = BAND * FINE,
      pixels = this.targets.map(() => new Uint8Array(wide * high * 4));
    for (const [index, target] of this.targets.entries())
      if (renderer.isWebGLRenderer) renderer.readRenderTargetPixels(target, 0, 0, wide, high, pixels[index]);
      else await renderer.readRenderTargetPixelsAsync(target, 0, 0, wide, high, pixels[index]);
    if (this.gone) return;
    cutOut(...pixels, this.sheet, band * BAND * WIDE * 4);
    this.reading = false;
    if (this.next >= this.pictures.length) this.show();
  }

  show() {
    this.closeStudio();
    const pictures = this.pictures.sort((one, other) => other.away - one.away),
      count = pictures.length,
      uv = new Float32Array(count * 8),
      color = new Float32Array(count * 12),
      index = new Uint32Array(count * 6),
      high = BAND * BANDS;
    // the pictures of each fight, which come into view together
    this.byFight = this.plan.fights.map(() => []);
    this.visible = new Uint8Array(this.plan.fights.length);
    pictures.forEach((picture, number) => {
      const left = (picture.x + EDGE) / WIDE,
        right = (picture.x + picture.wide - EDGE) / WIDE,
        low = (picture.band * BAND + picture.y + EDGE) / high,
        top = (picture.band * BAND + picture.y + picture.high - EDGE) / high;
      uv.set([left, low, right, low, right, top, left, top], number * 8);
      // darker the farther away
      color.fill(0.28 + 0.72 * Math.exp(-Math.max(0, picture.away / this.plan.spread - 10000) / 15000), number * 12, number * 12 + 12);
      index.set([0, 1, 2, 0, 2, 3].map(corner => number * 4 + corner), number * 6);
      this.byFight[this.plan.ships[picture.number].fight].push(number);
    });
    const geometry = new THREE.BufferGeometry();
    this.corners = new THREE.BufferAttribute(new Float32Array(count * 12), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.corners);
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    this.mesh = new THREE.Mesh(geometry, this.material());
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -50;
    this.scene.add(this.mesh);
    this.sheet = null;
  }

  material() {
    const map = new THREE.DataTexture(this.sheet, WIDE, BAND * BANDS, THREE.RGBAFormat);
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return new THREE.MeshBasicMaterial({
      map,
      vertexColors: true,
      fog: false,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor
    });
  }

  // Puts the pictures of the fights in view where their ships are and turns them to the viewer.
  draw(time, dt, view, seen) {
    if (!this.mesh) return;
    if (this.shown < 1) {
      this.shown = Math.min(1, this.shown + dt / FADE);
      this.mesh.material.color.setScalar(this.shown);
      this.mesh.material.opacity = this.shown;
    }
    this.near?.draw(time, view, this.pictures, wholeRoot, turnOf);
    const { array } = this.corners;
    for (let fight = 0; fight < seen.length; fight++) {
      if (seen[fight]) for (const number of this.byFight[fight]) this.place(this.pictures[number], number * 12, time, view, array);
      else if (this.visible[fight]) for (const number of this.byFight[fight]) array.fill(0, number * 12, number * 12 + 12);
      this.visible[fight] = seen[fight];
    }
    this.corners.needsUpdate = true;
  }

  place(picture, offset, time, view, out) {
    if (this.near?.replaces(picture, time)) out.fill(0, offset, offset + 12);
    else this.turn(picture, offset, time, view, out);
  }

  // Without a trace, for as long as the viewer is where the battle cannot be seen.
  setVisible(isVisible) {
    this.mesh.visible = isVisible;
    if (!isVisible) this.near?.hide();
  }

  turn(picture, offset, time, view, out) {
    const { x, y, z } = shipAt(this.plan.ships[picture.number], time, place),
      share = view.shareOf(x, y, z),
      dx = x - view.x,
      dy = y - view.y,
      dz = z - view.z,
      flat = Math.hypot(dx, dy) || 1,
      away = Math.hypot(flat, dz);
    let rx = dy / flat,
      ry = -dx / flat,
      ux = (-dx * dz) / (flat * away),
      uy = (-dy * dz) / (flat * away),
      uz = flat / away;
    if (picture.steep) {
      rx = -picture.steep;
      ry = ux = uz = 0;
      uy = 1;
    }
    for (const [across, up] of CORNERS) {
      const right = across < 0 ? picture.x0 : picture.x1,
        high = up < 0 ? picture.y0 : picture.y1;
      out[offset++] = view.x + (dx + rx * right + ux * high) * share;
      out[offset++] = view.y + (dy + ry * right + uy * high) * share;
      out[offset++] = view.z + (dz + uz * high) * share;
    }
  }

  closeStudio() {
    for (const target of this.targets || []) target.dispose();
    this.models.clear();
    this.targets = this.studio = this.stand = null;
  }

  dispose() {
    this.gone = true;
    this.near?.dispose();
    this.closeStudio();
    this.sheet = null;
    if (!this.mesh) return;
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.map.dispose();
    this.mesh.material.dispose();
    this.mesh = null;
  }
}

// Scales a band down to the sheet, and finds how solid each pixel is by its picture on black and on white.
export function cutOut(black, white, sheet, offset, wide = WIDE, high = BAND) {
  const row = wide * FINE * 4,
    parts = FINE * FINE;
  for (let y = 0; y < high; y++)
    for (let x = 0; x < wide; x++, offset += 4) {
      let red = 0,
        green = 0,
        blue = 0,
        sky = 0;
      for (let down = 0; down < FINE; down++)
        for (let across = 0, at = (y * FINE + down) * row + x * FINE * 4; across < FINE; across++, at += 4) {
          red += black[at];
          green += black[at + 1];
          blue += black[at + 2];
          sky += white[at] - black[at] + white[at + 1] - black[at + 1] + white[at + 2] - black[at + 2];
        }
      sheet[offset] = red / parts;
      sheet[offset + 1] = green / parts;
      sheet[offset + 2] = blue / parts;
      sheet[offset + 3] = 255 - within(sky / 3 / parts, 0, 255);
    }
}
