// Which of a space map's own objects a mode shows, for modes with <Map_Objects>: its background props, its asteroids, its
// nebulae and ion storms, and its other props, and how far the planets below the battle are lowered. Every page of a
// multiplayer battle reads this from the settings of the battle while it places the map, so nothing has to be sent. No
// mode shipped with the game has it; without it a map is placed as it is.
import { buildModel, getModelData } from '../model.js';
import { isSuperweaponTarget, isTacticalSuperweapon } from './tacticalsuperweapon.js';

const KINDS = ['Scenery', 'Asteroids', 'Nebulae', 'Structures'];
const PLANET_SIZE = 20000; // a background object at least this big is the planet the battle is fought over
const PLACEHOLDER_SIZE = 2;
const LOWEST_DROP = 100000;
const SMALLEST_PLANET = 4000; // of what is drawn as a planet: anything smaller is a moon

// Each kind is Yes, No or the name of one of the mode's settings, by its attribute.
export function readMapObjects(node) {
  if (!node) return null;
  const drop = parseFloat(node.attrs.Background_Drop),
    planet = parseFloat(node.attrs.Planet_Size);
  return {
    kinds: Object.fromEntries(KINDS.filter(kind => node.attrs[kind]).map(kind => [kind, node.attrs[kind].trim()])),
    drop: Math.min(LOWEST_DROP, Math.max(0, drop || 0)),
    planetSize: planet > 0 ? planet : PLANET_SIZE,
    isPlanetLow: /^\s*low\s*$/i.test(node.attrs.Planet || '')
  };
}

function modelSize(type) {
  const data = getModelData(type.str('Space_Model_Name')),
    box = data && buildModel(data, { headless: true }).box;
  if (!box || box.isEmpty()) return 0;
  return Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z) * type.num('Scale_Factor', 1);
}

// Whether the model of a type is drawn as a planet, with its air.
function isPlanetModel(type) {
  const data = getModelData(type.str('Space_Model_Name'));
  let is = false;
  if (data) buildModel(data).root.traverse(({ isMesh, material }) => (is ||= !!isMesh && !!material.userData?.planet));
  return is;
}

export class MapObjects {
  // rules: what readMapObjects gives. settings: the values of the mode's settings in this battle.
  constructor(rules, settings = {}) {
    this.drop = rules.drop;
    this.planetSize = rules.planetSize;
    this.isPlanetLow = rules.isPlanetLow;
    this.lowPlanet = null; // the type the sky has instead of the planets of the map (planetOf)
    this.planets = new Map();
    this.hidden = new Set(KINDS.filter(kind => rules.kinds[kind] && !this.isOn(rules.kinds[kind], settings)));
    this.sizes = new Map();
  }

  isOn(given, settings) {
    return given in settings ? !!settings[given] : /^(yes|true|1)$/i.test(given);
  }

  sizeOf(type) {
    if (!this.sizes.has(type)) this.sizes.set(type, modelSize(type));
    return this.sizes.get(type);
  }

  // The kind of an object placed on the map; null for one that always stays: markers, the targets of superweapons and the
  // planet itself.
  kindOf({ type, scale }) {
    if (type.bool('Is_Marker') || type.behaviors().has('MARKER') || isSuperweaponTarget(type)) return null;
    if (type.bool('Is_Nebula') || type.bool('Is_Ion_Storm')) return 'Nebulae';
    if (type.bool('Is_Asteroid_Field') || /ASTEROID/i.test(type.name) || /ASTEROID/i.test(type.str('Space_Model_Name'))) return 'Asteroids';
    if (!type.bool('In_Background')) return 'Structures';
    const size = this.sizeOf(type);
    return size > PLACEHOLDER_SIZE && size * (scale || 1) < this.planetSize ? 'Scenery' : null;
  }

  // With Planet="Low" the planets in the background are not drawn in their place: the sky has one of them (spacesky.js).
  isPlanet({ type, scale }) {
    if (!this.planets.has(type)) this.planets.set(type, type.bool('In_Background') && isPlanetModel(type));
    return this.planets.get(type) && this.sizeOf(type) * (scale || 1) >= Math.min(this.planetSize, SMALLEST_PLANET);
  }

  // The type of the planet the battle is over: the largest one below it, of two the higher one, then the last of the map.
  // Null where a superweapon aims at it or has destroyed it: such a planet, and what is left of it, belong on the map.
  // campaign: the campaign's part of the battle's setup. types: every type the battle can bring.
  planetOf(map, campaign = null, types = []) {
    if (!this.isPlanetLow || this.isAimedAt(campaign, types)) return null;
    const large = map.objects.filter(object => object.pos[2] < 0 && this.isPlanet(object)),
      order = ({ type, scale, pos }) => [this.sizeOf(type) * (scale || 1), pos[2]];
    large.reverse().sort((a, b) => order(b)[0] - order(a)[0] || order(b)[1] - order(a)[1]);
    return (this.lowPlanet = large[0]?.type || null);
  }

  // Only a battle of a campaign has a world that can be destroyed.
  isAimedAt(campaign, types) {
    return !!campaign && (!!campaign.galaxy?.planets?.[campaign.planet]?.destroyed || [...types].some(isTacticalSuperweapon));
  }

  // (under a sky that stays as it is the planets stay too)
  keepPlanets() {
    this.lowPlanet = null;
  }

  hides(object) {
    if (this.lowPlanet && this.isPlanet(object)) return true;
    return this.hidden.size > 0 && this.hidden.has(this.kindOf(object));
  }

  // How much lower an object of the background stands than on the map. Only what is below the battle is lowered.
  dropOf({ type, pos }) {
    return this.drop && type.bool('In_Background') && pos[2] + type.num('Layer_Z_Adjust', 0) < 0 ? this.drop : 0;
  }
}
