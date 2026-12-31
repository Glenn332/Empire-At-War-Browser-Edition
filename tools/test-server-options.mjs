// The options of the game modes and the battles of a conquest in the settings of a dedicated server
// (server/modeoptions.mjs, server/games.mjs), and what the guide says about them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installPageStandIns } from '../server/standins.mjs';

installPageStandIns(globalThis);
const { chosenOptions, optionName, optionsOf, rangeOf } = await import('../server/modeoptions.mjs'),
  { readConfig } = await import('../server/config.mjs'),
  { CONQUEST_BATTLES, roomSettings, unknownSettings } = await import('../server/games.mjs'),
  { readGameModes } = await import('../public/js/game/gamemodes.js'),
  { forceRows, landOverlordRow, PILOT_DEFAULTS, pilotRows } = await import('../public/js/game/battlefrontsettings.js');

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'),
  shipped = name => readGameModes(read(`public/mods/${name.toLowerCase()}/Data/XML/Modes/${name}.xml`)),
  [battlefront] = shipped('Battlefront'),
  modes = [battlefront, ...shipped('Planetary')],
  chosen = wanted => Object.fromEntries(chosenOptions(wanted, modes).map(({ setting, value }) => [setting.name, value]));

assert.deepEqual(
  chosen({
    battlefront: {
      landTickets: 300,
      Land_Overlord: true,
      vehicles: 'unlimited',
      skyCapitals: 'off',
      conquestTickets: 2.5,
      fighterSize: 1.5
    }
  }),
  { Land_Tickets: 300, Land_Overlord: true, Vehicles: 31, Sky_Capitals: 0, Conquest_Tickets: 25, Fighter_Size: 150 }
);
const refused = (options, why) => assert.throws(() => chosen(options), why);
refused({ battlefront: { landTickets: 20 } }, /landTickets has to be 50 to 50000, not 20/);
refused({ battlefront: { landTickets: '300' } }, /has to be 50 to 50000/);
refused({ battlefront: { landOverlord: 1 } }, /true or false/);
refused({ battlefront: { tickets: 20 } }, /no option "tickets". There are: landTickets, spaceTickets/);
refused({ battlefront: { sensitivity: 1 } }, /no option "sensitivity"/);
refused({ battlefield: {} }, /no mode "battlefield". Those with options are: Battlefront/);
refused({ planetary: { cloudFlight: true } }, /no options a server can set/);
refused({ battlefront: 5 }, /list of options/);

// a mod's own mode, with a row of its own and one with choices
const [duel] = readGameModes(`<Game_Modes><Game_Mode Name="Duel_Mode"><Text>Duel</Text><Tweaks_Page Name="Duel"><Group Name="g">
  <Setting Name="Rounds" Min="1" Max="9" Default="3" /><Setting Name="Map_Size" Type="Choice" Choices="Small,Very large" />
  <Setting Name="Music" Type="Toggle" Scope="Personal" /></Group></Tweaks_Page></Game_Mode></Game_Modes>`);
assert.deepEqual(
  chosenOptions({ duel: { rounds: 5, mapSize: 'very large' } }, [duel]).map(({ value }) => value),
  [5, 2]
);
assert.throws(() => chosenOptions({ 'Duel mode': { mapSize: 'huge' } }, [duel]), /"Small", "Very large"/);

const settings = (...words) => readConfig(['--gameFolder', '.', ...words]);
assert.deepEqual(settings().modeOptions, {});
assert.deepEqual(settings('--modeOptions', '{"battlefront":{"soldiers":80}}').modeOptions, { battlefront: { soldiers: 80 } });
assert.throws(() => settings('--modeOptions', 'soldiers'), /as JSON/);
assert.throws(() => settings('--modeOptions', '[]'), /list of options/);
assert.equal(settings('--conquestBattles', 'planetary').conquestBattles, 'planetary');
assert.throws(() => settings('--conquestBattles', 'space'), /Unknown conquestBattles "space". Use one of: normal, battlefront-land/);

// A name that the game does not have is told, and no reason to stop.
assert.equal(unknownSettings({ game: 'space', settings: { popCap: 37, fog: false } }), null);
assert.match(
  unknownSettings({ game: 'space', settings: { popcap: 37 } }),
  /^Unknown in settings: popcap\. The game "space" has: credits, popCap,/
);
assert.match(
  unknownSettings({ game: 'campaign', settings: { popCap: 37, tech: 1 } }),
  /^Unknown in settings: popCap\. .*landPopCap, spacePopCap/
);
assert.deepEqual(settings('--settings', '{"popcap":37}').settings, { popcap: 37 });

// Every option of the battle has a place its game reads it from.
for (const { input } of optionsOf(battlefront)) assert(pilotRows[input] || forceRows[input] || input === landOverlordRow.input, input);

// The page of a player who joins goes by the host's choice, every other page by its own.
const { decidedByHost } = await import('../public/js/game/battlefrontsettings.js'),
  sent = { fighterSpeed: 1.5 };
assert.equal(decidedByHost({ battlefront: sent, shooterNet: { role: 'client' } }, 'fighterSpeed', 1), 1.5);
assert.equal(decidedByHost({ battlefront: sent, shooterNet: { role: 'host' } }, 'fighterSpeed', 1), 1);
assert.equal(decidedByHost({ battlefront: { fighterSpeed: '9' }, net: { me: 2 } }, 'fighterSpeed', 1), 1, 'nothing but a number');
assert.equal(decidedByHost({ net: { me: 2 } }, 'fighterSpeed', 1), 1, 'a host that sent none');

// The guide names every option with its range and what it is when left out.
const guide = read('public/dedicated-server.html'),
  fold = id => guide.match(new RegExp(`<details id="${id}">[\\s\\S]*?</details>`))[0],
  entries = [...fold('options-battlefront').matchAll(/<dt><code>(\w+)<\/code><\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)].map(([, name, text]) => [
    name,
    text.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')
  ]);
assert.deepEqual(
  entries.map(([name]) => name),
  optionsOf(battlefront).map(optionName),
  'the options of Battlefront in the guide'
);
const shownDefault = ({ input, toggle }) => {
  if (toggle) return 'Off if left out';
  const { key, scale } = pilotRows[input] || {};
  if (!key) return `${forceRows[input].initial / (forceRows[input].scale || 1) || 'None'} if left out`;
  return `${key === 'size' ? PILOT_DEFAULTS[key] : PILOT_DEFAULTS[key] * scale} if left out`;
};
for (const [index, setting] of optionsOf(battlefront).entries()) {
  const [name, text] = entries[index];
  if (!setting.toggle) assert(text.includes(rangeOf(setting).split(',')[0]), `the guide gives the range of ${name}: ${rangeOf(setting)}`);
  assert(text.includes(shownDefault(setting)), `the guide says of ${name}: ${shownDefault(setting)}`);
}
for (const name of Object.keys(CONQUEST_BATTLES)) assert(fold('options-conquest').includes(`<code>${name}</code>`), name);
const namesIn = list => [...list.matchAll(/<dt><code>(\w+)<\/code>/g)].map(([, name]) => name);
for (const [id, game] of [
  ['options-skirmish', 'space'],
  ['options-planetary', 'planetary'],
  ['options-conquest', 'campaign']
])
  assert.deepEqual(namesIn(fold(id).split('<dl').at(-1)), roomSettings(game), `the room settings in the guide: ${id}`);
console.log('server options: ok');
