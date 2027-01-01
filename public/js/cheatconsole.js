// The "cheats" console command: reads what was typed, checks the game takes cheats, and sends the order the
// mode's own way (game/cheats.js runs it). Single player always; multiplayer only when the host turned Cheats on.
import { addCommand } from './aidebug.js';
import { reveal } from './game/reveal.js';
import { db } from './gamedata.js';
import { cheatsAllowed } from './game/cheats.js';

const FIND_LIMIT = 25;

// the switches a galaxy or battle already has on: from its save, or from the galaxy or battle before it
function startingSwitches(game) {
  const galactic = modeOf(game) === 'galactic',
    flags = (galactic ? game.galaxy : game.world)?.cheatFlags,
    owner = galactic ? String(game.localFaction ?? game.me).toUpperCase() : game.lookAt ? game.me : game.human;
  const isOn = name => !!flags?.[name].has(owner);
  return {
    unlimitedcredits: isOn('unlimitedCredits'),
    instantbuild: isOn('instantBuild'),
    godmodeall: isOn('godOwners'),
    reveal: isOn('revealed'),
    unlimitedpopcap: !!flags?.unlimitedPopulation,
    unlimitedgalacticpopcap: !!flags?.unlimitedGalacticPopulation,
    teleportfleets: isOn('teleportFleets'),
    unlockunits: isOn('unlockedUnits'),
    // the same two switches turned on for this player only
    'unlimitedpopcap me': isOn('population'),
    'unlimitedgalacticpopcap me': isOn('galacticPopulation'),
    godIds: new Set([...(flags?.godUnits || [])].map(unit => unit.id))
  };
}

// what the console remembers per game, to say which way a switch went (space battles run on another thread)
const switchesByGame = new WeakMap();
const switchesOf = game => {
  let switches = switchesByGame.get(game);
  if (!switches) switchesByGame.set(game, (switches = startingSwitches(game)));
  return switches;
};

function modeOf(game) {
  if (!game) return '';
  if (game.galaxy && game.zoomOut) return 'galactic';
  if (game.lookAt && game.world) return 'land';
  return game.world && game.command ? 'space' : '';
}

const isNetworked = game => !!(game.net || game.lock || (game.setup && game.setup.net));

function sendCheat(game, mode, order) {
  const cmd = { c: 'cheat', ...order };
  if (mode === 'galactic') game.order(cmd);
  else game.command(cmd);
}

function switchValue(word, current) {
  const value = (word || '').toLowerCase();
  if (value === 'on') return true;
  if (value === 'off') return false;
  return value ? null : !current;
}

function selectedIds(game) {
  const selection = (game.ui && game.ui.selection) || [];
  return selection.filter(entity => entity && !entity.dead && entity.id).map(entity => entity.id);
}

function typeLabel(type) {
  const text = type.str('Text_ID');
  const shown = text ? db.t(text) : '';
  return shown && shown !== type.name ? type.name + '  (' + shown + ')' : type.name;
}

// a ship someone can build or a named hero: props, cinematic stand-ins and fighters of a squadron are left out
const isBuildableShip = type =>
  !!type.str('Space_Model_Name') &&
  (type.num('Build_Cost_Credits', 0) > 0 || type.num('Tactical_Build_Cost_Multiplayer', 0) > 0 || type.bool('Is_Named_Hero'));

// what a spawn can hand out: companies on land, squadrons and ships in space, any of them in the galaxy
function fitsMode(type, mode) {
  const company = type.has('Company_Units'),
    spaceForce = type.has('Squadron_Units') || isBuildableShip(type);
  if (mode === 'space') return spaceForce;
  if (mode === 'land') return company;
  return company || spaceForce;
}

const comparable = text =>
  String(text)
    .toLowerCase()
    .replace(/[\s_-]+/g, '');

