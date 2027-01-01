// What mods give to factions with XML files of their own: a list such as Data/XML/CommandBarFiles.xml names files with
// entries, and each entry has a name and the factions it is for.
import { loadFileList } from '../gamedata.js';
import { fetchText } from '../vfs.js';
import { parseXML } from '../xml.js';

const isTag = (node, tag) => node.tag.toLowerCase() === tag.toLowerCase();

const factionsOf = node =>
  node
    .all('Faction')
    .flatMap(entry => entry.text.split(/[\s,|]+/))
    .filter(Boolean)
    .map(faction => faction.toUpperCase());

// `kind` says what the entries are: the `list` and the `tag` they have in the files, what a warning calls one (`label`)
// and `read`, which makes one from its node and gets its `factions` added.
export function parseFactionEntries({ tag, read, warn }, source, file) {
  const nodes = parseXML(source).children.flatMap(root => root.children.filter(node => isTag(node, tag)));
  if (!nodes.length) warn(file, `has no <${tag}>`);
  const named = nodes.filter(node => node.attrs.Name);
  if (named.length < nodes.length) warn(file, `has a <${tag}> without a Name`);
  const entries = named.map(node => ({ ...read(node), name: node.attrs.Name, factions: factionsOf(node) }));
  for (const entry of entries) if (!entry.factions.length) warn(entry.name, 'has no <Faction>');
  return entries;
}

async function loadListedEntries(kind) {
  const files = await loadFileList(kind.list);
  const sources = await Promise.all(files.map(file => fetchText('Data/XML/' + file).catch(() => null)));
  const entries = new Map();
  files.forEach((file, i) => {
    if (sources[i] === null) return kind.warn(file, `from ${kind.list} was not found`);
    for (const entry of parseFactionEntries(kind, sources[i], file)) {
      // a later entry of the same name takes the place of the earlier one, also in the order
      entries.delete(entry.name.toUpperCase());
      entries.set(entry.name.toUpperCase(), entry);
    }
  });
  return [...entries.values()];
}

function linkFactions({ label, warn }, entries) {
  const entryOfFaction = new Map();
  for (const entry of entries)
    for (const faction of new Set(entry.factions)) {
      const earlier = entryOfFaction.get(faction);
      if (earlier) warn(`${faction} has two ${label}s, ${earlier.name} and ${entry.name}. ${entry.name} is used`);
      entryOfFaction.set(faction, entry);
    }
  return entryOfFaction;
}

// The entry of each faction that has one, by the faction's name in capitals.
export const loadFactionEntries = async kind => linkFactions(kind, await loadListedEntries(kind));
