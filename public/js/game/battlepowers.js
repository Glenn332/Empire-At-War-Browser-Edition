// Story powers in battle (NEW_POWER_FOR_ALL / REMOVE_POWER_FROM_ALL): a faction's ability of one unit type switched on
// or off over its Initially_Enabled. The galaxy keeps the same switches on each player (abilityoverride.js); a battle
// starts with the campaign's and hands its own back, since the original keeps them on the one player object both modes
// share. Kept on the world as { FACTION: { 'TYPE|ABILITY': disabled } }.
import { overrideState } from './abilityoverride.js';

const key = s =>
  String(s || '')
    .trim()
    .toUpperCase();
const entry = (type, ability) => key(type) + '|' + key(ability);

// The switches the galaxy players carry, for a battle set-up.
export function campaignPowers(players) {
  const out = {};
  for (const p of players || [])
    if (p?.abilityOverrides && Object.keys(p.abilityOverrides).length) out[key(p.faction)] = { ...p.abilityOverrides };
  return out;
}

// A peer's switches, checked: faction -> 'TYPE|ABILITY' -> boolean, bounded.
export function plainPowers(powers) {
  const out = {};
  for (const [faction, map] of Object.entries(powers || {}).slice(0, 64)) {
    if (typeof faction !== 'string' || !map || typeof map !== 'object') continue;
    const own = {};
    for (const [k, v] of Object.entries(map).slice(0, 512))
      if (typeof k === 'string' && k.length < 256 && typeof v === 'boolean') own[k] = v;
    out[faction.slice(0, 128)] = own;
  }
  return out;
}

// Takes a battle's switches back onto the galaxy players.
export function takeBattlePowers(players, powers) {
  if (!powers || typeof powers !== 'object') return;
  for (const p of players || []) {
    const map = powers[key(p.faction)];
    if (!map || typeof map !== 'object') continue;
    const own = (p.abilityOverrides ||= {});
    for (const [k, v] of Object.entries(map))
      if (typeof k === 'string' && typeof v === 'boolean') {
        own[k] = v;
        overrideState.any = true;
      }
  }
}

// Sets one switch. Returns whether it changed.
export function setBattlePower(world, faction, type, ability, disabled) {
  if (!world || !faction || !type || !ability) return false;
  const all = (world.powerOverrides ||= {}),
    map = (all[key(faction)] ||= {}),
    k = entry(type, ability),
    was = map[k];
  map[k] = !!disabled;
  return was !== !!disabled;
}

// Whether a faction's ability of a unit type is on: its switch if a story set one, else `initially`.
export function powerOn(world, faction, type, ability, initially = true) {
  const map = world?.powerOverrides?.[key(faction)],
    k = entry(type, ability);
  return map && k in map ? !map[k] : initially;
}

// An activated unit ability a story switched off for this faction (only an explicit switch counts).
export function powerSwitchedOff(world, faction, type, def) {
  const name = def?.gui;
  return !!name && !powerOn(world, faction, type?.name || type, name, true);
}

// The campaign switches a battle starts with: the factions whose reinforcements a story turned off (the flag sits on
// each galaxy player, as the original keeps it on the one player object both modes share) and the story fog switch.
// A land battle always starts with its fog on, as the original switches it on when a land battle begins; a space
// battle keeps the switch as the galaxy left it.
export function campaignReinforcementsOff(players) {
  return (players || []).filter(p => p?.reinforcementsDisabled).map(p => key(p.faction));
}
export const campaignFog = (galaxy, mode) => mode === 'land' || !galaxy?.storyFogOff;

// Battle story rewards whose effect is on the galaxy (TacticalStoryHost.galaxyReward), replayed by the galaxy's story
// host when the battle hands back.
const GALAXY_REWARDS = new Set([
  'SWITCH_CONTROL',
  'GIVE_BLACK_MARKET',
  'SET_TECH_LEVEL',
  'TUTORIAL_PLAYER',
  'LOAD_CAMPAIGN',
  'BUILDABLE_UNIT',
  'DISABLE_REINFORCEMENTS',
  'ENABLE_FOW',
  'LOCK_UNIT',
  'ENABLE_BUILDABLE',
  'DISABLE_BUILDABLE',
  'SET_MAX_TECH_LEVEL'
]);
export function plainGalaxyRewards(list) {
  if (!Array.isArray(list)) return undefined;
  return list
    .filter(r => r && GALAXY_REWARDS.has(r.reward) && Array.isArray(r.rewards))
    .slice(0, 256)
    .map(r => ({
      reward: r.reward,
      rewards: r.rewards.slice(0, 16).map(v => String(v ?? '').slice(0, 256)),
      owner: typeof r.owner === 'string' ? r.owner.slice(0, 128) : null,
      name: String(r.name || '').slice(0, 128)
    }));
}
export function replayGalaxyRewards(story, list) {
  if (!story?.reward) return;
  for (const r of plainGalaxyRewards(list) || [])
    try {
      story.reward({ name: r.name, reward: r.reward, rewards: r.rewards, plot: { owner: r.owner } });
    } catch (error) {
      story.errors?.set(r.name, error.message);
    }
}
