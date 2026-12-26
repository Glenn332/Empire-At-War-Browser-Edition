// The command bars mods give to factions. Data/XML/CommandBarFiles.xml lists files with <CommandBar> entries, and each
// entry names the factions it is for. A faction without one may have CommandBar/<faction>/ folders with art, models and
// XML instead, the older way of doing the same.
import { loadFileList } from '../gamedata.js';
import { fetchText, findFiles } from '../vfs.js';
import { loadTextureCanvas, canvasUrl, textureFound } from '../dds.js';
import { iconCanvasRect, iconUrl } from '../icons.js';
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

const createBar = name => ({
  name,
  factions: [],
  // the file that takes the place of a texture, by the key of that texture
  files: new Map(),
  models: new Map(),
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
  for (const texture of node.all('Texture')) {
    const replacement = texture.text.trim();
    if (texture.attrs.Name && replacement) bar.files.set(textureKey(texture.attrs.Name), replacement);
  }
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
  const rect = iconCanvasRect(file);
  if (rect) return { url: iconUrl(file), rect };
  const canvas = await loadTextureCanvas(file).catch(() => null);
  return canvas && { url: await canvasUrl(canvas), rect: { x: 0, y: 0, w: canvas.width, h: canvas.height } };
}

// Without its replacement a texture stays the one it was.
async function dropMissingReplacements(bar) {
  await Promise.all(
    [...bar.files].map(async ([key, file]) => {
      if (iconCanvasRect(file) || (await textureFound(file).catch(() => false))) return;
      warn(bar.name, 'names a texture that was not found:', file);
      bar.files.delete(key);
    })
  );
}

// Reads the pictures of a bar's buttons and readouts: the ones it replaces, and the ones its own components name that
// are loose files and not in the command bar texture. `components` are all that the bar shows.
export async function prepareBar(bar, components) {
  await dropMissingReplacements(bar);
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
