// The shield over a place on the ground, seen from the sky: a dome that shows where it is struck, flickers when it is
// weak and burns away when it falls. It has the pictures and colour of the shields its faction has on land.
import * as THREE from 'three';
import { db } from '../gamedata.js';
import { loadTexture } from '../dds.js';
import { getModelData, preloadModels } from '../model.js';
import { BLOW_NAMES, DOME_BLOWS, domeMaterial } from './groundmaterials.js';

const BLOW_SECONDS = 0.8,
  FALL_SECONDS = 1.5,
  RISE_SECONDS = 1;
const OWN_COLOR = 0.45; // how much of the look's own colour is in it: the game's would hardly be seen over snow
const PICTURES = { map: 'NB_ShieldBase.tga', bend: 'NB_ShieldRipple.tga' };

const isShieldBase = type => /BASE_SHIELD/i.test(type.str('LandBehavior')) && !!type.str('Land_Model_Name');

// The building whose shield a faction's domes look like.
function shieldBaseOf(faction, named) {
  const own = named && db.type(named);
  if (own) return own;
  const all = [...db.types.values()].filter(isShieldBase);
  return all.find(type => type.str('Affiliation').toUpperCase().includes(faction.toUpperCase())) || all[0];
}

async function shieldMaterial(faction, look) {
  const type = shieldBaseOf(faction, look.shieldUnit),
    model = type?.str('Land_Model_Name');
  if (model) await preloadModels([model]).catch(() => {});
  const subs = getModelData(model)?.meshes.flatMap(mesh => mesh.subs) || [],
    params = subs.find(sub => /shield/i.test(sub.material?.shader || ''))?.material.params || {},
    color = (type?.str('Shield_Normal_Color') || '0.2, 0.2, 0.8').split(/[\s,]+/).map(Number).slice(0, 3),
    brightest = Math.max(...color) || 1,
    tint = new THREE.Color(...color.map(value => value / brightest)).lerp(new THREE.Color(...look.shieldColor), OWN_COLOR);
  return domeMaterial({ map: loadTexture(params.BaseTexture || PICTURES.map), bend: loadTexture(params.DistortionTexture || PICTURES.bend), tint });
}

class Dome {
  constructor(dome, geometry, material) {
    this.dome = dome;
    this.material = material;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.renderOrder = 3;
    this.blows = [];
    this.isUp = false;
    this.changed = Infinity; // seconds since it went up or down
  }

  strike(x, y, z) {
    const { dome } = this;
    this.blows.unshift({ way: new THREE.Vector3(x - dome.x, y - dome.y, z - dome.z).normalize(), age: 0 });
    this.blows.length = Math.min(this.blows.length, DOME_BLOWS);
  }

  // strength: of its shield, 0 to 1. Returns whether it fell just now.
  step(seconds, strength) {
    const { dome, mesh, material } = this,
      look = material.uniforms.look.value,
      hasFallen = this.isUp && !dome.isUp;
    if (this.isUp !== dome.isUp) {
      this.isUp = dome.isUp;
      this.changed = 0;
    } else this.changed += seconds;
    mesh.visible = this.isUp || this.changed < FALL_SECONDS;
    if (!mesh.visible) return hasFallen;
    mesh.position.set(dome.x, dome.y, dome.z);
    mesh.scale.setScalar(dome.radius);
    look.x += seconds;
    look.y = this.isUp ? Math.min(1, this.changed / RISE_SECONDS) : 1;
    look.z = Math.max(0, 1 - strength * 2.5);
    look.w = this.isUp ? 0 : this.changed / FALL_SECONDS;
    for (const blow of this.blows) blow.age += seconds;
    this.blows = this.blows.filter(blow => blow.age < BLOW_SECONDS);
    BLOW_NAMES.forEach((name, i) => {
      const blow = this.blows[i];
      material.uniforms[name].value.set(blow?.way.x ?? 0, blow?.way.y ?? 0, blow?.way.z ?? 1, blow ? blow.age / BLOW_SECONDS : 1);
    });
    return hasFallen;
  }
}

export class GroundShields {
  // hasFallen(dome): called when one falls
  constructor(ground, look, hasFallen = () => {}) {
    this.ground = ground;
    this.look = look;
    this.hasFallen = hasFallen;
    this.root = new THREE.Group();
    this.root.name = 'BattleShields';
    // (the upper part of a ball, and a little of what is under the ground, for slopes; its middle is its foot)
    this.geometry = new THREE.SphereGeometry(1, 96, 48, 0, Math.PI * 2, 0, Math.PI * 0.6).rotateX(Math.PI / 2);
    this.domes = new Map();
    this.coming = new Set();
    this.isGone = false;
  }

  async take(dome) {
    this.coming.add(dome);
    const faction = String(dome.owner?.team?.factionName || dome.owner?.factionName || dome.faction || ''),
      material = await shieldMaterial(faction, this.look);
    if (this.isGone) {
      material.dispose();
      return;
    }
    const drawn = new Dome(dome, this.geometry, material);
    this.domes.set(dome, drawn);
    this.root.add(drawn.mesh);
  }

  step(seconds) {
    for (const dome of this.ground.domes) if (!this.coming.has(dome)) this.take(dome).catch(error => console.warn('shield dome', error));
    for (const [dome, drawn] of this.domes) if (drawn.step(seconds, dome.strength ?? 1)) this.hasFallen(dome);
  }

  // Shows a blow on a dome at a place, when one is there.
  strike(x, y, z, room) {
    for (const [dome, drawn] of this.domes)
      if (dome.isUp && Math.abs(Math.hypot(x - dome.x, y - dome.y, z - dome.z) - dome.radius) < room) {
        drawn.strike(x, y, z);
        return true;
      }
    return false;
  }

  dispose() {
    this.isGone = true;
    this.geometry.dispose();
    for (const { material } of this.domes.values()) material.dispose();
  }
}
