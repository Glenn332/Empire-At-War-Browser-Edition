// What the scripts of a mod get to know about its settings (the rows of its Tweaks pages). A setting of the battle is the
// same for everyone. A personal one is each player's own: scripts that draw on a player's page read it there as it is
// now, and the script of the battle can ask for it by player. In a battle in space the pages of players who joined tell
// the host theirs.
import { gameModes, gameSettingValue, settingsOf, settingValue, withControlRules } from './gamemodes.js';

const LOOK_EVERY = 1000;
const MOST = 100;

export const ownValue = setting => (setting.input ? gameSettingValue(setting) : settingValue(setting));
const keyOf = setting => `${setting.mode}/${setting.name}`;

// For the scripts of a page: the value of a setting of the mode by its name.
export function settingReader(mode, setup) {
  const settings = new Map(settingsOf(mode).map(setting => [setting.name, setting])),
    battle = setup?.modes?.find(entry => entry.id === mode.id)?.settings || {};
  return name => {
    const setting = settings.get(String(name));
    if (!setting) return undefined;
    return setting.personal ? ownValue(setting) : (battle[setting.name] ?? setting.initial);
  };
}

// A value from another page or a script, held to what the row allows.
export function heldTo(setting, value) {
  if (setting.toggle) return typeof value === 'boolean' ? value : setting.initial;
  return Number.isFinite(value) ? Math.min(setting.maximum, Math.max(setting.minimum, value)) : setting.initial;
}

// For the script of the battle: the personal setting of one player. Where every page runs the scripts they all have to
// read the same, so there it is what the row starts with. Several people can share a player: person is one of them, 0 for
// the one whose page runs the battle and otherwise the number of the page that joined.
export function playerValue(game, player, setting, person) {
  if (game.setup?.net) return setting.initial;
  const isOwn = person === undefined ? player === game.human : person === 0;
  if (isOwn) return game.ownSettings ? heldTo(setting, game.ownSettings[keyOf(setting)]) : ownValue(setting);
  const net = game.spaceShooter?.net,
    told = person === undefined ? net?.toldSettings?.get(player.id) : net?.toldByPeer?.get(person);
  return heldTo(setting, told?.[keyOf(setting)]);
}

// What a page tells the host.
export const personalValues = modes => Object.fromEntries(modes.flatMap(settingsOf).filter(setting => setting.personal).slice(0, MOST).map(setting => [keyOf(setting), ownValue(setting)]));

// The modes of a battle whose settings those are.
export async function chosenModes(setup) {
  const [known, chosen] = await Promise.all([gameModes(), withControlRules(setup)]);
  return known.filter(mode => chosen.some(entry => entry.id === mode.id));
}

export const ownValues = async setup => personalValues(await chosenModes(setup));

// Sends the player's own settings to the host, and again when one changes. Returns what ends it.
export function tellSettings(setup, send) {
  let modes = [],
    told = '{}';
  const look = () => {
    const values = personalValues(modes),
      text = JSON.stringify(values);
    if (text === told) return;
    told = text;
    send(values);
  };
  const timer = setInterval(look, LOOK_EVERY);
  chosenModes(setup).then(found => {
    modes = found;
    look();
  });
  return () => clearInterval(timer);
}

// What a joined page told, without anything that is no setting.
export const readTold = values => Object.fromEntries(Object.entries(values && typeof values === 'object' ? values : {}).filter(([, value]) => typeof value === 'boolean' || Number.isFinite(value)).slice(0, MOST));
