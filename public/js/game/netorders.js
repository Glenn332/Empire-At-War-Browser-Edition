// Validate wire orders before queuing them. Ownership, prices and other live game rules
// are checked when the order runs, after the preceding orders have changed the world.
const switches = new Set(['unlimited', 'build', 'population', 'reveal']);
const selection = new Set(['move', 'attack', 'guard', 'stop', 'face', 'ability', 'auto', 'garrison', 'ungarrison', 'superweapon']);
const strategic = new Set([
  'move',
  'transfer',
  'embark',
  'land',
  'drop',
  'build',
  'cancel',
  'slot',
  'marker',
  'layoutEmbark',
  'layoutLand',
  'panel',
  'save',
  'sell',
  'battle',
  'tutorialInput',
  'select',
  'zoom',
  'ui',
  'dialog',
  'choice',
  'result',
  'advisorHints',
  'autosaved',
  'popcaps',
  'battleModes',
  'battlefront'
]);

const optionalNumber = value => value == null || Number.isFinite(value);
const optionalIndex = value => value == null || Number.isSafeInteger(value);
const optionalFlag = value => value == null || typeof value === 'boolean';
const text = value => typeof value === 'string' && value.length > 0;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function validSelection(items, formation = false) {
  if (!Array.isArray(items)) return false;
  const seen = formation || items.length > 16 ? new Set() : null;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (formation && (!Array.isArray(item) || item.length !== 3 || !Number.isFinite(item[1]) || !Number.isFinite(item[2]))) return false;
    const id = formation ? item[0] : item;
    if (!Number.isSafeInteger(id) || id <= 0) return false;
    if (seen) {
      if (seen.has(id)) return false;
      seen.add(id);
    } else if (items.indexOf(id) !== i) return false;
  }
  return true;
}

function validCheat(command, galaxy) {
  if (command.u !== undefined && !validSelection(command.u)) return false;
  if (switches.has(command.k)) return optionalFlag(command.on) && optionalFlag(command.me);
  switch (command.k) {
    case 'teleport':
      return galaxy && optionalFlag(command.on);
    case 'galacticpopulation':
      return galaxy && optionalFlag(command.on) && optionalFlag(command.me);
    case 'godall':
      return !galaxy && optionalFlag(command.on);
    case 'credits':
      return Number.isFinite(command.n);
    case 'research':
      return optionalFlag(command.max);
    case 'spawn':
      return text(command.type) && optionalNumber(command.n) && (!galaxy || Number.isSafeInteger(command.p));
    case 'heal':
    case 'god':
      return !galaxy && command.u !== undefined && optionalFlag(command.on);
    case 'win':
      return true;
    default:
      return false;
  }
}

// What a commander who flies a craft may send, a few in one order; the battle checks what each does (squadronpilots.js).
const pilotMessages = new Set(['ss-take', 'ss-free', 'ss-pose', 'ss-aim', 'ss-l', 'ss-do']);
const MOST_PILOT_MESSAGES = 32;
const validPilot = ({ who, say }) => Number.isSafeInteger(who) && Array.isArray(say) && say.length <= MOST_PILOT_MESSAGES && say.every(message => record(message) && pilotMessages.has(message.k));

