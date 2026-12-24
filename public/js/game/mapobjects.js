// Which of a space map's own objects a mode shows, for modes with <Map_Objects>: its background props, its asteroids, its
// nebulae and ion storms, and its other props, and how far the planets below the battle are lowered. Every page of a
// multiplayer battle reads this from the settings of the battle while it places the map, so nothing has to be sent. No
// mode shipped with the game has it; without it a map is placed as it is.
import { buildModel, getModelData } from '../model.js';
import { isSuperweaponTarget } from './tacticalsuperweapon.js';

const KINDS = ['Scenery', 'Asteroids', 'Nebulae', 'Structures'];
const PLANET_SIZE = 20000; // a background object at least this big is the planet the battle is fought over
const PLACEHOLDER_SIZE = 2;
const LOWEST_DROP = 100000;

// Each kind is Yes, No or the name of one of the mode's settings, by its attribute.
export function readMapObjects(node) {
  if (!node) return null;
  const drop = parseFloat(node.attrs.Background_Drop),
    planet = parseFloat(node.attrs.Planet_Size);
  return {
    kinds: Object.fromEntries(KINDS.filter(kind => node.attrs[kind]).map(kind => [kind, node.attrs[kind].trim()])),
    drop: Math.min(LOWEST_DROP, Math.max(0, drop || 0)),
    planetSize: planet > 0 ? planet : PLANET_SIZE
  };
}

function modelSize(type) {
  const data = getModelData(type.str('Space_Model_Name')),
    box = data && buildModel(data, { headless: true }).box;
  if (!box || box.isEmpty()) return 0;
  return Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z) * type.num('Scale_Factor', 1);
}

export class MapObjects {
  // rules: what readMapObjects gives. settings: the values of the mode's settings in this battle.
  constructor(rules, settings = {}) {
    this.drop = rules.drop;
    this.planetSize = rules.planetSize;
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

  hides(object) {
    return this.hidden.size > 0 && this.hidden.has(this.kindOf(object));
  }

  // How much lower an object of the background stands than on the map. Only what is below the battle is lowered.
  dropOf({ type, pos }) {
    return this.drop && type.bool('In_Background') && pos[2] + type.num('Layer_Z_Adjust', 0) < 0 ? this.drop : 0;
  }
}
