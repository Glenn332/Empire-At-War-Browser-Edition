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
const dialog = {
  // the list of pages scrolls with the wheel
  el: { addEventListener() {} },
  ctl: () => ({ style: {}, setAttribute() {}, addEventListener() {} }),
  show() {}, on() {}, check() {}, combo() {}, scroll() {}, onLanguageRefresh() {},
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
    // Every row of every page fits in the panel. The list of pages on the left scrolls (IDC_TWEAK_SCROLL_LIST), so its
    // buttons may go on below.
    for (const control of extra) {
      if (!/^IDC_TWEAK_PAGE_\d+(_TITLE)?$/.test(control.id)) assert.ok(control.y + control.h <= 393, control.id);
    }
    return dialog;
  }
});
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
