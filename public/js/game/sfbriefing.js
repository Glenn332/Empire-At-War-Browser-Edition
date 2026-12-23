// What the loading screen says about a Starfighter battle (loadscreen.js): its title, the mode (with Deep Strike's
// target) and where it is fought, and its briefing, from the viewer's side. Player text: see starfighter-hud.md.
// In the texts below:
//   {enemy} {own}   each side as an adjective ("Imperial", "Separatist": SF_ADJECTIVES), always before a noun, so
//                   nothing has to agree with it; {an enemy} adds "a" or "an". A capital ({Enemy}, {An enemy}) starts
//                   a sentence.
//   {near}          "near Kuat", or "in deep space" on a map with no planet
//   {six} {two}     how many transports and escorts a convoy has

import { db } from '../gamedata.js';
import { fleetForFaction, sfIdentity } from './sffactions.js';
import { DS_VARIANTS, dsTargets, findRaidMaps, raidMapsKnown, sfModeKey } from './sfmodes.js';
import { layRaid } from './sflandraid.js';
import { academyPart } from './sfacademyparts.js';
import { DS_ESCORTS, DS_TRANSPORTS } from './sfdeepstrike.js';

export const SF_ADJECTIVES = {
  REBELLION: 'Rebel',
  EMPIRE: 'Imperial',
  ZANN: 'Consortium',
  REPUBLIC: 'Republic',
  CIS: 'Separatist',
  HUTTS: 'Hutt',
  NEWREPUBLIC: 'New Republic',
  ERIADU: 'Eriadu Authority',
  MALDROOD: 'Maldrood',
  PENTASTAR: 'Pentastar',
  ZSINJ: 'Zsinj',
  CSA: 'Corporate Sector',
  EOTH: 'Empire of the Hand',
  MANDALORIANS: 'Mandalorian',
  BLACK_SUN: 'Black Sun',
  UNSC: 'UNSC',
  COVENANT: 'Covenant'
};

const MODE_NAMES = { flash_action: 'Flash Action', bf2_fleet_battle: 'Fleet Battle', deep_strike: 'Deep Strike', flight_academy: 'Flight Academy' };

