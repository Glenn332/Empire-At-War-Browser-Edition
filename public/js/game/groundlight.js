// The daylight, haze and sky of a battle over land: the map's own, a little lighter than the land game has it where the
// sun does not reach, because craft fly right past what is in the shade.
import * as THREE from 'three';
import { lighting, loadModel, setPlanetEnvironment, setWind } from '../model.js';
import { loadALO } from '../alo.js';
import { lightSky, skyMaterial } from './terrain.js';
import { make, textureOf } from './groundclouds.js';
import { SHAPES, landSkyMaterial } from './landsky.js';
import { landModelName } from './landmodels.js';
import { setDepths } from './grounddepths.js';
import { setHazeLayers } from './hazelayers.js';

const PLAIN_HAZE = [0.75, 0.8, 0.85];
const wayOf = light => new THREE.Vector3(...light.dir).normalize();
const radians = degrees => (degrees * Math.PI) / 180;

export function hazeColor(environment) {
  return environment?.fog?.color || PLAIN_HAZE;
}

// What light there is all round: at least `dimmest`, with some of the sky's colour in it.
export function daylightAround(environment, dimmest) {
  const own = Math.max(...environment.ambient, 0.01),
    sky = environment.fog?.color || [1, 1, 1],
    palest = Math.max(...sky, 0.01);
  return environment.ambient.map((value, i) => Math.max(value, dimmest * (0.4 + (0.2 * value) / own + (0.4 * sky[i]) / palest)));
}

// Full sun makes no hull lighter than this lets it (hullLight in model.js), so clouds that take some of it would not show.
const PLAIN_TO = 0.7,
  hullLight = light => (light > PLAIN_TO ? PLAIN_TO + 0.35 * (1 - Math.exp((PLAIN_TO - light) * 2)) : light),
  lightFor = hull => (hull > PLAIN_TO ? PLAIN_TO - Math.log(1 - (hull - PLAIN_TO) / 0.35) / 2 : hull);

// The share of its light a craft in the open gets, so that the clouds of a weather take as much from its hull as from the
// ground (battleweather.js).
export function cloudedShare(environment, look) {
  if (!environment?.clearLights) return 1;
  const onGround = ([sun, ...others]) =>
      Math.max(
        ...daylightAround(environment, look.dimmest).map(
          (value, i) =>
            value + sun.color[i] * look.sun * Math.max(0, wayOf(sun).z) + others.reduce((sum, { color }) => sum + color[i] * 0.8, 0)
        )
      ),
    now = Math.max(0.01, onGround(environment.lights)),
    clear = Math.max(now, onGround(environment.clearLights));
  return Math.min(1, lightFor((hullLight(clear) * now) / clear) / now);
}

// Those of the weather or the time of day count, else those of the look.
export const hazeLayersOf = (environment, look) => environment?.hazeLayers || look.hazeLayers || [];

// lowest: the lowest ground
export function setGroundLight(environment, look, lowest = 0) {
  lighting.fogTint.value.setRGB(...hazeColor(environment));
  lighting.fogRange.value.set(...(environment?.haze || look.haze).map(far => far * (environment?.hazeShare ?? 1)));
  setDepths(lighting, environment?.depths || look.depths);
  setHazeLayers(lighting, hazeLayersOf(environment, look), { sun: environment?.lights?.[0], lowest });
  lighting.lamps.value = environment?.lamps || null;
  if (!environment?.lights) return;
  setPlanetEnvironment(environment);
  const [sun, first, second] = environment.lights,
    ambient = daylightAround(environment, look.dimmest);
  lighting.sunDir.value.copy(wayOf(sun));
  lighting.sunColor.value.setRGB(...sun.color.map(value => value * look.sun));
  lighting.sunSpecular.value.setRGB(...(sun.specular || [1, 1, 1]).map(value => value * 2 * (sun.intensity ?? 0.5)));
  lighting.fillDir.value.copy(wayOf(first).add(wayOf(second)).normalize());
  lighting.fillColor.value.setRGB(...first.color.map((value, i) => (value + second.color[i]) * 0.8));
  lighting.fillColor2.value.setRGB(0, 0, 0);
  lighting.fillWrap.value = 0;
  lighting.ambient.value.setRGB(...ambient);
  lighting.shadowTint.value.setRGB(...(environment.shadow || [0.5, 0.5, 0.5]));
  setWind(environment.wind);
  // (the map's lights as its own effects take them)
  lighting.mapLights.value = {
    lights: environment.lights.map(light => ({ direction: wayOf(light).toArray(), color: [...light.color], specular: [...(light.specular || [1, 1, 1])] })),
    ambient: [...ambient]
  };
  lightSky({ ...lighting.mapLights.value, ambient: environment.ambient });
}

