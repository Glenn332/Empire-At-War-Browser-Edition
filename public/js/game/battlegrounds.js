// Fights a battle in space over a land map, for a mode with <Battle_Ground> (groundfiles.js). The machine that decides
// about the battle chooses the map once and writes it into the setup, and every page makes the same ground of it.
import { getModelData, preloadModels } from '../model.js';
import { loadMapHeader } from '../ted.js';
import { FlightGround } from './flightground.js';
import { gameModes, modeSetup, withChoices, withControlRules } from './gamemodes.js';
import { sceneryModels } from './groundthings.js';
import { asksForGround, groundsOf, offeredGrounds } from './groundfiles.js';

const BLACK = 0.14; // a haze darker than this stands as a black band round the ground

const planetOf = async map => (await loadMapHeader(map).catch(() => null))?.planet?.trim().toUpperCase() || '';

// The offered ground at the planet of the map the setup asks for, or null.
async function groundAtHome(grounds, { mapFile }) {
  const planet = mapFile ? await planetOf(mapFile) : '';
  if (planet) for (const ground of grounds) if (ground.isOffered && (await planetOf(ground.map)) === planet) return ground;
  return null;
}

function anyGround(grounds, chance) {
  const offered = grounds.filter(ground => ground.isOffered);
  return offered[Math.floor(chance() * offered.length)] || null;
}

// What a battle over a ground adds to its setup: { modes, mapFile, ground: { map, seed, numbers } }. Null when none of its
// modes can be fought over one, and without `ground` when this battle is not. One of the ground maps is always fought
// over; chance decides for the ground only where the planet of the chosen map has one.
export async function decideGround(setup, chance = Math.random) {
  const known = await gameModes(),
    chosen = await withControlRules(setup),
    sites = new Map();
  for (const { id } of chosen) {
    const mode = known.find(other => other.id === id),
      grounds = await groundsOf(mode);
    if (!mode?.ground) continue;
    sites.set(id, { mode, grounds, own: grounds.find(({ map }) => map.toUpperCase() === String(setup.mapFile).toUpperCase()), home: await groundAtHome(grounds, setup) });
  }
  if (!sites.size) return null;
  const isOffered = ({ id, ground }, name, value) => !ground || ground.setting !== name || ground.value !== value || !!sites.get(id).home,
    modes = await withChoices(chosen, chance, isOffered);
  for (const [index, entry] of modes.entries()) {
    const { mode, grounds, own, home } = sites.get(entry.id) || {},
      site = own || (asksForGround(mode, entry.settings) && (home || anyGround(grounds, chance)));
    if (!site) continue;
    const { map, numbers } = site;
    modes[index] = { ...entry, settings: { ...entry.settings, [mode.ground.setting]: mode.ground.value } };
    return { modes, mapFile: map, ground: { map, numbers, seed: (chance() * 4294967296) >>> 0 } };
  }
  return { modes };
}

// The maps to choose from for a mode as its settings are now, or null when it is fought in space.
export async function groundMapsFor(mode) {
  if (!mode?.ground) return null;
  if (!asksForGround(mode, modeSetup(mode).settings)) return null;
  const maps = (await offeredGrounds(mode)).map(ground => ground.map);
  return maps.length ? maps : null;
}

// The setting of the sky and light, the same one on every page.
function environmentFor({ environments = [], environment }, seed) {
  const clear = environments.filter(({ name, fog }) => name !== 'Cinematic' && !(fog?.on && Math.max(...fog.color) < BLACK)),
    offered = clear.length ? clear : environments;
  return offered.length ? offered[seed % offered.length] : environment;
}

// Makes the map of a battle out of a land map: an empty battlefield as large as its ground, which is map.ground.
export async function layGround(land, { seed, numbers }) {
  await preloadModels([...sceneryModels(land, numbers?.city)]);
  const ground = new FlightGround(land, numbers, getModelData),
    environment = environmentFor(land, seed);
  return {
    ...land,
    objects: [],
    terrain: null,
    playMin: [-ground.halfX, -ground.halfY],
    playMax: [ground.halfX, ground.halfY],
    environments: environment ? [environment] : [],
    environment,
    activeEnvironment: 0,
    ground
  };
}

const LOOK_EVERY = 1000;
// For a screen where a map is chosen: calls changed(maps or null) now and whenever the settings of the mode ask for
// something else. Returns what stops it.
export function watchGrounds(modeNow, changed) {
  let told = 'null';
  const look = async () => {
    const maps = await groundMapsFor(modeNow()),
      text = JSON.stringify(maps);
    if (!timer || text === told) return;
    told = text;
    changed(maps);
  };
  let timer = setInterval(look, LOOK_EVERY);
  look();
  return () => {
    clearInterval(timer);
    timer = 0;
  };
}