export const BRIEFINGS = {
  // (Flight Academy's texts and title name no place: where the lessons are flown does not matter to them)
  flight_academy: [
    'Learn the controls one at a time, then use them against a target ship and a drone fighter.',
    'Use each control to move on to the next lesson. A target ship and a drone fighter are your last targets.',
    'Learn to steer, target and fire, then shoot down a drone fighter.'
  ],
  flash_action: [
    '{Own} and {enemy} squadrons have met {near}. Win the opening dogfight to attack first, then destroy the enemy frigates and their flagship.',
    '{An enemy} fleet is holding its position {near}, and our fighters are going in first. Raise our morale with kills, take the offense, and destroy their flagship.',
    'Two fleets are facing each other {near}, and the fighters will decide which one attacks. Take the offense from the {enemy} squadrons, and protect our frigates whenever we lose it.'
  ],
  bf2_fleet_battle: [
    '{An enemy} fleet has jumped in {near}, and ours is there to meet it. Shoot down its fighters and corvettes to drain the enemy tickets.',
    'Both fleets are in position {near}. Shoot down the {enemy} fighters, and watch for their corvettes. Corvette missiles are a danger to every pilot, so destroy them early.',
    'Our squadrons are launching against the {enemy} fleet {near}. The first side to run out of tickets loses, so shoot down all you can and save Battle Points for Elite craft and Heroes.'
  ],
  'deep_strike:capital:attack': [
    '{An enemy} flagship is {near} with only a few cruisers to protect it. Destroy the cruisers, then its systems, and finish it before it can jump.',
    'We have caught {an enemy} flagship away from its fleet {near}. Protect our bombers on their runs, because they do most of the damage.',
    'Our scouts have found {an enemy} flagship {near}. Our tickets are limited, so make each launch count and destroy it before it escapes.'
  ],
  'deep_strike:capital:defend': [
    'Our flagship has been found {near}, and {enemy} bombers are on their way. Protect its cruisers, and hold the attackers off until it can jump.',
    '{An enemy} strike force has caught our flagship {near} with only its cruisers to protect it. Intercept the bombers first, because they do most of the damage.',
    'Our flagship {near} cannot jump yet, and {enemy} squadrons have reached it. The attackers have limited tickets. Shoot them down until they run out or our flagship escapes.'
  ],
  'deep_strike:station:attack': [
    '{An enemy} starbase {near} has only a few cruisers to protect it. Destroy the cruisers, then its systems, and finish it before help arrives.',
    'The {enemy} fleet has left its starbase {near} with few ships to protect it. Attack now, and destroy it before the fleet returns.',
    'We are raiding {an enemy} starbase {near}. Protect our bombers on their runs, because they do most of the damage.'
  ],
  'deep_strike:station:defend': [
    '{Enemy} squadrons are attacking our starbase {near}. Protect its cruisers, and hold the attackers off until help arrives.',
    'Our fleet is away, and {an enemy} strike force has come for our starbase {near}. Intercept its bombers, and keep the starbase alive until the fleet returns.',
    'Our starbase {near} is under attack from {enemy} bombers. The attackers have limited tickets. Shoot them down until they run out or help arrives.'
  ],
  'deep_strike:convoy:attack': [
    '{An enemy} convoy is alone {near}. Destroy every transport before it reaches the jump point.',
    '{Six} {enemy} transports are heading for a jump point {near} with only {two} escorts. Destroy the escorts first, then the transports. If one escapes, we lose.',
    'We have found {an enemy} supply route {near}, and a convoy is on it now. Protect our bombers on their runs, and destroy every transport before the convoy can jump.'
  ],
  'deep_strike:convoy:defend': [
    'Our convoy is {near}, and {enemy} squadrons have found it. Protect the transports until they can jump. If one escapes, we win.',
    '{An enemy} strike force is attacking our convoy {near}. Intercept its bombers, and get at least one transport to the jump point.',
    'Our {six} transports {near} have only {two} escorts, and {enemy} bombers are coming for them. Stay close and shoot the bombers down.'
  ],
  'deep_strike:ground:attack': [
    'We have found {an enemy} base {on}. Destroy its anti-aircraft guns, then its shield generators. Do not fly into the shield over the command center: it destroys any craft that touches it.',
    '{Enemy} reinforcements are on their way to a base {on}. Destroy its command center before they arrive. Nothing gets through its shield, so its shield generators have to go first.',
    'We are raiding {an enemy} base {on}. Protect our bombers on their runs, because they do most of the damage. Keep clear of the shield over the command center until it is down.'
  ],
  'deep_strike:ground:defend': [
    '{Enemy} squadrons are attacking our base {on}. Nothing can hurt the command center while our shield generators stand. Protect them, and do not fly into the shield.',
    '{An enemy} strike force has come for our base {on}. Intercept its bombers, and keep the command center standing until our reinforcements arrive.',
    'Our base {on} is under attack from {enemy} bombers. The attackers have limited tickets. Shoot them down until they run out or help arrives.'
  ]
};

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const count = n => NUMBERS[n] || String(n);
const start = s => s.charAt(0).toUpperCase() + s.slice(1);
const article = s => (/^[aeiou]/i.test(s) ? 'an ' : 'a ') + s;

// Deep Strike's target is picked before the battle loads, so the loading screen can name it. Every page of a lockstep
// battle picks the same one, from the battle's seed. A page that joins a host's battle gets the host's.
// `map` is the battle's map, loaded: a raid on a ground base lays its ground under it (sflandraid.js layRaid), which takes a
// while, so what this returns is waited for.
export async function chooseVariant(setup, map = null) {
  if (sfModeKey(setup.starfighterMode) !== 'deep_strike') return;
  const o = setup.sfOptions || {};
  const raids = raidMapsKnown() || (await findRaidMaps());
  const targets = dsTargets(map);
  let variant = targets.length === 1 ? targets[0] : DS_VARIANTS[o.variant] && (o.variant !== 'ground' || raids.length) ? o.variant : null;
  // (a page in a host's battle rolls what the host does from its seed, and leaves it to the host when there is none)
  if (!variant && setup.sfNet?.role === 'client' && !Number.isFinite(setup.seed)) return;
  if (!variant) {
    const all = targets;
    const roll = Number.isFinite(setup.seed) ? (Math.imul(setup.seed, 2654435761) >>> 0) / 4294967296 : Math.random();
    variant = all[Math.min(all.length - 1, Math.floor(roll * all.length))];
  }
  // (a side with no starbase or transport fields its flagship, as the battle itself would: setupDeepStrike)
  const defender = setup.teamFactions?.[o.attackerTeam === 1 ? 0 : 1];
  if (variant === 'ground') {
    setup.sfOptions = { ...o, variant };
    return map ? layRaid(map, setup, raids) : undefined;
  }
  if (variant !== 'capital' && defender) {
    const ship = fleetForFaction(defender).ships[variant]?.[0];
    if (!db.type(Array.isArray(ship) ? ship[0] : ship)) variant = 'capital';
  }
  setup.sfOptions = { ...o, variant };
}