function findTypes(text, mode) {
  const wanted = comparable(text),
    found = [];
  for (const type of db.types.values()) {
    if (!fitsMode(type, mode)) continue;
    const textId = type.str('Text_ID');
    if (comparable(type.name).includes(wanted) || (textId && comparable(db.t(textId)).includes(wanted))) found.push(type);
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

// the exact type name, or the one type whose name or in-game name is the text
function spawnType(text, mode) {
  const exact = db.type(text);
  if (exact) return exact;
  const wanted = comparable(text);
  const named = findTypes(text, mode).filter(type => comparable(type.name) === wanted || comparable(db.t(type.str('Text_ID'))) === wanted);
  return named.length === 1 ? named[0] : null;
}

// the order kind each console switch sends
const SWITCH_ORDERS = {
  unlimitedcredits: 'unlimited',
  instantbuild: 'build',
  godmodeall: 'godall',
  unlimitedpopcap: 'population',
  unlimitedgalacticpopcap: 'galacticpopulation',
  teleportfleets: 'teleport',
  unlockunits: 'unlockunits',
  reveal: 'reveal'
};

const CHEATS = [
  ['credits <amount>', 'galaxy and battles: adds credits (a negative amount takes them away; in the galaxy past the credit cap)'],
  ['unlimitedcredits [on|off]', 'galaxy and battles: credits stay topped up at ' + (999999).toLocaleString()],
  ['instantbuild [on|off]', 'galaxy and battles: units, buildings and upgrades finish at once (what is queued too)'],
  ['research [max]', 'galaxy: the next tech level (max: the highest); battles: every upgrade your structures offer'],
  ['spawn <type> [count]', 'galaxy: units at the selected planet (yours); battles: units in your reinforcement pool'],
  ['find <text>', 'lists unit types whose name contains the text, to use with spawn'],
  ['heal', 'battles: the selected units back to full health, shields and hardpoints'],
  ['godmode [on|off]', 'battles: the selected units take no damage'],
  ['godmodeall [on|off]', 'battles: none of your units take damage'],
  [
    'unlimitedpopcap [on|off] [me]',
    'battles: units cost no population and the cap reads ' +
      (9999).toLocaleString() +
      ', in space and on the ground, for every side (computer players too) or with me for you only; galaxy: the same in its battles'
  ],
  ['unlimitedgalacticpopcap [on|off] [me]', 'galaxy: units cost no population, for every faction (computer players too) or with me for yours only'],
  ['teleportfleets [on|off]', 'galaxy: your fleets jump straight to any planet you send them to, past the hyperlanes, and arrive at once'],
  ['unlockunits [on|off]', 'galaxy: you can build units that a mod has greyed out, such as ships you have no crews for'],
  ['reveal [on|off]', 'galaxy and battles: lifts the fog of war on your screen'],
  ['win', 'galaxy: you win the campaign; battles: you win the battle']
];

function printHelp(print, game) {
  print('cheats <cheat> [...]  (the switches flip when on or off is left out)');
  print('What you switch on stays on between the galaxy and its battles, and in saved games.');
  for (const [usage, help] of CHEATS) print('  ' + usage.padEnd(34) + help);
  if (!game || !modeOf(game)) print('Start a battle or a campaign to use them.');
  else if (!cheatsAllowed(game.setup, isNetworked(game)))
    print('This multiplayer game was started without cheats: the host turns Cheats on in the game options.');
  else print(isNetworked(game) ? 'The host turned cheats on: every player may use them.' : 'Cheats are on (single player).');
}

function runCheat(args, print) {
  const game = globalThis.game,
    mode = modeOf(game),
    name = (args[0] || '').toLowerCase();
  if (!name || name === 'help') return printHelp(print, game);
  if (name === 'find') {
    const text = args.slice(1).join(' ');
    if (!text) return print('find takes part of a unit name, such as: cheats find tie');
    const found = findTypes(text, mode);
    if (!found.length)
      return print('no unit type matches "' + text + '"' + (mode === 'space' || mode === 'land' ? ' for a ' + mode + ' battle' : ''));
    for (const type of found.slice(0, FIND_LIMIT)) print('  ' + typeLabel(type));
    if (found.length > FIND_LIMIT) print('  ... and ' + (found.length - FIND_LIMIT) + ' more: type more of the name');
    return;
  }
  if (!mode) return print('cheats work in a battle or a campaign');
  if (!cheatsAllowed(game.setup, isNetworked(game)))
    return print('cheats are off in this multiplayer game: the host has to turn Cheats on in the game options before the start');
  const switches = switchesOf(game),
    battle = mode !== 'galactic';
  switch (name) {
    case 'credits': {
      const amount = Math.round(+args[1]);
      if (!Number.isFinite(amount) || !amount) return print('credits takes an amount, such as: cheats credits 10000');
      sendCheat(game, mode, { k: 'credits', n: amount });
      return print((amount > 0 ? 'added ' : 'took ') + Math.abs(amount).toLocaleString() + ' credits');
    }
    case 'unlimitedcredits':
    case 'instantbuild':
    case 'godmodeall':
    case 'unlimitedpopcap':
    case 'unlimitedgalacticpopcap':
    case 'teleportfleets':
    case 'unlockunits':
    case 'reveal': {
      // the population switches take "me" (either side of on/off) to turn it on or off for this player only
      const words = args.slice(1).map(word => word.toLowerCase()),
        me = name.endsWith('popcap') && words.includes('me'),
        key = me ? name + ' me' : name,
        on = switchValue(words.find(word => word !== 'me' || !me), switches[key]);
      if (on === null) return print(name + ' takes on or off' + (name.endsWith('popcap') ? ', and me for you only' : ''));
      if (name === 'godmodeall' && !battle) return print('godmodeall is for battles');
      if (['unlimitedgalacticpopcap', 'teleportfleets', 'unlockunits'].includes(name) && battle) return print(name + ' is for the galaxy');
      switches[key] = on;
      // (the galaxy lifts its own fog once the order has run)
      if (name === 'reveal' && battle) reveal(game, on, 'cheat');
      sendCheat(game, mode, { k: SWITCH_ORDERS[name], on, ...(me ? { me: true } : {}) });
      if (!name.endsWith('popcap')) return print(name + ' ' + (on ? 'on' : 'off'));
      if (me) return print(name + ' ' + (on ? 'on' : 'off') + ' for you' + (!on && switches[name] ? ' (still on for every side)' : ''));
      return print(name + ' ' + (on ? 'on' : 'off') + ' for every side' + (!on && switches[name + ' me'] ? ' (still on for you)' : ''));
    }
    case 'research':
      sendCheat(game, mode, { k: 'research', max: (args[1] || '').toLowerCase() === 'max' });
      return print(battle ? 'every upgrade your structures offer is researched' : 'tech level raised');
    case 'spawn': {
      const last = args[args.length - 1],
        hasCount = args.length > 2 && /^\d+$/.test(last),
        count = hasCount ? +last : 1,
        typeName = args.slice(1, hasCount ? -1 : undefined).join('_');
      const type = spawnType(typeName, mode);
      if (!type) {
        const close = typeName ? findTypes(typeName, mode).slice(0, 8) : [];
        print(typeName ? 'no unit type "' + typeName + '"' : 'spawn takes a unit type, such as: cheats spawn TIE_Fighter_Squadron 2');
        if (close.length) print('did you mean: ' + close.map(t => t.name).join(', '));
        return;
      }
      if (!fitsMode(type, mode)) return print(type.name + ' cannot be called into a ' + mode + ' battle');
      if (mode === 'galactic') {
        const planet = game.galaxy.planets[game.selected];
        if (!planet) return print('select one of your planets first');
        if (planet.owner !== (game.localFaction ?? game.me)) return print('the selected planet is not yours');
        sendCheat(game, mode, { k: 'spawn', type: type.name, n: count, p: planet.index });
        return print(count + ' x ' + type.name + ' sent to ' + (db.t(planet.type?.str?.('Text_ID')) || planet.name));
      }
      sendCheat(game, mode, { k: 'spawn', type: type.name, n: count });
      return print(count + ' x ' + type.name + ' added to your reinforcements');
    }
    case 'heal':
    case 'godmode': {
      if (!battle) return print(name + ' is for battles');
      const ids = selectedIds(game);
      if (!ids.length) return print('select some of your units first');
      if (name === 'heal') {
        sendCheat(game, mode, { k: 'heal', u: ids });
        return print('healed ' + ids.length + ' selected');
      }
      const allOn = ids.every(id => switches.godIds.has(id)),
        on = switchValue(args[1], allOn);
      if (on === null) return print('godmode takes on or off');
      for (const id of ids) on ? switches.godIds.add(id) : switches.godIds.delete(id);
      sendCheat(game, mode, { k: 'god', u: ids, on });
      return print('godmode ' + (on ? 'on' : 'off') + ' for ' + ids.length + ' selected');
    }
    case 'win':
      sendCheat(game, mode, { k: 'win' });
      return print('victory');
  }
  print('unknown cheat "' + name + '", "cheats" lists them');
}

const SWITCHES = new Set([...Object.keys(SWITCH_ORDERS), 'godmode']);

// Tab completion: the cheat, then on/off, max, or a unit type the battle (or the galaxy) can take
function completeCheat(args) {
  if (!args.length) return ['help', ...CHEATS.map(([usage]) => usage.split(' ')[0])];
  const name = args[0].toLowerCase();
  if (name.endsWith('popcap') && args.length === 2) return ['on', 'off', 'me'];
  if (args.length > 1) return [];
  if (SWITCHES.has(name)) return ['on', 'off', ...(name.endsWith('popcap') ? ['me'] : [])];
  if (name === 'research') return ['max'];
  if (name === 'spawn') {
    const mode = modeOf(globalThis.game);
    return [...(db.types?.values() || [])]
      .filter(type => fitsMode(type, mode))
      .map(type => type.name)
      .sort((a, b) => a.localeCompare(b));
  }
  return [];
}

addCommand(
  'cheats',
  '[cheat] ...',
  'credits, unlimited credits, instant build, research, spawn, teleport fleets, heal, godmode and more. Alone: the list',
  runCheat,
  completeCheat
);
