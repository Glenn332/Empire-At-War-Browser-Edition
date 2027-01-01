// What the loading screen of a battle says about the mode it is fought by (<Briefings> of a game mode): a title and one
// of the texts for the settings and the side the player has. A mode without it leaves the loading screen as it is.
import { db } from '../gamedata.js';

const plainList = text => (text || '').split(/[\s,|]+/).filter(Boolean).map(word => word.toUpperCase());

// "Target=1 Defend=No Team=2 | Target=2": any of the lists has to hold, with all it names.
const readWhen = text => (text || '').split('|').map(part => part.trim().split(/\s+/).filter(Boolean).map(word => word.split('='))).filter(list => list.length);

export function readBriefings(node, plain) {
  if (!node) return null;
  return {
    titles: node.all('Title').map(title => ({ when: readWhen(title.attrs.When), text: plain(title.text.trim()) })),
    texts: node.all('Briefing').map(text => ({ when: readWhen(text.attrs.When), text: plain(text.text.trim()) })),
    sides: node.all('Side').map(side => ({ factions: plainList(side.attrs.Factions), marker: side.attrs.Marker || '', word: plain(side.attrs.Word || '') }))
  };
}

const same = (value, wanted) => {
  if (typeof value === 'boolean') return value === /^(yes|true|1)$/i.test(wanted);
  return String(value).toUpperCase() === String(wanted).toUpperCase();
};

const holds = ({ when }, values) => !when.length || when.some(list => list.every(([name, wanted]) => values[name] !== undefined && same(values[name], wanted)));

// The team this player fights for: the first when nobody says so.
function ownTeam(setup) {
  const net = setup.net || setup.shooterNet,
    mine = (setup.players || []).find(player => player.human && (!net || player.peer === net.me || player.peers?.includes(net.me)));
  return mine?.team > 0 ? mine.team : 0;
}

const article = word => (/^[aeiou]/i.test(word) ? 'an ' : 'a ') + word;
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

function wordFor(briefings, faction) {
  const name = String(faction || '').toUpperCase();
  return briefings.sides.find(side => side.factions.includes(name) && (!side.marker || db.type(side.marker)))?.word || '';
}

// {own} and {enemy} are the words for both sides, {an enemy} the same with its article, {near} "near Kuat" or "in deep
// space", {on} "on Kuat" or "on the planet below", {place} the planet or else the map. A capital letter starts a sentence.
function fill(text, words) {
  return text.replace(/\{([^}]+)\}/g, (all, name) => {
    const word = words[name.toLowerCase()];
    if (word === undefined) return all;
    return /^[A-Z]/.test(name) ? capital(word) : word;
  });
}

// The title and text for a battle, or null when its modes have none.
export function briefingFor(setup, modes, { planet, map }, random = Math.random) {
  for (const { id, settings } of setup.modes || []) {
    const briefings = modes.find(mode => mode.id === id)?.briefings;
    if (!briefings) continue;
    const team = ownTeam(setup),
      values = { ...settings, Team: team + 1 },
      texts = briefings.texts.filter(text => holds(text, values)),
      title = briefings.titles.find(one => holds(one, values));
    if (!title && !texts.length) continue;
    // several kinds of enemies are just "enemy"
    const sides = (setup.teamFactions || []).map(faction => wordFor(briefings, faction)),
      own = sides[team],
      others = new Set(sides.filter((word, side) => side !== team)),
      other = others.size === 1 ? [...others][0] : '',
      enemy = own && own === other ? 'rival ' + other : other || 'enemy',
      the = name => (name || '').replace(/^The /, 'the '),
      words = { own: own || 'our', enemy, 'an enemy': article(enemy), near: planet ? 'near ' + the(planet) : 'in deep space', on: planet ? 'on ' + the(planet) : 'on the planet below', place: the(planet || map) };
    return { title: title && fill(title.text, words), text: texts.length ? fill(texts[Math.floor(random() * texts.length)].text, words) : '' };
  }
  return null;
}