// The team the viewer flies for (the first, for an observer).
function viewerTeam(setup) {
  const net = setup.net || setup.sfNet;
  const rows = (setup.sfNet && setup.sfNetPlayers) || setup.players || [];
  const me = rows.find(p => p.human && (!net || p.peer === net.me || p.peers?.includes(net.me)));
  return me?.team === 1 ? 1 : 0;
}

// Which briefings a battle has: its mode, with the target and the viewer's part in a Deep Strike.
export function briefingKey(setup) {
  const mode = sfModeKey(setup.starfighterMode);
  if (mode !== 'deep_strike') return mode;
  const o = setup.sfOptions || {};
  return `${mode}:${DS_VARIANTS[o.variant] ? o.variant : 'capital'}:${viewerTeam(setup) === (o.attackerTeam === 1 ? 1 : 0) ? 'attack' : 'defend'}`;
}

export function fillBriefing(text, setup, place) {
  const mine = viewerTeam(setup),
    ids = [0, 1].map(i => sfIdentity(setup.teamFactions?.[i]));
  const own = SF_ADJECTIVES[ids[mine]] || 'our',
    theirs = SF_ADJECTIVES[ids[1 - mine]] || 'enemy';
  const words = {
    own,
    // (both sides can be the same faction)
    enemy: ids[0] === ids[1] ? 'rival ' + theirs : theirs,
    near: place ? 'near ' + place.replace(/^The /, 'the ') : 'in deep space',
    on: place ? 'on ' + place.replace(/^The /, 'the ') : 'on the planet below',
    six: count(DS_TRANSPORTS),
    two: count(DS_ESCORTS)
  };
  words['an enemy'] = article(words.enemy);
  return text.replace(/\{([^}]+)\}/g, (all, k) => {
    const word = words[k.charAt(0).toLowerCase() + k.slice(1)];
    if (word === undefined) return all;
    return /^[A-Z]/.test(k) ? start(word) : word;
  });
}

// The loading screen's title and text. `place` is the planet's name, if the map has one; else the title has the
// map's own name, which may not be a place ("near Asteroid Rush"), so the text leaves it out. The text is never the one
// this kind of battle had last time.
export function sfBriefing(setup, place = '', mapName = '', random = Math.random) {
  const mode = sfModeKey(setup.starfighterMode);
  if (!mode) return null;
  const variant = mode === 'deep_strike' && DS_VARIANTS[setup.sfOptions?.variant];
  const where = (place || mapName).replace(/^The /, 'the ');
  // (Flight Academy's part has its own name, and one line on what it teaches)
  const part = mode === 'flight_academy' && setup.sfOptions?.academy && academyPart(setup.sfOptions.academy);
  if (part && part.id !== 'basic') return { title: `${MODE_NAMES[mode]}: ${part.label}`, text: part.about };
  const title = MODE_NAMES[mode] + (part ? `: ${part.label}` : '') + (variant ? `: ${variant}` : '') + (where && mode !== 'flight_academy' ? ` ${setup.sfOptions?.variant === 'ground' ? 'on' : 'at'} ${where}` : '');
  const key = briefingKey(setup),
    texts = BRIEFINGS[key],
    at = 'swr.sfbriefing.' + key;
  let last = -1;
  try {
    last = parseInt(sessionStorage.getItem(at) ?? '-1', 10);
  } catch {}
  if (!texts?.length) return { title, text: '' };
  const open = texts.map((_, i) => i).filter(i => i !== last);
  const pick = open[Math.min(open.length - 1, Math.floor(random() * open.length))];
  try {
    sessionStorage.setItem(at, String(pick));
  } catch {}
  return { title, text: fillBriefing(texts[pick], setup, place) };
}