// Stars shine by themselves, whatever the light.
const domeParams = ({ shader, params }) => (/starfield/i.test(shader || '') ? { ...params, Emissive: [0.5, 0.5, 0.5] } : params);

// The domes of a sky's model: the name of each and what its own material says.
const domesIn = data =>
  new Map(
    (data?.meshes || [])
      .filter(mesh => /skydome|starfield/i.test(mesh.subs[0]?.material.shader || ''))
      .map(mesh => [mesh.name.toUpperCase(), domeParams(mesh.subs[0].material)])
  );

// The map's sky in place of the stars.
export class GroundSky {
  // look: the <Land_Sky> of the mod, or null
  constructor(renderer, look = null) {
    this.renderer = renderer;
    this.look = look;
    this.shapes = null; // of the clouds of that sky
    this.stops = new Set(); // of the worker that makes that picture
    this.steps = [];
    this.materials = [];
  }

  async load(map) {
    const { environment } = map;
    for (const type of environment?.landSkies || []) {
      const name = landModelName(type, map),
        [sky, data] = await Promise.all([loadModel(name).catch(() => null), loadALO(name).catch(() => null)]);
      if (!sky) continue;
      const [tilt, turn] = environment.skyAngles?.[type.name.toUpperCase()] || [0, 0];
      sky.root.scale.setScalar(type.num('Scale_Factor', 1));
      sky.root.quaternion.setFromEuler(new THREE.Euler(radians(tilt), 0, radians(turn), 'ZYX')).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2));
      this.dress(sky, data, environment.cover, environment.cover ? undefined : await this.finerDomes(domesIn(data)));
      this.hang(sky);
      return;
    }
  }

  // Domes are drawn with the land's sky material, which goes over into the haze at the horizon (some mods draw theirs as
  // stars, which would hide it); all else keeps its own. None of it has depth: it is behind everything. Weather with clouds of
  // its own (cover) hides the sun and all but the dome. finer: materials of a <Land_Sky> in place of the usual ones
  dress(sky, data, cover, finer = new Map()) {
    const domes = domesIn(data);
    for (const [name, node] of sky.meshByName)
      node.traverse(part => {
        if (!part.isMesh) return;
        const params = domes.get(name);
        if (params) {
          part.material = finer.get(name) || skyMaterial(params, part.geometry);
          if (cover) part.material.uniforms.cover.value.set(...cover, 1);
          this.steps.push(part.material.userData.tick);
        } else {
          const source = part.material;
          part.material = source.clone();
          for (const [key, uniform] of Object.entries(source.uniforms || {})) if (uniform.value?.isTexture) part.material.uniforms[key].value = uniform.value;
          // (a copy of these would be sent also without any layers)
          if (source.uniforms?.hazeLayers) part.material.uniforms.hazeLayers = source.uniforms.hazeLayers;
          part.material.depthTest = part.material.depthWrite = false;
        }
        part.frustumCulled = false;
        // (a sun of the model's own stands where the map puts it, and not where its light comes from)
        const isSun = !params && /sun/i.test(name);
        if (!params && (cover || (finer.size && this.look.glow && isSun))) part.visible = false;
        this.materials.push(part.material);
      });
  }

  // The materials of those domes that a <Land_Sky> draws anew.
  async finerDomes(domes) {
    const { look } = this,
      finer = new Map();
    if (!look || !domes.size) return finer;
    const picture = await make(this.stops, 'map', SHAPES);
    if (!picture) return finer;
    this.shapes = textureOf(picture, { isSmall: true });
    for (const [name, params] of domes) {
      const material = params.CloudTexture && (await landSkyMaterial(params, look, this.shapes));
      if (material) finer.set(name, material);
    }
    return finer;
  }

  hang(sky) {
    const { renderer } = this;
    for (const other of renderer.skydomes) renderer.bgScene.remove(other.root);
    renderer.skydomes = [sky];
    renderer.skyFar = 0;
    renderer.sunMesh = undefined; // (looked for again)
    sky.root.updateMatrixWorld(true);
    sky.root.traverse(part => {
      if (!part.isMesh || !part.geometry) return;
      if (!part.geometry.boundingSphere) part.geometry.computeBoundingSphere();
      const { center, radius } = part.geometry.boundingSphere,
        away = center.clone().applyMatrix4(part.matrixWorld).length();
      renderer.skyFar = Math.max(renderer.skyFar, (away + radius * part.matrixWorld.getMaxScaleOnAxis()) * 1.05);
    });
    renderer.bgScene.add(sky.root);
  }

  step(seconds) {
    for (const step of this.steps) step(seconds);
  }

  dispose() {
    for (const stop of this.stops) stop();
    for (const material of this.materials) material.dispose();
    this.shapes?.dispose();
  }
}
