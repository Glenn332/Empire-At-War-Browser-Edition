// The command bars mods give to factions. Data/XML/CommandBarFiles.xml lists files with <CommandBar> entries, and each
// entry names the factions it is for. A faction without one may have CommandBar/<faction>/ folders with art, models and
// XML instead, the older way of doing the same.
import { loadFileList } from '../gamedata.js';
import { fetchText, findFiles } from '../vfs.js';
import { loadTextureCanvas, canvasUrl, textureFound } from '../dds.js';
import { iconCanvasRect } from '../icons.js';
import { parseXML } from '../xml.js';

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

const createBar = name => ({
  name,
  factions: [],
  models: new Map(),
  faceplates: new Map(),
  // the faction whose shape of the faceplate it has, when that is not its own faction's
  faceplateFaction: '',
  radarScan: '',
  reinforcements: '',
  // from a folder: the file that takes the place of a texture, by the key of that texture
  files: new Map(),
  components: [],
  inFolder: false,
  // the pictures of buttons and readouts, filled by prepareBar
  icons: new Map(),
  rects: new Map()
});

const warn = (...message) => console.warn('command bars:', ...message);
const isTag = (node, tag) => node.tag.toLowerCase() === tag;

// ---- bars from CommandBarFiles.xml ----

function readCommandBar(node) {
  const bar = createBar(node.attrs.Name);
  bar.factions = node
    .all('Faction')
    .flatMap(entry => entry.text.split(/[\s,|]+/))
    .filter(Boolean)
    .map(faction => faction.toUpperCase());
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

export function parseCommandBars(source, file) {
  const nodes = parseXML(source).children.flatMap(root => root.children.filter(node => isTag(node, 'commandbar')));
  if (!nodes.length) warn(file, 'has no <CommandBar>');
  const bars = nodes.filter(node => node.attrs.Name).map(readCommandBar);
  if (bars.length < nodes.length) warn(file, 'has a <CommandBar> without a Name');
  for (const bar of bars) if (!bar.factions.length) warn(bar.name, 'has no <Faction>');
  return bars;
}

async function loadListedBars() {
  const files = await loadFileList('CommandBarFiles.xml');
  const sources = await Promise.all(files.map(file => fetchText('Data/XML/' + file).catch(() => null)));
  const bars = new Map();
  files.forEach((file, i) => {
    if (sources[i] === null) return warn(file, 'from CommandBarFiles.xml was not found');
    for (const bar of parseCommandBars(sources[i], file)) {
      // a later bar of the same name takes the place of the earlier one, also in the order
      bars.delete(bar.name.toUpperCase());
      bars.set(bar.name.toUpperCase(), bar);
    }
  });
  return [...bars.values()];
}

function linkFactions(bars) {
  const barOfFaction = new Map();
  for (const bar of bars)
    for (const faction of new Set(bar.factions)) {
      const earlier = barOfFaction.get(faction);
      if (earlier) warn(`${faction} has two command bars, ${earlier.name} and ${bar.name}. ${bar.name} is used`);
      barOfFaction.set(faction, bar);
    }
  return barOfFaction;
}

// ---- bars from the folders of factions ----

const TEXTURE_RANK = { DDS: 0, TGA: 1, PNG: 2 };
const extensionOf = path => path.split('.').pop().toUpperCase();
const inFactionFolder = (folder, extensions) =>
  findFiles(`^DATA\\\\${folder}\\\\COMMANDBAR\\\\[^\\\\]+\\\\[^\\\\]+\\.(${extensions})$`).catch(() => []);

async function loadFolderBars() {
  const [textures, models, xmlFiles] = await Promise.all([
    inFactionFolder('ART\\\\TEXTURES', 'DDS|TGA|PNG'),
    inFactionFolder('ART\\\\MODELS', 'ALO'),
    inFactionFolder('XML', 'XML')
  ]);
  const bars = new Map();
  const barOf = path => {
    const faction = path.split(/[\\/]/).at(-2).toUpperCase();
    if (!bars.has(faction)) bars.set(faction, Object.assign(createBar(faction), { factions: [faction], inFolder: true }));
    return bars.get(faction);
  };
  const below = (path, folders) => path.split(/[\\/]/).slice(folders).join('/');
  for (const path of textures) {
    const { files } = barOf(path),
      key = textureKey(path),
      earlier = files.get(key);
    if (!earlier || TEXTURE_RANK[extensionOf(path)] < TEXTURE_RANK[extensionOf(earlier)]) files.set(key, below(path, 3));
  }
  for (const path of models) barOf(path).models.set(textureKey(path), below(path, 3));
  xmlFiles.sort();
  const sources = await Promise.all(xmlFiles.map(path => fetchText('Data/XML/' + below(path, 2)).catch(() => null)));
  xmlFiles.forEach((path, i) => {
    if (sources[i]) barOf(path).components.push(...parseXML(sources[i]).children.flatMap(root => root.children.filter(node => node.attrs.Name)));
  });
  return bars;
}

// ---- all of them ----

// The bar of each faction that has one of its own, by the faction's name in capitals.
export async function loadBarSkins() {
  const [listed, inFolders] = await Promise.all([loadListedBars(), loadFolderBars()]);
  return new Map([...inFolders, ...linkFactions(listed)]);
}

export const componentTextures = components =>
  [...components].flatMap(component =>
    component.children.filter(property => /Texture_Name|Overlay_Name/i.test(property.tag)).flatMap(property => property.text.trim().split(/\s+/).filter(Boolean))
  );

async function pictureOf(file) {
  const canvas = await loadTextureCanvas(file).catch(() => null);
  return canvas && { url: await canvasUrl(canvas), rect: { x: 0, y: 0, w: canvas.width, h: canvas.height } };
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

// Reads the pictures of a bar's buttons and readouts: the ones its folder replaces, and the ones its own components name
// that are loose files and not in the command bar texture. `components` are all that the bar shows.
export async function prepareBar(bar, components) {
  await dropMissingTextures(bar);
  const wanted = new Map();
  for (const name of componentTextures(bar.components)) if (!iconCanvasRect(name)) wanted.set(textureKey(name), name);
  const shown = new Set(componentTextures(components).map(textureKey));
  for (const [key, file] of bar.files) if (shown.has(key) || iconCanvasRect(key + '.tga') || iconCanvasRect(key + '.dds')) wanted.set(key, file);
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
  const shape =
    alternates.find(([, mesh]) => bar?.files.has(textureKey(mesh.texture))) || shapeOf(bar?.faceplateFaction) || shapeOf(faction.toUpperCase());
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
