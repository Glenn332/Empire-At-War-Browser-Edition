// The pilots of factions in space Battlefront (battlefrontpilots.js): what BattlefrontPilotFiles.xml chooses, what the
// game picks without it, and how a mistake in an entry leaves the pick as it was.
import assert from 'node:assert/strict';

const files = new Map();
const keyOf = path => path.replaceAll('/', '\\').toUpperCase();
const put = (path, content) => files.set(keyOf('Data/' + path), new TextEncoder().encode(content).buffer);
globalThis.SWR_OVERLAY = {
  names: [],
  whole: true,
  read: async key => files.get(key) ?? null,
  find: async pattern => [...files.keys()].filter(key => new RegExp(pattern, 'i').test(key))
};

const { db, ObjType } = await import('../public/js/gamedata.js');
const { crewOf, forgetCrews } = await import('../public/js/game/hangar.js');
const { loadBattlefrontPilots } = await import('../public/js/game/battlefrontpilots.js');

const warnings = [];
console.warn = (...message) => warnings.push(message.join(' '));
const warned = pattern => assert(warnings.some(warning => pattern.test(warning)), `${pattern} in ${warnings.join('\n')}`);
async function load() {
  warnings.length = 0;
  forgetCrews();
  await loadBattlefrontPilots();
}

function addUnit(name, properties) {
  const type = new ObjType('GroundInfantry', name);
  for (const [tag, value] of Object.entries(properties)) type.props.set(tag.toLowerCase(), [value]);
  db.types.set(name.toUpperCase(), type);
  return type;
}
const soldier = (name, faction, model, more = {}) => addUnit(name, { CategoryMask: 'Infantry', Affiliation: faction, Land_Model_Name: model, ...more });
const medic = soldier('Infantry_Medic', 'Empire', 'medic.alo');
const clone = soldier('Clone_Trooper', 'Neutral', 'clone.alo', { Land_Model_Anim_Override_Name: 'trooper.alo' });
const rebelPilot = soldier('Rebel_Pilot', 'Rebel', 'pilot.alo');
addUnit('Clone_Squad', { Company_Units: 'Clone_Trooper' });
// the smallest file that reads as a model: one empty skeleton
const emptyModel = String.fromCharCode(0, 2, 0, 0, 0, 0, 0, 0);
put('Art/Models/own.alo', emptyModel);

const list = (...names) => put('XML/BattlefrontPilotFiles.xml', `<Files>${names.map(name => `<File>${name}</File>`).join('')}</Files>`);
const pilots = (file, entries) => put('XML/' + file, `<Battlefront_Pilots>${entries}</Battlefront_Pilots>`);
const pilot = (name, content) => `<Battlefront_Pilot Name="${name}">${content}</Battlefront_Pilot>`;

// ---- no list: the likeliest soldier ----
await load();
assert.deepEqual(crewOf('Empire'), { type: medic, model: 'medic.alo', anim: 'medic.alo' });
assert.deepEqual(crewOf('Rebel'), { type: rebelPilot, model: 'pilot.alo', anim: 'pilot.alo' });
assert.equal(crewOf('Hutts'), null);
assert.deepEqual(warnings, []);

// ---- a unit, a model, and a model on a unit ----
list('Pilots.xml');
pilots(
  'Pilots.xml',
  pilot('Republic', '<Faction>Empire, Hutts</Faction><Unit>Clone_Trooper</Unit>') +
    pilot('Rebels', '<Faction>REBEL</Faction><Land_Model_Name>own.alo</Land_Model_Name>') +
    pilot('Pirates', '<Faction>Pirates</Faction><Unit>Clone_Trooper</Unit><Land_Model_Name>own.alo</Land_Model_Name><Land_Model_Anim_Override_Name>moves.alo</Land_Model_Anim_Override_Name>')
);
await load();
assert.deepEqual(crewOf('Empire'), { type: clone, model: 'clone.alo', anim: 'trooper.alo' });
assert.deepEqual(crewOf('hutts'), crewOf('EMPIRE'), 'a faction without soldiers, and a list of factions');
assert.deepEqual(crewOf('Rebel'), { type: rebelPilot, model: 'own.alo', anim: 'own.alo' }, 'the weapon stays that of the pick');
assert.deepEqual(crewOf('Pirates'), { type: clone, model: 'own.alo', anim: 'moves.alo' });
assert.deepEqual(warnings, []);

// ---- a submod: its file after that of the mod, and then its file in the place of the mod's ----
list('Pilots.xml', 'Submod_Pilots.xml');
pilots('Submod_Pilots.xml', pilot('Submod_Republic', '<Faction>Empire</Faction><Unit>Rebel_Pilot</Unit>'));
await load();
assert.equal(crewOf('Empire').type, rebelPilot);
assert.equal(crewOf('Hutts').type, clone, 'the rest of the mod stays');
warned(/EMPIRE has two pilots, Republic and Submod_Republic/);
list('Pilots.xml');
pilots('Pilots.xml', pilot('Republic', '<Faction>Empire</Faction><Unit>Rebel_Pilot</Unit>'));
await load();
assert.equal(crewOf('Empire').type, rebelPilot);
assert.equal(crewOf('Hutts'), null);

// ---- mistakes leave the pick of the game ----
pilots(
  'Pilots.xml',
  pilot('Gone', '<Faction>Empire</Faction><Unit>Nobody</Unit><Land_Model_Name>gone.alo</Land_Model_Name>') +
    pilot('Squad', '<Faction>Rebel</Faction><Unit>Clone_Squad</Unit>') +
    pilot('Empty', '<Faction>Hutts</Faction>')
);
await load();
assert.equal(crewOf('Empire').model, 'medic.alo');
assert.equal(crewOf('Rebel').model, 'pilot.alo');
assert.equal(crewOf('Hutts'), null);
warned(/Gone names a unit that was not found: Nobody/);
warned(/Gone names a model that was not found: gone\.alo/);
warned(/Squad names a unit without a <Land_Model_Name>/);
warned(/Empty has no <Unit>/);
assert.equal(warnings.length, 4);
console.log('Mods choose the pilots of a faction in Battlefront, and the game picks one without them');
