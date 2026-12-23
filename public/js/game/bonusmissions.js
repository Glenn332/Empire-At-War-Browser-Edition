// Bonus missions: extra entries of a story campaign's mission list, defined in bonus/missions.xml.
//
// A bonus mission finishes something the game's data carries but never reaches. It starts the campaign at one of its
// own missions and brings a few files of its own, which the page hands out in place of the game's (see provideFile).
// It is only offered when the files it builds on are in the loaded game data, so a mod that drops them drops it too.
import { parseXML } from '../xml.js';
import { fetchText, provideFile, clearProvided } from '../vfs.js';
import { db } from '../gamedata.js';

const ROOT = new URL('../../bonus/', import.meta.url);
const key = s =>
  String(s || '')
    .trim()
    .toUpperCase();
const own = file =>
  fetch(new URL(file, ROOT))
    .then(r => (r.ok ? r.text() : null))
    .catch(() => null);

let list = null;
function definitions() {
  return (list ||= own('missions.xml').then(src => {
    const out = [];
    if (!src) return out;
    for (const root of parseXML(src).children)
      for (const node of root.children) {
        if (!/^Mission$/i.test(node.tag) || !node.attrs?.Name) continue;
        out.push({
          name: node.attrs.Name,
          campaign: node.val('Campaign').trim(),
          requires: node.all('Requires').map(n => n.text.trim()),
          start: node.val('Start_Event').trim(),
          title: node.val('Title').trim(),
          files: node.all('File').map(n => ({ path: n.attrs.Path, source: n.attrs.Source })),
          additions: node.all('Add_Events').map(n => ({ path: n.attrs.Plot, source: n.attrs.Source })),
          text: node.all('Text').map(n => [key(n.attrs.Key), n.text.trim()])
        });
      }
    return out;
  }));
}

// The bonus missions of a campaign that this game data can carry: { name, start, title }.
export async function bonusMissions(campaign) {
  const out = [];
  for (const m of await definitions()) {
    if (key(m.campaign) !== key(campaign?.name)) continue;
    const there = await Promise.all(m.requires.map(f => fetchText(f).catch(() => null)));
    if (there.some(t => !t)) continue;
    const title = m.text.find(([k]) => k === key(m.title));
    out.push({ name: m.name, start: m.start, title: title ? title[1] : m.title });
  }
  return out;
}

// Hands out a bonus mission's files and text. Done before a campaign's story loads, at its start and after every
// load of it; the galaxy keeps the mission's name. A campaign without one gets the game's own files back.
const done = new Set();
export async function provideBonus(name) {
  const m = name ? (await definitions()).find(d => key(d.name) === key(name)) : null;
  if (!m || !done.has(m.name)) {
    if (done.size) clearProvided();
    done.clear();
  }
  if (!m) return false;
  for (const [k, value] of m.text) db.text.set(k, value);
  if (done.has(m.name)) return true;
  for (const f of m.files) {
    const text = await own(f.source);
    if (text != null) provideFile(f.path, text);
  }
  for (const a of m.additions) {
    // the added events go in front of the plot's closing tag
    const [plot, extra] = await Promise.all([fetchText(a.path).catch(() => null), own(a.source)]);
    if (!plot || !extra) continue;
    const events = extra
        .slice(extra.search(/<Story[^>]*>/i))
        .replace(/^<Story[^>]*>/i, '')
        .replace(/<\/Story>\s*$/i, ''),
      end = plot.search(/<\/\s*Story\s*>\s*$/i);
    if (end >= 0) provideFile(a.path, plot.slice(0, end) + events + plot.slice(end));
  }
  done.add(m.name);
  return true;
}
