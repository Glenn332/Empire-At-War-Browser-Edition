// Descriptions written by mods (descriptions.js): on the cards of types and for units on the map, with the settings of now,
// errors that leave the game's own text, and nothing at all without such a mod.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const entry = (name, script) =>
  `<Mod_Scripts><Mod_Script Name="${name}"><Description_Script>${script}</Description_Script><Tweaks_Page Name="${name}"><Group Name="g"><Setting Name="On" Type="Toggle" Default="Yes" /></Group></Tweaks_Page></Mod_Script></Mod_Scripts>`;
const MOD = {
  'Data/XML/ModScripts/A_Broken.xml': entry('Broken', 'Mods/Broken'),
  'Data/Scripts/Mods/Broken.lua': 'function On_Describe_Type(type) return nil .. "x" end',
  'Data/XML/ModScripts/Numbers.xml': entry('Numbers', 'Mods/Numbers'),
  'Data/Scripts/Mods/Words.lua': 'Words = { hull = "Hull" }',
  'Data/Scripts/Mods/Numbers.lua': `
  require("Mods/Words")
  function On_Describe_Type(type, tech)
    if not Descriptions.Get_Setting("On") or type.Get_Name() ~= "STAR_DESTROYER" then return nil end
    chance = math.random()
    return { Words.hull .. ": " .. Types.Get_Space_Health(type), Types.Get_Element(type) .. " " .. tech, tostring(Types.Make) .. tostring(Galaxy) .. tostring(io) }
  end
  function On_Add_To_Description(type, tech)
    return Descriptions.Get_Setting("On") and type.Get_Name() == "STAR_DESTROYER" and { "Tech " .. tech, "Built" } or nil
  end
  function On_Describe_Units(units)
    local lines = {}
    for _, unit in ipairs(units) do
      table.insert(lines, (unit.Name or "none") .. " " .. unit.Hull .. " " .. unit.Lost_Hardpoints .. " " .. tostring(unit.Rank_Name) .. " " .. tostring(unit.Next_Rank))
    end
    return lines
  end`
};
const plain = name => name.replace(/\//g, '\\').toUpperCase(),
  added = new Map(Object.entries(MOD).map(([file, text]) => [plain(file), text]));
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
let withMods = false;
const asked = [];
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    asked.push(path);
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...(withMods ? added.keys() : []), ...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const file = decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]),
    own = withMods && added.get(plain(file));
  if (own) return new Response(own);
  const key = archive.resolve(file),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const store = new Map();
globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
const warnings = [];
console.warn = text => warnings.push(String(text));

const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const modes = await import('../public/js/game/gamemodes.js'),
  idle = await import('../public/js/game/descriptions.js?without');
const destroyer = db.type('Star_Destroyer');

// ---- without a mod ----
assert.deepEqual(modes.readModScripts(MOD['Data/XML/ModScripts/Numbers.xml'])[0].description, 'MODS/NUMBERS');
assert.equal(modes.readModScripts('<Mod_Scripts><Mod_Script Name="X"/></Mod_Scripts>')[0].description, '');
assert.equal(idle.describeType(destroyer, 1), null);
assert.deepEqual(idle.linesBelow(destroyer, 1), []);
assert.deepEqual(idle.describeUnits({}, {}, null), []);

// ---- with them ----
withMods = true;
const cards = await import('../public/js/game/descriptions.js');
assert.equal(cards.describeType(destroyer, 1), null, 'the usual text until the scripts are there');
await cards.loadDescriptions();
const { seedSim, simRandomState } = await import('../public/js/game/simrandom.js');
seedSim(7);
const before = JSON.stringify(simRandomState());
const health = destroyer.num('Tactical_Health') * db.constants.num('Object_Max_Health_Multiplier_Space', 1);
const lines = cards.describeType(destroyer, 3);
assert.equal(parseFloat(lines[0].slice(6)), health);
assert.deepEqual(lines.slice(1), [destroyer.tag + ' 3', 'nilnilnil'], 'reads types and nothing else');
assert.equal(JSON.stringify(simRandomState()), before, 'the random numbers of the battle are left alone');
assert(
  warnings.some(text => /Broken, On_Describe_Type/.test(text)),
  'a script error is told'
);
assert.equal(cards.describeType(db.type('Tartan_Patrol_Cruiser'), 1), null, 'other types keep their text');
assert.deepEqual(cards.linesBelow(destroyer, 2), ['Tech 2', 'Built']);
assert.deepEqual(cards.linesBelow(db.type('Tartan_Patrol_Cruiser'), 2), []);

const levels = [
    { name: 'Regular', experience: 0 },
    { name: 'Elite', experience: 100 }
  ],
  ship = (unitName, kept, type = destroyer) => ({ type, owner: 'EMPIRE', unitName, ...(kept ? { kept } : {}) }),
  hurt = ship('Avenger', { hull: 0.5, points: [1, 0, 0], experience: 120 }),
  fleet = [ship('Tyrant'), hurt, ship(undefined, null, db.type('Tartan_Patrol_Cruiser')), { ...ship('Gone'), dead: true }],
  galaxy = { fleets: [{ units: fleet }], planets: [] };
assert.deepEqual(cards.describeUnits(galaxy, hurt, levels), ['Avenger 0.5 2 Elite nil', 'Tyrant 1 0 Regular 100']);
assert.deepEqual(
  cards.describeUnits(galaxy, fleet[0], undefined).map(line => line.split(' ').slice(3).join(' ')),
  ['nil nil', 'nil nil'],
  'no ranks without the rule'
);

const [numbers] = (await modes.modScripts()).filter(mod => mod.name === 'Numbers');
modes.storeSetting(modes.settingsOf(numbers)[0], false);
assert.equal(cards.describeType(destroyer, 3), null, 'switched off in the Tweaks');
assert.deepEqual(cards.linesBelow(destroyer, 3), []);
console.log('descriptions ok');
process.exit(0);
