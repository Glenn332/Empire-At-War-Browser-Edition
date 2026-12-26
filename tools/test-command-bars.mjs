// Command bars of factions (barskins.js): CommandBarFiles.xml lists files with <CommandBar> entries that name their
// factions, later ones win, a mistake in one leaves the others alone, and a faction without a bar there keeps the one
// from its CommandBar folders.
import assert from 'node:assert/strict';

const files = new Map();
const keyOf = path => path.replaceAll('/', '\\').toUpperCase();
const put = (path, content) => files.set(keyOf('Data/' + path), typeof content === 'string' ? new TextEncoder().encode(content).buffer : content);

function picture(width, height) {
  const bytes = new Uint8Array(18 + width * height * 4).fill(255);
  bytes.fill(0, 0, 18);
  bytes[2] = 2;
  new DataView(bytes.buffer).setUint16(12, width, true);
  new DataView(bytes.buffer).setUint16(14, height, true);
  bytes[16] = 32;
  bytes[17] = 0x28;
  return bytes.buffer;
}
function atlasEntries(entries) {
  const bytes = new Uint8Array(4 + entries.length * 81),
    view = new DataView(bytes.buffer);
  view.setUint32(0, entries.length, true);
  entries.forEach(([name, ...rect], i) => {
    bytes.set(new TextEncoder().encode(name), 4 + i * 81);
    rect.forEach((value, k) => view.setUint32(4 + i * 81 + 64 + k * 4, value, true));
  });
  return bytes.buffer;
}

globalThis.SWR_OVERLAY = {
  names: [],
  whole: true,
  read: async key => files.get(key) ?? null,
  find: async pattern => [...files.keys()].filter(key => new RegExp(pattern, 'i').test(key))
};
const { loadBarSkins, prepareBar, faceplateMeshes, faceplateTexture } = await import('../public/js/game/barskins.js');
const { loadIcons } = await import('../public/js/icons.js');
globalThis.ImageData = class {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
};
globalThis.document = {
  createElement: () => ({
    getContext: () => ({ putImageData() {}, drawImage() {} }),
    toDataURL() {
      return `picture ${this.width}x${this.height}`;
    }
  })
};

const warnings = [];
console.warn = (...message) => warnings.push(message.join(' '));
const warned = pattern => assert(warnings.some(warning => pattern.test(warning)), `${pattern} in ${warnings.join('\n')}`);
async function load() {
  warnings.length = 0;
  return loadBarSkins();
}

// ---- no list of bars ----
assert.equal((await load()).size, 0);
assert.deepEqual(warnings, []);

// ---- one bar for a list of factions, and one for a single faction ----
put('Art/Textures/MT_CommandBar.mtd', atlasEntries([['I_IN_ATLAS.TGA', 0, 0, 4, 4]]));
put('Art/Textures/MT_CommandBar.tga', picture(8, 4));
put('Art/Textures/hutt_options.tga', picture(6, 5));
put('Art/Textures/hutt_plate.tga', picture(16, 8));
put(
  'XML/CommandBarFiles.xml',
  '<CommandBar_Files><File>CommandBars\\Criminals.xml</File><File>Gone.xml</File><File>Broken.xml</File><File>Chiss.xml</File></CommandBar_Files>'
);
put(
  'XML/CommandBars/Criminals.xml',
  `<CommandBars>
    <CommandBar Name="Hutt_Command_Bar">
      <Faction> Hutts, black_sun
        Pykes </Faction>
      <Tactical_Model_Name>Hutt_Bar.alo</Tactical_Model_Name>
      <Texture_Skirmish> hutt_plate.tga </Texture_Skirmish>
      <Texture_Galactic>not_there.tga</Texture_Galactic>
      <Faceplate_Faction>Underworld</Faceplate_Faction>
      <Texture_Radar_Scan>no_lines.tga</Texture_Radar_Scan>
      <Texture_Reinforcements>hutt_plate.tga</Texture_Reinforcements>
      <CommandBarComponent Name="b_option_t">
        <Icon_Texture_Name>hutt_options.tga</Icon_Texture_Name>
        <Mouse_Over_Texture_Name>i_in_atlas.tga</Mouse_Over_Texture_Name>
      </CommandBarComponent>
      <CommandBarComponent Name="i_main_commandbar"><Model_Name>Hutt_Galaxy.alo</Model_Name></CommandBarComponent>
    </CommandBar>
  </CommandBars>`
);
put('XML/Broken.xml', 'this is < not a command bar');
put('XML/Chiss.xml', '<CommandBars><CommandBar Name="Chiss_Command_Bar"><Faction>Chiss</Faction></CommandBar></CommandBars>');
let bars = await load();
assert.deepEqual([...bars.keys()].sort(), ['BLACK_SUN', 'CHISS', 'HUTTS', 'PYKES']);
const hutts = bars.get('HUTTS');
assert.equal(hutts, bars.get('BLACK_SUN'), 'factions of one bar share it');
assert.deepEqual([...hutts.models], [['I_TACTICAL_CONTROLS', 'Hutt_Bar.alo'], ['I_GALACTIC_CONTROLS', 'Hutt_Galaxy.alo']]);
assert.deepEqual(hutts.components.map(component => component.attrs.Name), ['b_option_t', 'i_main_commandbar']);
warned(/Gone\.xml.*not found/);
warned(/Broken\.xml has no <CommandBar>/);
assert.equal(warnings.length, 2);

