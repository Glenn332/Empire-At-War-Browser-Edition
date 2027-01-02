// The modder documentation (mod-docs.html) names every tag, callback, function, rule and screen element a mod can
// use, and none that does not exist. Its example code runs.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { battlefrontModes } from './battlefront-lua.mjs';
import * as docs from '../public/js/moddocsdata.js';
import { CHASE_VALUES } from '../public/js/game/chasevalues.js';
import { ControlRules, POINTS, RULES, SEATS } from '../public/js/game/controlrules.js';

const here = path => fileURLToPath(new URL(path, import.meta.url));
const source = file => readFileSync(here('../public/js/game/' + file), 'utf8');
const same = (documented, real, what) => assert.deepEqual([...new Set(documented)].sort(), [...new Set(real)].sort(), what);
const found = (text, pattern) => [...text.matchAll(pattern)].map(match => match[1]);
const nameOf = ([code]) => code.split('(')[0];
const quoted = text => found(text, /`([^`]+)`/g);

// ---- the Lua objects and the functions of players, units and the game ----
const players = [0, 1].map(id => ({ id, team: { id, players: [] }, factionName: 'SIDE' + id, faction: { name: 'SIDE' + id }, upgrades: new Set() }));
const world = { time: 0, players, units: [], controlRules: new ControlRules() };
const { host, modes } = await battlefrontModes({ director: { w: world, game: {}, started: new Map(), reserve: () => 9, grant() {}, flying: () => 1, fleetValue: () => 0 } });
const [inst] = modes.running;
const plainMode = { ...inst.mode, control: false, fronts: false, edits: false };
const objectsWith = tags => modes.values({ ...inst, mode: { ...plainMode, ...tags } });
const functionsOf = object => Object.keys(object).filter(name => !name.startsWith('__'));
const TAG_OF = { '': {}, Fronts: { fronts: true }, Direct_Control: { control: true }, Edits_Battle: { edits: true } };

const documented = new Map();
// the galaxy map has an object of its own in place of Battle
const galaxyObject = docs.OBJECTS.find(object => object.name === 'Galaxy');
const { GalaxyScripts } = await import('../public/js/game/galaxyscripts.js');
const { deploymentObject } = await import('../public/js/game/deployment.js');
const galaxy = new GalaxyScripts({ game: {}, absent: () => undefined });
same(galaxyObject.rows.map(nameOf), functionsOf(galaxy.galaxy(inst)), 'Galaxy');
const shownThere = Object.keys(galaxy.display.objects(inst));
same(shownThere, ['HUD', 'Screen'], 'the other objects of the galaxy map');
const typesObject = docs.OBJECTS.find(object => object.name === 'Types');
same(typesObject.rows.map(nameOf), functionsOf(galaxy.types), 'Types');
const deployment = docs.OBJECTS.find(object => object.name === 'Deployment');
same(deployment.rows.map(nameOf), functionsOf(deploymentObject(galaxy, inst)), 'Deployment');
const { Descriptions } = await import('../public/js/game/descriptionhost.js');
const { loadFengari } = await import('../public/js/lua.js');
const written = new Descriptions([], await loadFengari(), new Map()),
  descriptions = docs.OBJECTS.find(object => object.name === 'Descriptions');
same(descriptions.rows.map(nameOf), functionsOf(written.object(inst.mode)), 'Descriptions');
same(quoted(descriptions.intro).filter(name => name !== 'Types'), functionsOf(written.types), 'the Types of a description script');
const { flightObject } = await import('../public/js/game/cockpitscreens.js');
const { FlightHud, FLIGHT_PARTS } = await import('../public/js/game/flighthud.js');
const { CockpitPen } = await import('../public/js/game/cockpitpen.js');
const { DeployScreen } = await import('../public/js/game/deployscreen.js');
const { SetupScreen } = await import('../public/js/game/setupscreen.js');
const { ScoreScreen } = await import('../public/js/game/scorescreen.js');
const [flight, pen, view, deployScreen, scoreScreen] = ['Flight', 'Pen', 'View', 'Deploy_Screen', 'Score_Screen'].map(name => docs.OBJECTS.find(object => object.name === name));
same(flight.rows.map(nameOf), functionsOf(flightObject({})), 'Flight');
same(pen.rows.map(nameOf), ['Get_Cockpit', 'Get_Mesh', 'Mark_Area', ...functionsOf(ScoreScreen.prototype.extraPen.call({})), ...functionsOf(new CockpitPen({}, 1, 1).functions())], 'Pen');
const { CockpitLight } = await import('../public/js/game/cockpitlight.js');
const light = docs.OBJECTS.find(object => object.name === 'Light');
same(light.rows.map(nameOf), ['Get_Cockpit', ...functionsOf(new CockpitLight().functions())], 'Light');
same(view.rows.map(nameOf), functionsOf(new FlightHud({}, 'NONE', await loadFengari(), new Map()).view), 'View');
same(deployScreen.rows.map(nameOf), functionsOf(DeployScreen.prototype.object.call({ shooter: {} })), 'Deploy_Screen');
same(scoreScreen.rows.map(nameOf), functionsOf(ScoreScreen.prototype.object.call({ shooter: {} })), 'Score_Screen');
const setupScreen = docs.OBJECTS.find(object => object.name === 'Setup_Screen');
same(setupScreen.rows.map(nameOf), functionsOf(SetupScreen.prototype.object.call({ room: {} })), 'Setup_Screen');
same(view.fields.rows.flatMap(([names]) => names.split(', ')), FLIGHT_PARTS, 'the parts of the HUD');
const { GroundHud, GROUND_PARTS } = await import('../public/js/game/groundhud.js');
const { soldierObject } = await import('../public/js/game/groundsight.js');
const [soldier, landView] = ['Soldier', 'View-on-land'].map(id => docs.OBJECTS.find(object => (object.id || object.name) === id));
same(soldier.rows.map(nameOf), functionsOf(soldierObject({})), 'Soldier');
same(landView.rows.map(nameOf), functionsOf(new GroundHud({}, 'NONE', await loadFengari(), new Map()).view), 'View on land');
same(landView.fields.rows.flatMap(([names]) => names.split(', ')), GROUND_PARTS, 'the parts of the HUD on land');
const { BattleMusic } = await import('../public/js/game/battlemusic.js');
const music = docs.OBJECTS.find(object => object.name === 'Music');
same(music.rows.map(nameOf), functionsOf(BattleMusic.prototype.object.call({})), 'Music');
for (const object of docs.OBJECTS.filter(
  object =>
    ![
      music,
      galaxyObject,
      typesObject,
      deployment,
      descriptions,
      flight,
      pen,
      light,
      view,
      soldier,
      landView,
      deployScreen,
      setupScreen,
      scoreScreen
    ].includes(object)
)) {
  const real = objectsWith(TAG_OF[object.needs])[object.name];
  assert(real, `${object.name} is there with ${object.needs || 'every mode'}`);
  assert(!object.needs || object.id || !objectsWith({})[object.name], `${object.name} needs ${object.needs}`);
  for (const row of object.rows) assert.equal(typeof real[nameOf(row)], 'function', `${object.name}.${nameOf(row)} exists`);
  documented.set(object.name, [...(documented.get(object.name) || []), ...object.rows.map(nameOf)]);
}
const everywhere = [...documented, ['Galaxy', galaxyObject.rows.map(nameOf)], ['Types', typesObject.rows.map(nameOf)], ['Deployment', deployment.rows.map(nameOf)], ['Descriptions', descriptions.rows.map(nameOf)]];
const everything = objectsWith({ control: true, fronts: true, edits: true });
same(documented.keys(), Object.keys(everything), 'the Lua objects');
for (const [name, functions] of documented) {
  assert.equal(new Set(functions).size, functions.length, `${name} has every function once`);
  same(functions, functionsOf(everything[name]), name);
}
const player = host.player(players[0]),
  unit = host.wrap({ id: 1, type: { name: 'T' }, player: players[0], hardpoints: [] });
for (const row of docs.PLAYER_FUNCTIONS) assert(nameOf(row) in player, 'player.' + nameOf(row));
for (const row of docs.UNIT_FUNCTIONS) assert(nameOf(row) in unit, 'unit.' + nameOf(row));
const scripts = source('scripts.js');
for (const row of docs.GAME_FUNCTIONS) assert(new RegExp(`vm\\.global\\(\\s*'${nameOf(row)}'`).test(scripts), nameOf(row));

const story = source('galacticstory.js');
for (const row of docs.GALAXY_FUNCTIONS) assert(new RegExp(`vm\\.global\\(\\s*'${nameOf(row).split('.')[0]}'`).test(story), nameOf(row));
const planetPart = story.slice(story.indexOf('  planet(p) {'), story.indexOf('  firstStoryObject('));
for (const row of docs.PLANET_FUNCTIONS) assert(planetPart.includes(`${nameOf(row)}: `), 'planet.' + nameOf(row));

// ---- what the game calls ----
const callers = [
  'modehost.js',
  'watercontact.js',
  'battleeditor.js',
  'groundcommand.js',
  'spacefleet.js',
  'galaxyscripts.js',
  'galacticstory.js',
  'galactic.js',
  'deployment.js',
  'descriptionhost.js',
  'menus.js'
]
  .map(source)
  .join('\n');
same(
  docs.CALLBACKS.flatMap(group => group.rows.map(nameOf)),
  [
    'Definitions',
    'Draw_Screen',
    ...found(source('battlemusic.js'), /call\('(\w+)'/g),
    ...found(
      source('scripthud.js') + source('flighthud.js') + source('deployscreen.js') + source('setupscreen.js') + source('scorescreen.js'),
      /'(Draw_\w+)'/g
    ),
    ...found(source('cockpitscreens.js'), /'(Set_\w+)'/g),
    ...found(source('deployscreen.js') + source('pagecanvas.js') + source('scorescreen.js'), /'(On_[A-Z]\w+)'/g),
    ...found(callers, /'(On_[A-Z]\w+)'/g)
  ],
  'the callbacks'
);

// ---- the XML ----
const parser = source('gamemodes.js');
for (const tag of docs.TAGS) assert(tag.intro, `${tag.name} has an introduction`);
const words = docs.TAGS.flatMap(tag => [tag.name, ...tag.rows.flatMap(([code]) => found(code.replace(/"[^"]*"/g, ''), /([A-Z][A-Za-z_]+)/g))]);
const cockpits = source('cockpitfiles.js');
const flightKeys = source('flightkeys.js');
const effects = ['battleeffects.js', 'shotreader.js'].map(source).join('\n');
const trueSizes = source('truesizes.js');
const pilotLevels = source('pilotlevels.js');
const mapObjects = source('mapobjects.js');
const spaceFields = source('spacefields.js');
const typeCopies = source('typecopies.js');
const pilotAbilities = source('abilityfile.js');
const madeSounds = source('madesounds.js');
const cluster = source('missilecluster.js');
const [groundLook] = (
  source('grounddepths.js') +
  source('grounddetail.js') +
  source('groundcliffs.js') +
  source('groundfoot.js') +
  source('groundleaves.js') +
  source('groundpictures.js') +
  source('groundshore.js') +
  source('waterweather.js') +
  source('landsky.js') +
  source('hazelayers.js') +
  source('hollowmist.js') +
  source('groundlamps.js') +
  source('groundlook.js')
).split('// The look in a file');
const groundFiles =
  source('groundfiles.js') +
  source('battleweather.js') +
  source('battletimes.js') +
  source('groundcountry.js') +
  source('groundtraffic.js') +
  source('groundline.js') +
  source('groundposes.js') +
  source('groundfar.js') +
  source('waves.js') +
  source('watercontact.js');
const clouds = source('battleclouds.js');
const groundWays = source('groundways.js');
const ruleReaders = ['battlerules.js', 'shieldsides.js'].map(source).join('\n');
const read = [
  ...[...ruleReaders.matchAll(/const (?:MAP_)?READERS = \{([^}]*)\}/g)].flatMap(([, readers]) => found(readers, /([A-Z]\w+):/g)),
  ...found(ruleReaders.match(/const SIDES = \[([^\]]*)\]/)[1], /'(\w+)'/g),
  ...found(ruleReaders, /attrs\.([A-Z]\w+)/g),
  ...found(ruleReaders, /numberOf\(\w+, '([A-Z]\w+)'/g),
  ...found(ruleReaders, /(?:list|child|all)\('([A-Z]\w+)'/g),
  ...found(parser, /attrs\.([A-Z]\w+)/g),
  ...found(parser, /(?:val|child|all)\('([A-Z]\w+)'/g),
  ...found(parser, /(?:numberOf|amount)\(\w+, '([A-Z]\w+)'/g),
  ...found(flightKeys, /attrs\.([A-Z]\w+)/g),
  ...found(flightKeys, /all\('([A-Z]\w+)'/g),
  ...found(source('headsetoptions.js'), /(?:attrs\.|within\(node, ')([A-Z]\w+)/g),
  ...found(effects, /^  ([A-Z]\w+): (?:node|\(\)) =>/gm),
  ...found(effects, /attrs\.([A-Z]\w+)/g),
  ...found(effects, /(?:child|all)\('([A-Z]\w+)'/g),
  ...found(effects, /(?:number|file|color|tint|range|isYes|scopeOf)\(\w+, '([A-Z]\w+)'/g),
  ...found(cockpits, /attrs\.([A-Z]\w+)/g),
  ...found(cockpits, /(?:val|child|all)\('([A-Z]\w+)'/g),
  ...found(cockpits, /number\(\w+, '([A-Z]\w+)'/g),
  ...found(pilotLevels, /^  ([A-Z]\w+): \[/gm),
  ...found(pilotLevels, /attrs\.([A-Z]\w+)/g),
  ...found(pilotLevels, /(?:child|all)\('([A-Z]\w+)'/g),
  ...found(pilotAbilities, /^  ([A-Z]\w+): \[/gm),
  ...[...pilotAbilities.matchAll(/const (?:USE_)?FLAGS = \[([^\]]*)\]/g)].flatMap(([, flags]) => found(flags, /'(\w+)'/g)),
  ...found(pilotAbilities, /attrs\.([A-Z]\w+)/g),
  ...found(pilotAbilities.match(/const \{([^}]*)\} = node\.attrs/)[1], /([A-Z]\w+):/g),
  ...found(pilotAbilities, /color\(node, '(\w+)'/g),
  ...found(pilotAbilities, /(?:child|all)\('([A-Z]\w+)'/g),
  ...found(pilotAbilities, /rowsOf\(node, '([A-Z]\w+)'/g),
  ...found(madeSounds.match(/TONE_VALUES = \{([^}]*)\}/)[1], /^  ([A-Z]\w+): /gm),
  ...found(madeSounds, /attrs\.([A-Z]\w+)/g),
  ...found(madeSounds.match(/const \{([^}]*)\} = node\.attrs/)[1], /([A-Z]\w+):/g),
  ...found(madeSounds, /(?:child|all)\('([A-Z]\w+)'/g),
  ...found(source('pilotviewrows.js'), /(?:attrs\.|all\(')([A-Z]\w+)/g),
  ...found(mapObjects, /attrs\.([A-Z]\w+)/g),
  ...found(source('mapskies.js'), /(?:attrs\.|all\(')([A-Z]\w+)/g),
  ...found(spaceFields, /attrs\.([A-Z]\w+)/g),
  ...found(spaceFields, /(?:child|all)\('([A-Z]\w+)'/g),
  ...found(spaceFields, /color\(node, '(\w+)'/g),
  ...found(spaceFields.match(/const NUMBERS = \{([^}]*)\}/)[1], /([A-Z]\w+):/g),
  ...found(mapObjects.match(/const KINDS = \[([^\]]*)\]/)[1], /'(\w+)'/g),
  ...found(typeCopies, /(?:child|all)\('([A-Z]\w+)'/g),
  ...found(typeCopies.match(/const \{([^}]*)\} = node\.attrs/)[1], /([A-Z]\w+):/g),
  ...found(source('abilitytext.js'), /attrs\?\.(Own_\w+)/g),
  ...found(source('abilities.js'), /'(Unit_Ability|Shield_\w*ill\w*)'/g),
  ...found(cluster, /(?:num|val)\('([A-Z]\w+)'/g),
  ...found(groundLook, /attrs\.([A-Z]\w+)/g),
  ...found(groundLook, /(?:child|all)\('([A-Z]\w+)'/g),
  ...found(groundLook, /(?:number|file)\(\w+, '([A-Z]\w+)'/g),
  'Ground_Look',
  ...found(groundFiles, /^  ([A-Z]\w+): \[/gm),
  ...found(groundFiles, /attrs\.([A-Z]\w+)/g),
  ...found(groundFiles, /(?:child|all)\('([A-Z]\w+)'/g),
  ...found(groundFiles, /^  \['([A-Z]\w+)', '/gm),
  ...found(groundFiles.match(/const \{([^}]*)\} = node\?\.attrs/)[1], /([A-Z]\w+):/g),
  'Clouds',
  ...found(clouds, /(?:attrs\.|number\(')([A-Z]\w+)/g),
  ...found(groundWays, /attrs\.([A-Z]\w+)/g),
  ...found(groundWays, /(?:child|all)\('([A-Z]\w+)'/g),
  ...found(groundWays, /numberOf\(\w+, '([A-Z]\w+)'/g),
  ...found(trueSizes, /attrs\.([A-Z]\w+)/g),
  ...found(trueSizes, /(?:child|all)\('([A-Z]\w+)'/g),
  ...found(trueSizes, /number\(\w+, '([A-Z]\w+)'/g),
  ...found(trueSizes.match(/const REACHES = \{([^}]*)\}/)[1], /([A-Z]\w+):/g)
].filter(name => !['Game_Modes', 'Mod_Scripts'].includes(name));
same(words, read, 'the XML tags and attributes');
const abilityRow = start => quoted(docs.TAGS.find(tag => tag.name === 'Pilot_Abilities').rows.find(([code]) => code.startsWith(start))[1]);
same(abilityRow('Act='), found(pilotAbilities.match(/const ACTS = \[([^\]]*)\]/)[1], /'(\w+)'/g), 'what abilities do');
same(abilityRow('<Look').filter(word => word !== 'Size' && word !== 'Blast').map(word => word.toUpperCase()), found(source('abilitylooks.js').split('const LOOKS = {')[1], /^  ([A-Z]+)\(/gm), 'their looks');
const settings = docs.TAGS.find(tag => tag.name === 'Setting').rows;
const formats = quoted(settings.find(([code]) => code.startsWith('Format'))[1]).map(name => name.toLowerCase());
same(formats, found(parser, /case '(\w+)':/g), 'the formats');
const { ForceRules } = await import('../public/js/game/forcerules.js');
for (const kind of quoted(docs.TAGS.find(tag => tag.name === 'Force_Limits').rows[0][1])) new ForceRules().setLimit(kind, 1);

// ---- rules, points and seats ----
same(docs.RULE_GROUPS.flatMap(group => Object.keys(group.rules)), Object.keys(RULES), 'the rules');
same(Object.keys(docs.SEAT_WORDS), SEATS, 'the seats');
assert(Object.keys(POINTS).length > 0);

// ---- screens ----
const reader = source('modescreendata.js'),
  drawer = source('modescreens.js');
const lower = list => list.map(name => name.toLowerCase());
const listIn = (text, name) => found(text.match(new RegExp(`const ${name} = \\[([^\\]]*)\\]`))[1], /'(\w+)'/g);
const kindsIn = found(reader.match(/const KINDS = new Set\(\[([^\]]*)\]/)[1], /'(\w+)'/g);
same(lower(Object.keys(docs.FRAME_WORDS)), listIn(reader, 'FRAMES'), 'the frames');
same(lower(Object.keys(docs.HOLDER_WORDS)), listIn(reader, 'HOLDERS'), 'the holders');
same(lower(docs.ELEMENTS.map(([type]) => type)), kindsIn, 'the elements');
same(docs.LOOK_FIELDS.map(([name]) => name), [...listIn(reader, 'LOOK_COLORS'), ...found(reader, /\bwanted\.([A-Z]\w+)/g)], 'the look of a screen');
same(docs.SCREEN_FIELDS.map(([name]) => name), found(reader + source('scriptdisplay.js'), /\btable\.([A-Z]\w+)/g), 'the fields of a screen');
same(
  [...docs.SHARED_FIELDS.map(([name]) => name), ...docs.ELEMENTS.flatMap(([, fields]) => fields.split(', ').filter(Boolean))],
  found(reader, /\bentry\.([A-Z]\w*)/g),
  'the fields of the elements'
);
const stylesOf = type => lower(quoted(docs.ELEMENTS.find(([name]) => name === type)[2])).filter(style => /^\w+$/.test(style));
const keysOf = name => found(drawer.match(new RegExp(`const ${name} = \\{([^}]*)\\}`))[1], /(\w+):/g);
same(stylesOf('Text'), [...keysOf('textClass'), 'plain', 'bold'], 'the styles of a text');
same(stylesOf('Button'), keysOf('buttonClass'), 'the styles of a button');
const hud = docs.OBJECTS.find(object => object.name === 'HUD').fields.rows.map(([code]) => code.split(' ')[0]);
same(hud, found(source('scriptdisplay.js'), /\boptions\.([A-Z]\w+)/g), 'the options of the HUD');

// ---- label files ----
const { ownLine, readLabelFile, useOwnLabels } = await import('../public/js/ownlabels.js');
useOwnLabels({ own: [], ofMods: readLabelFile(docs.SNIPPETS['label-file'].code) });
assert.equal(ownLine('Hold the Centre'), 'Haltet die Mitte');
assert.equal(ownLine('Wave 3 arrives in 20 s'), 'In 20 s kommt Welle 3');
useOwnLabels({ own: [], ofMods: [] });

// ---- fonts and the command bars of factions ----
const page = file => readFileSync(here('../public/js/' + file), 'utf8');
const readers = ['componenttext.js', 'dialogs.js', 'victorynotice.js', 'creditsroll.js', 'retreat.js', 'tacticalmovies.js'].map(source).join('\n');
for (const [, text] of docs.FONT_TAGS) for (const tag of quoted(text)) if (/_/.test(tag)) assert(readers.includes(`'${tag.slice(1, -1)}'`), tag);
assert(readers.includes("'Fonts'"));
assert(page('fonts.js').includes('includes_credit_symbol') && docs.SNIPPETS['font-credit'].code.includes('"includes_credit_symbol": true'));
const { parseCommandBars, componentTextures } = await import('../public/js/game/barskins.js');
const tagOf = ([code]) => code.match(/^<(\w+)/)[1];
const barTags = [...docs.BAR_TAGS.map(tagOf).filter(tag => tag !== 'Texture_'), ...docs.BAR_TEXTURES.map(([tag]) => tag)];
const entryTags = found(source('factionentries.js'), /\bnode\s*\.all\('(\w+)'\)/g);
const readTags = file => found(source(file), /\bnode\s*\.(?:all|val)\('(\w+)'\)/g);
same(barTags, [...found(source('barskins.js'), /\{ control: '\w+', tag: '(\w+)'/g), ...entryTags, ...readTags('barskins.js')], 'the tags of a command bar');
const [criminals] = parseCommandBars(docs.SNIPPETS['bar-xml'].code, 'the example');
assert.deepEqual(criminals.factions, ['HUTTS', 'BLACK_SUN', 'PYKES']);
assert.equal(criminals.faceplateFaction, 'UNDERWORLD');
assert.deepEqual(criminals.components.map(component => component.attrs.Name), ['b_option_t', 'b_option_g']);
const [chiss] = parseCommandBars(docs.SNIPPETS['bar-models'].code, 'the example');
// every file the two examples name is in the mod, and every file of the mod is used
const barFolder = docs.SNIPPETS['bar-files'].code;
const modFiles = found(barFolder, /([\w.]+\.\w+)$/gm);
const listedFiles = found(docs.SNIPPETS['bar-list'].code, /<File>([^<]+)</g);
same(listedFiles, ['bar-xml', 'bar-models'].map(name => docs.SNIPPETS[name].file), 'the listed files');
same(
  modFiles,
  ['CommandBarFiles.xml', ...listedFiles, ...new Set(componentTextures(criminals.components)), ...[criminals, chiss].flatMap(bar => [...bar.models.values(), ...bar.faceplates.values(), bar.radarScan, bar.reinforcements].filter(Boolean))],
  'the files of the example'
);

// ---- the pilots of factions in Battlefront ----
const { parseBattlefrontPilots } = await import('../public/js/game/battlefrontpilots.js');
same(docs.PILOT_TAGS.map(tagOf), [...entryTags, ...readTags('battlefrontpilots.js')], 'the tags of a pilot');
const examplePilots = parseBattlefrontPilots(docs.SNIPPETS['pilot-xml'].code, 'the example');
assert.deepEqual(examplePilots.map(pilot => pilot.factions), [['REPUBLIC'], ['REBEL', 'HUTTS']]);
assert(examplePilots.every(pilot => pilot.unit || pilot.model));
same(found(docs.SNIPPETS['pilot-list'].code, /<File>([^<]+)</g), [docs.SNIPPETS['pilot-xml'].file], 'the listed pilots');

// ---- the examples ----
const example = file => here('../public/example-mods/' + file);
const exampleFiles = docs.EXAMPLES.flatMap(({ folder, files }) => files.map(file => folder + '/' + file));
same(
  exampleFiles,
  readdirSync(example(''), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => (entry.parentPath + '/' + entry.name).replace(/[\\/]+/g, '/').split('/example-mods/')[1]),
  'the files of the examples'
);
const html = readFileSync(here('../public/mod-docs.html'), 'utf8');
const { FLIGHT_ACTIONS } = await import('../public/js/game/flightkeys.js');
same(found(html.match(/<p data-actions>(.*?)<\/p>/s)[1], /<code>(\w+)</g), Object.keys(FLIGHT_ACTIONS), 'the actions of a craft');
const shownFiles = found(html, /data-example="([^"]+)"/g);
for (const file of exampleFiles) assert(shownFiles.includes(file) || (file.endsWith('/modinfo.json') && file !== 'kill_counter/modinfo.json'), 'the guide shows ' + file);
for (const file of shownFiles) assert(exampleFiles.includes(file), file);
for (const name of found(html, /data-snippet="([^"]+)"/g)) assert(docs.SNIPPETS[name], name);
const ids = new Set([...found(html, /\bid="([^"]+)"/g)]);
for (const target of found(html, /href="#([^"]+)"/g)) assert(ids.has(target), '#' + target);
assert(readFileSync(here('../public/index.html'), 'utf8').includes('href="mod-docs.html"'));
// every function the page names in its running text and its code is documented
const known = new Set(everywhere.flatMap(([name, functions]) => functions.map(each => `${name}.${each}`)));
const texts = html + JSON.stringify(docs) + exampleFiles.map(file => readFileSync(example(file), 'utf8')).join('\n');
for (const call of found(texts, new RegExp(`\\b((?:${everywhere.map(([name]) => name).join('|')})\\.[A-Z][A-Za-z_]+)\\b`, 'g'))) assert(known.has(call), call);

// the pieces of code run: a script of each in the place of the mode's own
const shown = new Map();
host.game.modeScreen = (id, name, data) => (data ? shown.set(name, data) : shown.delete(name));
function run(name, code) {
  const mode = { ...inst.mode, id: name.toUpperCase(), script: 'MODES/' + name.toUpperCase() };
  host.sources.set(mode.script, code);
  const started = modes.add(mode, {});
  modes.launch(started);
  return started;
}
run('change-control', docs.SNIPPETS['change-control'].code);
run('screen', docs.SNIPPETS.screen.code);
modes.flush();
const next = shown.get('Waves').children[1].children[0];
assert.equal(next.text, 'Next wave');
modes.input('SCREEN', next.click, []);
assert.equal(shown.get('Waves').children[0].text, 'Wave 2');
modes.input('SCREEN', shown.get('Waves').close, []);
assert.equal(shown.size, 0);
const control = run('control', docs.SNIPPETS.control.code);
modes.call(control, 'On_Casualty', player, 'Soldier');
modes.call(control, 'On_Update', 1);
assert.equal(world.controlRules.get('Respawn_Delay'), 10);
assert.equal(world.controlRules.allows('Vehicle'), false);
const { db } = await import('../public/js/gamedata.js');
db.type = name => ({ name });
run('cruising', docs.SNIPPETS.cruising.code);
run('chase-camera', docs.SNIPPETS['chase-camera'].code);
assert.deepEqual(world.controlRules.chase.of({ type: { name: 'Y-Wing_Squadron' } }), {
  ...world.controlRules.chase.all,
  Lean: 3,
  Bank: 0.3
});
same(
  docs.OBJECTS.find(object => object.name === 'Control').fields[1].rows.flatMap(([names]) => names.split(', ')),
  Object.keys(CHASE_VALUES),
  'the values of the camera'
);
delete db.type;
assert.deepEqual(
  [world.controlRules.get('Cruise_Speed'), world.controlRules.craft.ofType({ name: 'TIE_Bomber_Squadron' })],
  [2, { Cruise: 1 }]
);
// the part of the file shown is a part of the real one
const real = readFileSync(here('../public/mods/battlefront/Data/Scripts/Modes/Battlefront_Control.lua'), 'utf8');
for (const [, name, was] of docs.SNIPPETS['change-control'].code.matchAll(/(\w+) = [\d.]+,?\s+-- was ([\d.]+)/g)) assert(new RegExp(`${name} = ${was}\\b`).test(real), name);
// what the files of the examples say is what the game reads
const { parseXML } = await import('../public/js/xml.js');
const { readGroundFile } = await import('../public/js/game/groundfiles.js');
const { readGroundLook } = await import('../public/js/game/groundlook.js');
const { readFlightKeys } = await import('../public/js/game/flightkeys.js');
const { readGameModes } = await import('../public/js/game/gamemodes.js');
const { code: weatherFile } = docs.SNIPPETS['battle-ground-weather'],
  [firstGround] = readGroundFile(weatherFile).grounds;
assert.deepEqual([firstGround.weathers.rows.length, firstGround.numbers.craftFall], [3, true]);
const [{ numbers: coast }] = readGroundFile(docs.SNIPPETS['ground-water'].code).grounds;
assert.deepEqual([coast.waves.waves.length, coast.waterContacts.map(row => row.contact.does).join()], [2, 'Float,Bounce']);
const patrol = run('kept-runs', docs.SNIPPETS['kept-runs'].code);
assert(host.vm.read(patrol.env, 'On_Gate_Passed'));
const rescue = run('ground-water-script', docs.SNIPPETS['ground-water-script'].code);
for (const name of ['On_Battle_Start', 'On_Water_Touched', 'On_Water_Left', 'On_Update']) assert(host.vm.read(rescue.env, name), name);
assert.deepEqual(readGroundLook(parseXML(weatherFile).child('Grounds').child('Ground_Look')).air, { haze: 1, streaks: 1 });
const modeOf = part =>
  readGameModes(`<Game_Modes><Game_Mode Name="My_Mode"><Direct_Control>Yes</Direct_Control>${part}</Game_Mode></Game_Modes>`)[0];
const landMode = modeOf(docs.SNIPPETS['battle-ground-mode'].code),
  asked = landMode.pages[0].groups[0].settings;
const [madeGround] = readGroundFile(docs.SNIPPETS['made-ground'].code).grounds;
assert(madeGround.numbers.isMade);
const [countryGround] = readGroundFile(docs.SNIPPETS['battle-ground-country'].code).grounds;
assert.equal(countryGround.numbers.hasCountry, true);
assert.equal(countryGround.numbers.country.mountains, false);
assert.deepEqual(
  countryGround.numbers.country.regions.map(({ land, share, trees, clearings }) => [land, share, trees, clearings]),
  [
    ['wood', 3, 1, 0],
    ['ridge', 1, null, null]
  ]
);
assert.deepEqual(
  madeGround.lights.map(({ time, lamps, depths, hazeLayers }) => [time, lamps, !!depths, hazeLayers?.length]),
  [
    ['Day', [0, 0.5], false, undefined],
    ['Night', [1, 1], true, 2]
  ]
);
assert.deepEqual(
  madeGround.numbers.lanes.map(({ models, points }) => [models.length, points.length]),
  [[2, 3]]
);
const { grounds: cloudyGrounds } = readGroundFile(docs.SNIPPETS['battle-clouds'].code);
assert.deepEqual(
  cloudyGrounds.map(ground => ground.clouds.cover),
  [0.15, null],
  'the map with clouds of its own, and the one without'
);
assert.equal(cloudyGrounds[0].weathers.rows[1].clouds.kind, 'Ceiling');
assert.deepEqual([landMode.ground.setting, landMode.ground.value, asked[0].choices[landMode.ground.value - 1]], ['Place', 2, 'Land']);
assert.deepEqual(
  asked[1].choices,
  firstGround.weathers.rows.map(({ name }) => name),
  'the weather has the names of the setting'
);
assert.deepEqual(modeOf(docs.SNIPPETS['space-fields'].code).spaceFields, { height: true, clouds: null, rocks: null });
assert.deepEqual(Object.keys(modeOf(docs.SNIPPETS['space-fields-clouds'].code).spaceFields.clouds), ['Nebula', 'Ion_Storm']);
for (const name of ['flight-keys', 'pilot-views', 'headset']) assert(modeOf(docs.SNIPPETS[name].code).flightKeys, name);
assert.equal(modeOf(docs.SNIPPETS['pilot-views'].code).pilotViews.length, 5);
const menuModes = readGameModes(docs.SNIPPETS['main-menu'].code);
assert.deepEqual(
  menuModes.map(({ mainMenu, menuLabel, startsAtOnce }) => [mainMenu, menuLabel, startsAtOnce]),
  [
    ['My Mod', 'Battle', false],
    ['My Mod', 'Training', true]
  ]
);
run('own-key', `Pilot = { Recall = function(person) Control.Set_Rule("Respawn_Delay", person) end }\n${docs.SNIPPETS['own-key'].code}`);
modes.flightKey(players[0], 'Own_1', 7);
assert.equal(world.controlRules.get('Respawn_Delay'), 7, 'the key of the example calls the pilot back');
assert.deepEqual([...host.errors], []);
console.log('modder documentation ok');
