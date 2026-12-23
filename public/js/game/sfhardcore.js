// Hardcore: the hardest difficulty of the Starfighter battle modes (Flash Action, Fleet Battle, Deep Strike). The AI
// flies the hardcore row of sfdifficulty.js, and every pilot, human and AI, flies under these rules:
// - A craft's blaster hit on another craft's bare hull takes at least a set share of that hull: a fighter goes down to
//   about four (HARDCORE.hits), a bomber to about five (bomberHits). Ship guns, torpedoes and missiles do what they do on
//   any difficulty.
// - HARDCORE.shieldHits: a craft's blaster hit on another craft's shields takes at least one part in this many of them (an
//   ion shot does not). 0: shields take what they take on any difficulty.
// - A crash flown in at crashKill of the craft's deadly speed (sfcrash.js) or faster destroys it; a scrape only hurts.
// - The HUD has no lead marker (the cockpits' targeting computers still show theirs) and no "enemy on your six"
//   warning, no minimap, and the radar shows only what is within `radar`.
// The host's choice of AI difficulty turns it on, so a joined page knows it from the battle's players.
import { opponentDifficulty } from './sfdifficulty.js';
import { boostClassOf } from './sfdefs.js';
import { sfOwn } from './sffactions.js';

export const HARDCORE = { shieldHits: 5, hits: 3.5, bomberHits: 5, crashKill: 0.5, radar: 1100 };

const MODES = new Set(['flash_action', 'bf2_fleet_battle', 'deep_strike']);

// Hardcore's name in the AI lists: a mod that names its own levels has one in its style.
const NAMES = { 1770851727: 'AI on Glitterstim' };
export const hardcoreLabel = () => sfOwn(NAMES) || 'Hardcore AI';

// Whether `world`'s battle is played on Hardcore.
export function hardcoreOn(world) {
  const m = world?.starfighterMode;
  return !!m && MODES.has(m.kind) && opponentDifficulty(world) === 'hardcore';
}

const craftHit = (target, from, laser) => laser && !!target?.isFighter && !!from?.isFighter;

// What a blaster hit (`laser`, not an ion shot) from `from` that would take `d` of craft `target`'s shields takes of them on
// Hardcore. (a hair over its share, so rounding never leaves a sliver for one more hit)
export function hardcoreShield(target, from, laser, d) {
  return craftHit(target, from, laser) && HARDCORE.shieldHits > 0 && d > 0 && target.maxShield > 0 ? Math.max(d, (target.maxShield / HARDCORE.shieldHits) * 1.000001) : d;
}

// The hull damage `d` a blaster hit (`laser`) from `from` does to craft `target`, whose shields were down, on Hardcore.
export function hardcoreHull(target, from, laser, d) {
  if (!craftHit(target, from, laser) || !(target.maxHealth > 0)) return d;
  return Math.max(d, target.maxHealth / (boostClassOf(target.type) === 'bomber' ? HARDCORE.bomberHits : HARDCORE.hits));
}
