// The command bars mods give to factions. Data/XML/CommandBarFiles.xml lists files with <CommandBar> entries, and each
// entry names the factions it is for.
import { loadFactionEntries, parseFactionEntries } from './factionentries.js';
import { loadTextureCanvas, canvasUrl, textureFound } from '../dds.js';
import { iconCanvasRect } from '../icons.js';
import { releaseCanvas } from '../canvasrelease.js';

export const textureKey = name =>
  String(name || '')
    .split(/[\\/]/)
    .pop()
    .replace(/\.[^.]+$/, '')
    .toUpperCase();

// The control models a bar can have of its own: the tag that names one, and the component that does so for every bar.
const MODEL_TAGS = [
  { control: 'I_TACTICAL_CONTROLS', tag: 'Tactical_Model_Name', component: 'I_MAIN_SKIRMISH' },
  { control: 'I_GALACTIC_CONTROLS', tag: 'Galactic_Model_Name', component: 'I_MAIN_COMMANDBAR' },
  { control: 'I_MAIN_REINFORCE', tag: 'Reinforcements_Model_Name', component: 'I_MAIN_REINFORCE' }
];
// The backgrounds a bar can have of its own, by the control model that shows them.
const FACEPLATE_TAGS = [
  { control: 'I_TACTICAL_CONTROLS', tag: 'Texture_Skirmish' },
  { control: 'I_GALACTIC_CONTROLS', tag: 'Texture_Galactic' }
];

const createBar = () => ({
  models: new Map(),
  faceplates: new Map(),
  // the faction whose shape of the faceplate it has, when that is not its own faction's
  faceplateFaction: '',
  radarScan: '',
  reinforcements: '',
  components: [],
  // the pictures of buttons and readouts, filled by prepareBar
  icons: new Map(),
  rects: new Map()
});

const warn = (...message) => console.warn('command bars:', ...message);

function readCommandBar(node) {
  const bar = createBar();
  bar.components = node.all('CommandBarComponent').filter(component => component.attrs.Name);
  for (const { control, tag, component } of MODEL_TAGS) {
    const own = bar.components.findLast(each => each.attrs.Name.toUpperCase() === component);
    const file = node.val(tag) || own?.val('Model_Name');
    if (file) bar.models.set(control, file);
  }
  for (const { control, tag } of FACEPLATE_TAGS) {
    const file = node.val(tag);
    if (file) bar.faceplates.set(control, file);
  }
  bar.faceplateFaction = node.val('Faceplate_Faction').toUpperCase();
  bar.radarScan = node.val('Texture_Radar_Scan');
  bar.reinforcements = node.val('Texture_Reinforcements');
  return bar;
}

const COMMAND_BARS = { list: 'CommandBarFiles.xml', tag: 'CommandBar', label: 'command bar', warn, read: readCommandBar };
export const parseCommandBars = (source, file) => parseFactionEntries(COMMAND_BARS, source, file);

// The bar of each faction that has one of its own, by the faction's name in capitals.
export const loadBarSkins = () => loadFactionEntries(COMMAND_BARS);

export const componentTextures = components =>
  [...components].flatMap(component =>
    component.children.filter(property => /Texture_Name|Overlay_Name/i.test(property.tag)).flatMap(property => property.text.trim().split(/\s+/).filter(Boolean))
  );

async function pictureOf(file) {
  const canvas = await loadTextureCanvas(file).catch(() => null);
  if (!canvas) return null;
  const rect = { x: 0, y: 0, w: canvas.width, h: canvas.height };
  try {
    return { url: await canvasUrl(canvas), rect };
  } finally {
    releaseCanvas(canvas);
  }
}

async function isThere(bar, file) {
  const there = await textureFound(file).catch(() => false);
  if (!there) warn(bar.name, 'names a texture that was not found:', file);
  return there;
}

// Without a texture of the bar's own, the one of the control model stays.
async function dropMissingTextures(bar) {
  await Promise.all([...bar.faceplates].map(async ([control, file]) => (await isThere(bar, file)) || bar.faceplates.delete(control)));
  await Promise.all(['radarScan', 'reinforcements'].map(async part => bar[part] && !(await isThere(bar, bar[part])) && (bar[part] = '')));
}

// Reads the pictures of a bar's buttons and readouts: the ones its own components name that are loose files and not in
// the command bar texture.
export async function prepareBar(bar) {
  await dropMissingTextures(bar);
  const wanted = new Map();
  for (const name of componentTextures(bar.components)) if (!iconCanvasRect(name)) wanted.set(textureKey(name), name);
  await Promise.all(
    [...wanted].map(async ([key, file]) => {
      const picture = await pictureOf(file);
      if (!picture) return;
      bar.icons.set(key, picture.url);
      bar.rects.set(key, picture.rect);
    })
  );
}

// ---- the faceplate, the background of a control model ----
// A control model holds a shape of it for each of the original's factions, in meshes such as REBEL_FACEPLATE_ALT1. The
// bar shows the meshes of one ALT number and those without a number. `meshes` are the visible ones, as [name, mesh].

const alternateOf = name => {
  const [, number] = /_ALT(\d+)$/.exec(name) || [];
  return number === undefined ? -1 : Number(number);
};

export function faceplateMeshes(bar, faction, meshes) {
  const alternates = meshes.filter(([name]) => alternateOf(name) >= 0);
  const shapeOf = wanted => wanted && alternates.find(([name]) => name.includes(wanted));
  const shape = shapeOf(bar?.faceplateFaction) || shapeOf(faction.toUpperCase());
  const shown = shape ? alternateOf(shape[0]) : 0;
  return meshes.filter(([name]) => alternateOf(name) < 0 || alternateOf(name) === shown);
}

// The texture a faceplate of the bar's own takes the place of: that of the faceplate mesh, or of the largest one in a
// model that names it differently. A picture with a texture of its own, such as a droid, stays.
export function faceplateTexture(meshes) {
  const area = ([, { rect }]) => rect.w * rect.h;
  const [largest] = [...meshes].sort((first, second) => area(second) - area(first));
  const [, mesh] = meshes.find(([name]) => alternateOf(name) >= 0 && name.includes('FACEPLATE')) || largest || [];
  return mesh ? textureKey(mesh.texture) : '';
}
