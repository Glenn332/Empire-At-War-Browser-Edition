import { modelSettled } from '../model.js';
import { isBuildPadType } from './sim.js';

const MEGABYTE = 1048576;
export const ATTRACT_PRELOAD_BYTES = 256 * MEGABYTE;

// How much art of the types a battle may build is loaded before it starts. A battle alone loads none of it: a type
// loads when it is queued. Space Battlefront, alone or in multiplayer, puts its ships on the field without a queue,
// so it loads everything first, as multiplayer battles and the benchmark do.
export function preloadBudget({ capMB = 0, net = false, attract = false, benchmark = false, battlefront = false } = {}) {
  if (capMB > 0 && !net) return capMB * MEGABYTE;
  if (net || benchmark || battlefront) return Infinity;
  if (attract) return ATTRACT_PRELOAD_BYTES;
  return 0;
}

// Where modelsForType puts what a type can build on the battle thread: aside, to load when it is queued. A build pad
// raises its structure the moment it is ordered, so its list loads with it; a multiplayer battle loads every list.
export const buildsAside = (type, net) => (net || isBuildPadType(type) ? null : []);

export function ensureArtState(artState, type, { factions, modelsForType, settled = modelSettled }) {
  if (!artState || !type) return null;
  const known = artState.get(type);
  if (known !== undefined) return known;
  const modelNames = modelsForType(type, factions, new Set(), new Set(), []);
  const state = [...modelNames].every(name => !name || settled(name)) ? 'here' : 'later';
  artState.set(type, state);
  return state;
}

// The type names a saved battle brings back: its units, what they build, and what waits to arrive.
export function restoreEntityTypes(restore) {
  const battle = restore?.battle;
  if (!battle) return [];
  const names = new Set();
  const add = name => {
    if (name) names.add(name);
  };
  const addQueues = queues => {
    for (const [, items] of queues || []) for (const item of items || []) add(item?.type);
  };
  for (const entity of battle.entities || []) {
    add(entity?.type);
    add(entity?.con?.result);
    addQueues(entity?.q);
  }
  for (const mapObject of Object.values(battle.map || {})) addQueues(mapObject?.q);
  for (const respawn of battle.respawns || []) add(respawn?.type);
  for (const player of battle.players || []) for (const name of player?.reinforcements || []) add(name);
  for (const carried of battle.carried || []) add(carried?.type);
  return [...names];
}