function tacticalOrder(command, land) {
  if (
    !optionalNumber(command.x) ||
    !optionalNumber(command.y) ||
    !optionalNumber(command.z) ||
    !optionalNumber(command.h) ||
    !optionalIndex(command.t) ||
    !optionalIndex(command.hp) ||
    !optionalIndex(command.m)
  )
    return false;
  if (selection.has(command.c)) {
    if (!validSelection(command.u)) return false;
    if (command.c === 'ability' || command.c === 'auto') return text(command.kind) && optionalFlag(command.on);
    if (command.c === 'ungarrison') return land && optionalIndex(command.q);
    if (command.c === 'garrison') return land && Number.isSafeInteger(command.t);
    if (command.c === 'attack') return !land && Number.isSafeInteger(command.t);
    if (command.c === 'face' || command.c === 'superweapon') return !land;
    if (command.c === 'move' || command.c === 'guard') return !!command.t || (Number.isFinite(command.x) && Number.isFinite(command.y));
    return true;
  }
  switch (command.c) {
    case 'setupMove':
      return !!land && Number.isSafeInteger(command.q) && [command.x, command.y, command.h].every(Number.isFinite);
    case 'endSetup':
      return !!land;
    case 'tutorialInput':
      return command.name === 'click' || command.name === 'drag_select';
    case 'formmove':
      return validSelection(command.p, true);
    case 'build':
      return (
        text(command.type) &&
        optionalIndex(command.n) &&
        (Number.isSafeInteger(command.b) || (land && typeof command.b === 'string' && /^site\d+$/.test(command.b)))
      );
    case 'cancel':
      return text(command.q) && optionalIndex(command.i) && (land || Number.isSafeInteger(command.b));
    case 'pilot':
      return !land && validPilot(command);
    case 'repair':
    case 'special':
      return !land && Number.isSafeInteger(command.t);
    case 'reinforce':
      if (!text(command.type) || (command.ship !== undefined && !text(command.ship))) return false;
      return Number.isFinite(command.x) && Number.isFinite(command.y);
    case 'bomb':
    case 'orbital':
      if (!land) return false;
      return Number.isFinite(command.x) && Number.isFinite(command.y);
    case 'beacon':
      return Number.isFinite(command.x) && Number.isFinite(command.y);
    case 'autofire':
      return typeof command.on === 'boolean';
    case 'retreat':
    case 'autoresolve':
      return true;
    default:
      return false;
  }
}

const galaxyInputs = new Set(['click', 'fleet_tooltip', 'land_tooltip', 'start_fleet_drag', 'start_land_drag', 'close_corruption_dialog']);
export const isGalaxyInput = name => galaxyInputs.has(name);

function strategicOrder(command) {
  if (!strategic.has(command.c)) return false;
  if (command.c === 'result') return Number.isSafeInteger(command.id) && record(command.r);
  if (command.c === 'save')
    return (
      (command.name == null || typeof command.name === 'string') &&
      (command.slot == null || typeof command.slot === 'string' || Number.isSafeInteger(command.slot))
    );
  if (command.c === 'tutorialInput')
    return isGalaxyInput(command.name) || (command.name === 'corruption_info' && Number.isSafeInteger(command.p));
  if (command.c === 'advisorHints') return typeof command.on === 'boolean';
  if (command.c === 'ui') return text(command.name);
  if (command.c === 'build') return text(command.type) && Number.isSafeInteger(command.p);
  if (command.c === 'move' || command.c === 'embark')
    return command.path == null || (Array.isArray(command.path) && command.path.every(Number.isSafeInteger));
  if (command.c === 'popcaps') return optionalIndex(command.land) && optionalIndex(command.space);
  if (command.c === 'battleModes')
    return record(command.modes) && ['land', 'space', 'orbital', 'rts'].every(key => optionalFlag(command.modes[key])) && optionalNumber(command.craftScale);
  if (command.c === 'battlefront') return optionalFlag(command.land) && optionalFlag(command.space) && optionalNumber(command.craftScale);
  return true;
}

export function acceptsOrder(lock, player, command, guest = false) {
  if (!record(command)) return false;
  const host = !guest && player === lock.hostPlayer;
  switch (command.c) {
    case 'pause':
    case 'autosaved':
    case 'desyncdump':
    case 'popcaps':
    case 'battleModes':
    case 'battlefront':
      if (!host) return false;
      if (command.c === 'pause') return true;
      if (command.c === 'desyncdump') return Number.isSafeInteger(command.n);
      break;
    case 'speed':
      return (host || (lock.playing.has(player) && lock.game.anyoneSetsSpeed)) && Number.isFinite(command.s);
    case 'left':
      return !guest && lock.playing.has(player);
  }
  if (!lock.playing.has(player)) return false;
  if (command.c === 'cheat') return lock.cheatsEnabled && validCheat(command, lock.galactic);
  if (command.c === 'spaceOrder')
    return !lock.galactic && !!lock.game.orbitalRTS && record(command.order) && tacticalOrder(command.order, false);
  return lock.galactic ? strategicOrder(command) : tacticalOrder(command, lock.game.landBattle);
}
