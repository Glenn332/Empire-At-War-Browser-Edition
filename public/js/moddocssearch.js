// The search of the modder documentation: finds places on the page by the words a modder would use. A place is
// { title, crumb, text, group, lift }; of the places with the same group only the best one is listed, and `lift` moves a
// place up or down.

const FILLER = new Set('a an and are can do does for how i in is it make my of on or the to use what when where which with'.split(' '));
// These help to choose between places, but a place without them still counts.
const HELPFUL = new Set('add change create custom get make mod new own put show'.split(' '));

// What modders call things, and the words the page has for them.
const ALIASES = [
  ['money', 'cash', 'credits', 'income'],
  ['ui', 'hud', 'interface'],
  ['gui', 'hud', 'screen'],
  ['popup', 'window', 'screen', 'panel'],
  ['custom', 'own'],
  ['tickets', 'reinforcements', 'forces'],
  ['lives', 'reinforcements'],
  ['spawn', 'create', 'place', 'reinforcements'],
  ['create', 'spawn', 'place'],
  ['remove', 'delete', 'despawn'],
  ['kill', 'killed', 'destroyed', 'lost'],
  ['death', 'die', 'killed', 'lost', 'casualty'],
  ['gc', 'conquest', 'galaxy'],
  ['mp', 'multiplayer', 'host'],
  ['coop', 'multiplayer'],
  ['option', 'options', 'setting', 'settings', 'tweaks'],
  ['config', 'setting', 'tweaks'],
  ['typeface', 'font', 'ttf', 'otf'],
  ['skin', 'texture', 'art', 'command'],
  ['toolbar', 'commandbar', 'command'],
  ['faceplate', 'dashboard'],
  ['color', 'colour'],
  ['center', 'centre'],
  ['timer', 'countdown', 'seconds', 'update'],
  ['tick', 'loop', 'update', 'servicerate'],
  ['event', 'events', 'callback', 'calls'],
  ['hook', 'callback', 'calls'],
  ['team', 'side', 'player'],
  ['ship', 'unit', 'squadron'],
  ['troops', 'soldier', 'company', 'unit'],
  ['health', 'hull', 'hp', 'damage'],
  ['objective', 'win', 'winner', 'victory'],
  ['victory', 'win', 'winner', 'defeat', 'decided'],
  ['lose', 'defeat', 'lost'],
  ['message', 'text', 'announce'],
  ['debug', 'console', 'error'],
  ['log', 'console', 'error'],
  ['crash', 'error', 'console'],
  ['install', 'folder', 'zip'],
  ['zip', 'download', 'folder'],
  ['ai', 'orders', 'squads', 'computer'],
  ['save', 'saved', 'loaded'],
  ['sound', 'speech', 'sfx']
];
const aliases = new Map();
for (const [word, ...others] of ALIASES) aliases.set(word, others);

const split = text => text.toLowerCase().replaceAll('$', ' dollar ').split(/[^a-z0-9]+/).filter(Boolean);
const joined = text => split(text).join(' ');
// "units" also finds "unit", "capturing" also finds "capture"
function stem(word) {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  return word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
}

export function createIndex(places) {
  const words = new Set();
  const entries = places.map((place, order) => {
    const name = place.title.split('(')[0],
      entry = {
        place,
        order,
        name: joined(name),
        title: split(name),
        // Count_Units is also found as "countunits"
        whole: split(name).join(''),
        crumb: split(place.crumb),
        body: joined(place.text + ' ' + place.title)
      };
    entry.text = new Set(entry.body.split(' '));
    for (const word of [...entry.title, ...entry.crumb, ...entry.text]) words.add(word);
    return entry;
  });
  return { entries, words: [...words] };
}

// How many letters differ, up to `most`.
function distance(a, b, most) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before = [],
    row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    [before, row] = [row, next];
  }
  return row[b.length];
}

function closest(words, wanted) {
  const most = wanted.length >= 8 ? 2 : wanted.length >= 4 ? 1 : 0;
  let best = null,
    least = most + 1;
  for (const word of words) {
    const off = most && word.length > 2 ? distance(wanted, word, most) : most + 1;
    if (off < least) [best, least] = [word, off];
  }
  return best;
}

