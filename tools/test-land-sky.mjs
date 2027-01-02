import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { db } from '../public/js/gamedata.js';
import { skySettings, skyLimits } from '../public/js/game/skysettings.js';
import { SkyBattle, conquestSkyFleet, skirmishSkyFleet } from '../public/js/game/skybattle.js';
import { SkyWar } from '../public/js/game/skywar.js';
import { Menus } from '../public/js/game/menus.js';

const page = readFileSync(new URL('../public/play.html', import.meta.url), 'utf8');
const off = {};
const inputs = new Map();
const sliders = new Map();
const labels = new Map();
const scrolledRows = new Map(); // the rows each scroll bar of the dialog can move its page by
const ROW = 31, LOWEST = 393;
let controls = [];
const dialog = {
  el: { addEventListener() {} },
  ctl: () => ({ style: {}, setAttribute() {}, addEventListener() {} }),
  show() {}, on() {}, check() {}, combo() {}, scroll: (id, rows) => scrolledRows.set(id, rows), onLanguageRefresh() {},
  slider: (id, current, change) => sliders.set(id, change),
  setText: (id, text) => labels.set(id, typeof text === 'function' ? text() : text)
};
// the Battlefront pages come from the embedded mod's own file
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('file:')) return new Response(readFileSync(fileURLToPath(path)));
  return path.startsWith('api/find') ? new Response('[]') : new Response(null, { status: 404 });
};
globalThis.document = { getElementById: id => inputs.get(id) };
for (const setting of skySettings) {
  const input = page.split('id="' + setting.input + '"')[1]?.split('>')[0];
  assert.ok(input?.includes('min="0"') && input.includes('max="' + setting.max + '"'));
  assert.equal(setting.show(0), 'Off');
  off[setting.flag] = 0;
  inputs.set(setting.input, { value: setting.initial, dispatchEvent() {} });
}
await Menus.prototype.tweaks.call({
  push(name, { extra }) {
    controls = extra;
    return dialog;
  }
});
// every row of a page is inside the dialog, if need be after scrolling
let rowsOfPage = [];
const pageButtons = []; // (they scroll on their own)
for (const control of controls) {
  if (/^IDC_TWEAK_PAGE_\d+(_TITLE)?$/.test(control.id)) {
    pageButtons.push(control);
    continue;
  }
  if (control.id === 'IDC_TWEAK_SCROLL_LIST') rowsOfPage = pageButtons;
  if (!control.id.startsWith('IDC_TWEAK_SCROLL_')) {
    rowsOfPage.push(control);
    continue;
  }
  const scrolled = Math.max(0, scrolledRows.get(control.id) ?? 0) * ROW;
  for (const row of rowsOfPage) assert.ok(row.y + row.h - scrolled <= LOWEST, row.id);
  rowsOfPage = [];
}
for (const setting of skySettings) {
  const id = [...labels].find(([key, text]) => key.endsWith('_LABEL') && text === setting.label)[0].replace(/_LABEL$/, '');
  const change = sliders.get(id);
  change(1);
  assert.equal(inputs.get(setting.input).value, setting.max);
  change(0);
  assert.equal(inputs.get(setting.input).value, 0);
  assert.equal(labels.get(id + '_VALUE'), 'Off');
}

function ship(name, category, member) {
  return {
    name,
    str: key => key === 'Ship_Class' ? category : '',
    has: key => key === 'Ship_Class' || key === 'Space_Model_Name' || (key === 'Squadron_Units' && !!member),
    list: key => key === 'Squadron_Units' && member ? [member] : [],
    tuples: key => name === 'Carrier' && key === 'Starting_Spawned_Units_Tech_0' ? [['Wing', '2']] : []
  };
}
const roster = {
  fighters: [ship('Wing', 'Fighter', 'Scout')],
  bombers: [ship('Flight', 'Bomber', 'Heavy')],
  frigates: [ship('Escort', 'Corvette')],
  capitals: [ship('Carrier', 'Capital')]
};
const types = Object.values(roster).flat().concat(ship('Scout', 'Fighter'), ship('Heavy', 'Bomber'));
db.type = name => types.find(type => type.name === name);
const empty = { ships: [], squads: [] };
assert.deepEqual(skirmishSkyFleet(roster, 2, off), empty);
assert.deepEqual(skirmishSkyFleet(roster, 2, skyLimits({})), {
  ships: ['Carrier', 'Escort'], squads: ['Wing', 'Wing', 'Wing']
});
assert.deepEqual(skirmishSkyFleet(roster, 2, { ...off, skyFrigates: 2 }).ships, ['Escort', 'Escort']);
const bombers = skirmishSkyFleet(roster, 2, { ...off, skyBombers: 1 });
assert.deepEqual(bombers, { ships: [], squads: ['Flight'] });
const sky = { sides: [{ fighters: [], bombers: [] }], waiting: [] };
SkyWar.prototype.configureFleet.call(sky, [{ side: 0, ...bombers }]);
assert.deepEqual(sky.sides[0].fighters, []);
assert.deepEqual(sky.sides[0].bombers, [db.type('Heavy')]);
assert.ok(sky.waiting.length && sky.waiting.every(entry => entry.kind === 'bomber'));

const present = { owner: 'Blue', planet: 'Home', units: [['Carrier'], ['Escort', null, -1, { owner: 'Red' }]] };
const campaign = {
  planet: 'Home',
  galaxy: { fleets: [present, { ...present, leg: {} }, { ...present, planet: 'Away' }] }
};
Object.assign(globalThis, off);
assert.deepEqual(conquestSkyFleet(campaign, 'Blue', 3), { ships: ['Carrier'], squads: ['Wing', 'Wing'] });
assert.deepEqual(conquestSkyFleet(campaign, 'Red', 3), { ships: ['Escort'], squads: [] });
assert.deepEqual(conquestSkyFleet(campaign, 'Green', 3), empty);

// An empty plan skips map loading and reaches clients even if their own sliders are on.
globalThis.location = { search: '' };
const network = { role: 'host', skyStart(info) { this.skyInfo = info; } };
const game = { setup: {}, factions: ['Blue', 'Red'], shooterNet: network };
const battle = () => Object.assign(Object.create(SkyBattle.prototype), {
  game, sky: { sides: [{ side: 0 }, { side: 1 }], homes: new Map() }
});
const host = battle();
await host.start();
assert.ok(host.disabled);
assert.deepEqual(network.skyInfo, { disabled: true });
network.role = 'client';
globalThis.skyFighters = 3;
const client = battle();
await client.start(network.skyInfo);
assert.ok(client.disabled);
console.log('Land skirmish sky limits, loading fleet, conquest ownership and multiplayer clear skies passed');