// ---- its pictures ----
await loadIcons();
await prepareBar(hutts, hutts.components);
assert.equal(hutts.icons.get('HUTT_OPTIONS'), 'picture 6x5', 'a loose texture of a component');
assert.deepEqual(hutts.rects.get('HUTT_OPTIONS'), { x: 0, y: 0, w: 6, h: 5 });
assert(!hutts.icons.has('I_IN_ATLAS'), 'the command bar texture has it already');
assert.deepEqual([...hutts.faceplates], [['I_TACTICAL_CONTROLS', 'hutt_plate.tga']], 'a missing faceplate leaves that of the model');
assert.equal(hutts.radarScan, '', 'and so does a missing radar');
assert.equal(hutts.reinforcements, 'hutt_plate.tga');
warned(/Hutt_Command_Bar.*not_there\.tga/);
warned(/Hutt_Command_Bar.*no_lines\.tga/);

// ---- the shape of the faceplate, and the texture its own takes the place of ----
const mesh = (name, texture, width) => [name, { texture, rect: { w: width, h: 10 } }];
const controls = [
  mesh('EMPIRE_FACEPLATE_ALT0', 'empire.dds', 100),
  mesh('REBEL_FACEPLATE_ALT1', 'rebel.dds', 100),
  mesh('DROID_REBEL_ALT1', 'droid.dds', 5),
  mesh('UNDERWORLD_FACEPLATE_ALT2', 'under.dds', 100),
  mesh('EXTENSION', 'extension.dds', 200)
];
const shapeOf = (bar, faction, meshes = controls) => faceplateMeshes(bar, faction, meshes).map(([name]) => name);
assert.deepEqual(shapeOf(null, 'Hutts'), ['EMPIRE_FACEPLATE_ALT0', 'EXTENSION'], 'a new faction has the first shape');
assert.deepEqual(shapeOf(null, 'Rebel'), ['REBEL_FACEPLATE_ALT1', 'DROID_REBEL_ALT1', 'EXTENSION']);
assert.deepEqual(shapeOf(hutts, 'Rebel'), ['UNDERWORLD_FACEPLATE_ALT2', 'EXTENSION'], 'the bar says which');
assert.deepEqual(shapeOf({ ...hutts, faceplateFaction: 'NOBODY' }, 'Rebel'), shapeOf(null, 'Rebel'), 'a shape the model does not have');
assert.deepEqual(shapeOf({ ...hutts, faceplateFaction: '', files: new Map([['REBEL', 'own.dds']]) }, 'Hutts'), shapeOf(null, 'Rebel'), 'a folder picks it by the texture');
assert.equal(faceplateTexture(faceplateMeshes(null, 'Rebel', controls)), 'REBEL', 'not the droid or the extension');
const plain = [mesh('LAMP', 'lamp.dds', 5), mesh('BACK', 'back.dds', 90)];
assert.deepEqual(shapeOf(hutts, 'Hutts', plain), ['LAMP', 'BACK'], 'a model with one shape');
assert.equal(faceplateTexture(plain), 'BACK');
assert.equal(faceplateTexture([]), '');

// ---- the folders of factions, and which one wins ----
put('XML/CommandBar/Hutts/parts.xml', '<CommandBarComponents><CommandBarComponent Name="b_help_t"/></CommandBarComponents>');
put('XML/CommandBar/Ewoks/parts.xml', '<CommandBarComponents><CommandBarComponent Name="b_help_t"/></CommandBarComponents>');
put('Art/Models/CommandBar/Ewoks/i_tactical_controls.alo', 'model');
put('Art/Textures/CommandBar/Ewoks/i_options.tga', picture(3, 2));
put('Art/Textures/CommandBar/Ewoks/i_options.dds', 'texture');
bars = await load();
const ewoks = bars.get('EWOKS');
assert(ewoks.inFolder);
assert.deepEqual(ewoks.components.map(component => component.attrs.Name), ['b_help_t']);
assert.equal(ewoks.models.get('I_TACTICAL_CONTROLS').toUpperCase(), 'COMMANDBAR\\EWOKS\\I_TACTICAL_CONTROLS.ALO'.replaceAll('\\', '/'));
assert.equal(ewoks.files.get('I_OPTIONS'), 'COMMANDBAR/EWOKS/I_OPTIONS.DDS', 'a .dds before a .tga');
assert(!bars.get('HUTTS').inFolder);
assert.deepEqual(bars.get('HUTTS').components.map(component => component.attrs.Name), ['b_option_t', 'i_main_commandbar'], 'nothing of the folder is mixed in');

// ---- the same name twice, and two bars for one faction ----
put(
  'XML/Chiss.xml',
  `<CommandBars>
    <CommandBar Name="hutt_command_bar"><Faction>Hutts</Faction></CommandBar>
    <CommandBar Name="Chiss_Command_Bar"><Faction>Chiss</Faction><Faction>HUTTS</Faction></CommandBar>
    <CommandBar><Faction>Pykes</Faction></CommandBar>
    <CommandBar Name="Nobody"></CommandBar>
  </CommandBars>`
);
bars = await load();
assert.equal(bars.get('HUTTS').name, 'Chiss_Command_Bar');
assert(!bars.has('PYKES'), 'the earlier bar of the same name is gone');
warned(/HUTTS has two command bars, hutt_command_bar and Chiss_Command_Bar/);
warned(/without a Name/);
warned(/Nobody has no <Faction>/);

console.log('Command bars are read from CommandBarFiles.xml and linked to their factions');