// The words to look for in place of one that was typed, with how much each counts.
function formsOf(word, index, corrections) {
  const forms = new Map([[word, 1]]);
  if (stem(word) !== word) forms.set(stem(word), 0.9);
  for (const alias of aliases.get(word) || aliases.get(stem(word)) || []) if (!forms.has(alias)) forms.set(alias, 0.5);
  const known = [...forms.keys()].some(form => index.words.some(each => each.startsWith(form) || (form.length > 3 && each.includes(form))));
  if (!known && !index.entries.some(entry => entry.whole.includes(word))) {
    const close = closest(index.words, word);
    if (close) {
      corrections.push([word, close]);
      forms.set(close, 0.9);
    }
  }
  return [...forms];
}

// `whole`: "win" as another word for "victory" is not the start of "Windows"
function scoreIn(list, word, exact, start, whole) {
  let best = 0;
  for (const each of list) {
    if (each === word) return exact;
    if (!whole && each.startsWith(word)) best = word.length > 2 ? start : start / 4;
  }
  return best;
}

const inTitle = (entry, word, whole) => Math.max(scoreIn(entry.title, word, 12, 8, whole), word.length > 3 && entry.whole.includes(word) ? 6 : 0);
const inText = (entry, word, whole) => Math.max(scoreIn(entry.crumb, word, 4, 3, whole), scoreIn(entry.text, word, 4, 2, whole));

// { results, words, corrections }: the places in order, the words to mark in them, and [typed, used] for a misspelling.
export function search(index, query) {
  const typed = split(query),
    useful = typed.filter(word => !FILLER.has(word)),
    wanted = useful.length ? useful : typed,
    corrections = [];
  if (!wanted.length) return { results: [], words: [], corrections };
  const forms = wanted.map(word => formsOf(word, index, corrections)),
    phrase = wanted.join(' ');
  const needed = wanted.map(word => !HELPFUL.has(word));
  if (!needed.includes(true)) needed.fill(true);
  const rated = [];
  for (const entry of index.entries) {
    let sum = 0,
      hits = 0,
      named = false;
    for (const [at, each] of forms.entries()) {
      let best = 0;
      for (const [form, counts] of each) {
        const whole = counts < 0.9 && form.length < 5,
          title = inTitle(entry, form, whole);
        if (title) named = true;
        best = Math.max(best, title * counts, inText(entry, form, whole) * counts);
      }
      if (best && needed[at]) hits++;
      sum += best;
    }
    if (!hits) continue;
    if (entry.name === phrase) sum += 30;
    else if (entry.name.startsWith(phrase)) sum += 12;
    else if (entry.name.includes(phrase)) sum += 8;
    else if (wanted.length > 1 && entry.body.includes(phrase)) sum += 6;
    // of two names with the word, the one that is mostly that word
    rated.push({ entry, hits, sum: sum + (named ? entry.place.lift || 0 : 0) - Math.min(entry.title.length, 12) * 0.2 });
  }
  // every word has to be there; if no place has them all, the ones with the most
  const most = Math.max(0, ...rated.map(each => each.hits)),
    seen = new Set();
  const results = rated
    .filter(each => each.hits === most)
    .sort((a, b) => b.sum - a.sum || a.entry.order - b.entry.order)
    .map(each => each.entry.place)
    .filter(place => !place.group || (!seen.has(place.group) && seen.add(place.group)));
  return { results, words: [...new Set(forms.flat().map(([form]) => form))], corrections, complete: most === needed.filter(Boolean).length };
}

// The part of a text around the first of the words.
export function excerpt(text, words, length = 150) {
  const plain = text.replace(/\s+/g, ' ').trim(),
    lower = plain.toLowerCase(),
    at = Math.min(...words.map(word => lower.indexOf(word)).filter(place => place >= 0), Infinity);
  if (plain.length <= length) return plain;
  let from = at === Infinity || at < length * 0.7 ? 0 : plain.lastIndexOf(' ', at - length / 3) + 1;
  from = Math.max(0, from);
  let to = Math.min(plain.length, from + length);
  if (to < plain.length) to = Math.max(plain.lastIndexOf(' ', to), from + 1);
  return (from ? '… ' : '') + plain.slice(from, to) + (to < plain.length ? ' …' : '');
}
