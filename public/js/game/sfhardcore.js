// Hardcore: the hardest difficulty of the Starfighter battle modes (Flash Action, Fleet Battle, Deep Strike). The AI
// flies the hardcore row of aidifficulty.js, and every pilot, human and AI, flies under these rules:
// - A craft's blaster hit on another craft's bare hull takes at least a set share of that hull: a fighter goes down to
//   about four (HARDCORE.hits), a bomber to about five (bomberHits). Shields, ship guns, torpedoes and missiles do what
//   they do on any difficulty.
// - A crash flown in at crashKill of the craft's deadly speed (sfcrash.js) or faster destroys it; a scrape only hurts.
// - The HUD has no lead marker (the cockpits' targeting computers still show theirs) and no "enemy on your six"
//   warning, no minimap, and the radar shows only what is within `radar`.
// The host's choice of AI difficulty turns it on, so a joined page knows it from the battle's players.
import { opponentDifficulty } from './aidifficulty.js';
import { boostClassOf } from './starfighterdefs.js';
import { sfSource } from './sffactions.js';

export const HARDCORE = { hits: 3.5, bomberHits: 5, crashKill: 0.5, radar: 1100 };

const MODES = new Set(['flash_action', 'bf2_fleet_battle', 'deep_strike']);

// Hardcore's name in the AI lists: a mod that names its own levels has one in its style.
const NAMES = { 1770851727: 'AI on Glitterstim' };
export const hardcoreLabel = () => NAMES[sfSource()] || 'Hardcore AI';

// Whether `world`'s battle is played on Hardcore.
export function hardcoreOn(world) {
  const m = world?.starfighterMode;
  return !!m && MODES.has(m.kind) && opponentDifficulty(world) === 'hardcore';
}

// The hull damage `d` a blaster hit (`laser`) from `from` does to craft `target`, whose shields were down, on Hardcore.
export function hardcoreHull(target, from, laser, d) {
  if (!laser || !target?.isFighter || !from?.isFighter || !(target.maxHealth > 0)) return d;
  return Math.max(d, target.maxHealth / (boostClassOf(target.type) === 'bomber' ? HARDCORE.bomberHits : HARDCORE.hits));
}

// Whether craft `t` is one a torpedo or missile doing `dmg` would finish: its shields down and its hull that low (the
// hardcore AI's killShot).
export const killable = (t, dmg) => !(t.shield > 0 && t.maxShield > 0) && t.health <= dmg;
