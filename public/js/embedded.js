// The mods this edition ships with (public/mods). They sit below the game's own files and below every mod the player
// adds: they only add files, and a player's copy of one takes its place file by file. mods/embedded.json lists them; run
// tools/embedded-mods.mjs after adding or renaming a file.
const OFF = 'swr-embedded-off';
const folder = new URL('../mods/', import.meta.url).href;
const examples = new URL('../example-mods/', import.meta.url).href;
const keyOf = path => String(path).replace(/[\\/]+/g, '\\').toUpperCase();

let index = null;
export const embeddedMods = () =>
  (index ||= fetch(folder + 'embedded.json')
    .then(response => (response.ok ? response.json() : []))
    .catch(() => []));

let files = null;
const embeddedFiles = () =>
  (files ||= embeddedMods().then(mods => {
    const byKey = new Map();
    for (const mod of mods) for (const file of mod.files) if (/^data\//i.test(file)) byKey.set(keyOf(file), { mod: mod.id, file });
    return byKey;
  }));

const address = (id, file, from) => from + [id, ...file.split('/')].map(encodeURIComponent).join('/');
async function read(id, file, from = folder) {
  const response = await fetch(address(id, file, from));
  if (!response.ok) throw new Error(`${file} could not be read (${response.status})`);
  return response.arrayBuffer();
}

export async function embeddedFile(path) {
  const entry = (await embeddedFiles()).get(keyOf(path));
  return entry ? read(entry.mod, entry.file) : null;
}

export async function findEmbedded(pattern) {
  const wanted = new RegExp(pattern, 'i');
  return [...(await embeddedFiles()).keys()].filter(key => wanted.test(key));
}

export const embeddedOwner = async path => (await embeddedFiles()).get(keyOf(path))?.mod || null;

function switchedOff() {
  try {
    return new Set(JSON.parse(localStorage.getItem(OFF) || '[]'));
  } catch {
    return new Set();
  }
}

// Switched off, a mod is no longer offered anywhere. Its files stay readable: a saved battle or another player's lobby
// may still use them.
export const embeddedOn = id => !switchedOff().has(id);
export function setEmbeddedOn(id, on) {
  const off = switchedOff();
  if (on) off.delete(id);
  else off.add(id);
  try {
    localStorage.setItem(OFF, JSON.stringify([...off]));
  } catch {}
}

// A mod's own folder as a .zip, ready to unpack, change and add again.
async function archive({ folder, files }, contents) {
  const { makeZip } = await import('./zipwriter.js');
  return makeZip(await Promise.all(files.map(async file => ({ name: `${folder}/${file}`, data: new Uint8Array(await contents(file)) }))));
}
export const embeddedArchive = mod => archive(mod, file => read(mod.id, file));

// The examples of the documentation (mod-docs.html). They are no part of the game: only the page shows them.
export const exampleFile = (example, file) => read(example.folder, file, examples);
export const exampleArchive = example => archive(example, file => exampleFile(example, file));
