import { isMade } from './madetypes.js';

// The start of the names of the types made from buildings of the land battles (groundbuildings.js). They have the size
// they were made with.
export const BUILDING_NAME = 'GROUND_';
export const isLandBuilding = type => isMade(type) && type.name.startsWith(BUILDING_NAME);

// Which model file a type has on a land map: a variant can override the default model and keep its parent's choices for
// each kind of terrain.
const terrainModels = new WeakMap();

export function landModelName(type, map) {
  const fallback = type.str('Land_Model_Name');
  if (!fallback || !map?.terrainType || !type.raw?.('Land_Terrain_Model_Mapping')) return fallback;
  let models = terrainModels.get(type);
  if (!models) {
    models = new Map();
    const mapping = type.list('Land_Terrain_Model_Mapping');
    for (let i = 0; i + 1 < mapping.length; i += 2) {
      const terrain = mapping[i].toUpperCase();
      if (!models.has(terrain)) models.set(terrain, mapping[i + 1]);
    }
    terrainModels.set(type, models);
  }
  return models.get(map.terrainType.toUpperCase()) ?? fallback;
}
