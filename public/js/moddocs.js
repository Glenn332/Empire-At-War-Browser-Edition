// Fills the modder documentation (mod-docs.html): the reference from moddocsdata.js, the tables of rules and labels from
// the game's own files, the files of the example mods and the downloads.
import { embeddedArchive, embeddedMods, exampleArchive, exampleFile } from './embedded.js';
import { POINTS, RULES, SEATS } from './game/controlrules.js';
import { DEPLOY_LABELS, HUD_LABELS, PARTS, SECTIONS } from './game/controlscreens.js';
import * as docs from './moddocsdata.js';
import { followReader, nameHeadings, searchPage } from './moddocsnav.js';

const $ = id => document.getElementById(id);
const made = (tag, className, ...children) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
};
// `code` in a text becomes a code element
const prose = text => text.split('`').map((part, at) => (at % 2 ? made('code', '', part) : part));
const paragraph = text => made('p', '', ...prose(text));

function table(heads, rows) {
  const body = made('tbody', '', ...rows.map(cells => made('tr', '', ...cells.map(cell => made('td', '', ...[].concat(cell))))));
  return made('div', 'scroll', made('table', '', made('thead', '', made('tr', '', ...heads.map(head => made('th', '', head)))), body));
}

const names = list => list.flatMap((name, at) => [at ? ', ' : '', made('code', '', name)]);

// Rows of [what you write, what it does].
function entries(rows, prefix = '') {
  return made('dl', 'entries', ...rows.map(([code, text]) => made('div', 'entry', made('dt', '', made('code', '', prefix + code)), made('dd', '', ...prose(text)))));
}

const block = (id, title, ...children) => {
  const node = made('section', 'block', made('h3', '', title), ...children);
  if (id) node.id = id;
  return node;
};

function tags() {
  return docs.TAGS.map(tag => block('tag-' + tag.name, `<${tag.name}>`, paragraph(tag.intro), entries(tag.rows)));
}

function callbacks() {
  return docs.CALLBACKS.map(group => block('', group.title, entries(group.rows)));
}

function objects() {
  return docs.OBJECTS.map(object => {
    const node = block('lua-' + (object.id || object.name), object.title || object.name, paragraph(object.intro), entries(object.rows, object.name + '.'));
    if (object.needs) node.firstChild.append(' ', made('span', 'needs', 'needs ' + object.needs));
    for (const { title, rows } of [object.fields || []].flat()) node.append(made('h4', '', title), entries(rows));
    return node;
  });
}

function gameFunctions() {
  return [
    block('', 'In a battle', entries(docs.GAME_FUNCTIONS)),
    block('', 'On the galaxy map', entries(docs.GALAXY_FUNCTIONS)),
    block('', 'A planet', entries(docs.PLANET_FUNCTIONS, 'planet.')),
    block('', 'A player', entries(docs.PLAYER_FUNCTIONS, 'player.')),
    block('', 'A unit', entries(docs.UNIT_FUNCTIONS, 'unit.'))
  ];
}

const listed = words => entries(Object.entries(words));
function screens() {
  return [
    snippet('screen'),
    block('', 'The screen', listed(docs.FRAME_WORDS), made('h4', '', 'Fields'), entries(docs.SCREEN_FIELDS), made('h4', '', 'The look, a table with any of these'), entries(docs.LOOK_FIELDS)),
    block('', 'Elements', table(['Type', 'Fields', 'What it is'], docs.ELEMENTS.map(([type, fields, text]) => [made('code', '', type), fields ? names(fields.split(', ')) : '', prose(text)]))),
    block('', 'Holders', paragraph('These hold other elements, written in the same table.'), listed(docs.HOLDER_WORDS)),
    block('', 'Fields for all of them', entries(docs.SHARED_FIELDS))
  ];
}

function rules() {
  return [
    snippet('control'),
    ...docs.RULE_GROUPS.map(group =>
      block('', group.title, table(['Rule', 'Value', 'Range', 'What it is'], Object.entries(group.rules).map(([name, text]) => {
        const [value, least, most] = RULES[name];
        return [made('code', '', name), String(value), `${least} to ${most}`, prose(text)];
      })))
    ),
    block('', 'Points', paragraph('What a player earns, for `Control.Set_Points`. A `Hero` of 0 points counts as other units of its size.'), table(['Kind', 'Points'], Object.entries(POINTS).map(([kind, points]) => [made('code', '', kind), String(points)]))),
    block('', 'Seats', paragraph('What people can take over, for `Control.Allow`.'), entries(SEATS.map(seat => [seat, docs.SEAT_WORDS[seat]])))
  ];
}

function labels() {
  const rows = known => Object.entries(known).map(([name, text]) => [made('code', '', name), text || made('span', 'none', 'empty')]);
  return [
    block('', 'Deploy.Set_Label', table(['Label', 'Text when you set none'], rows(DEPLOY_LABELS))),
    block('', 'HUD.Set_Label', table(['Label', 'Text when you set none'], rows(HUD_LABELS))),
    block('', 'Deploy.Set_Sections', made('p', '', ...names(SECTIONS))),
    block('', 'HUD.Show_Part', made('p', '', ...names(PARTS)))
  ];
}

// ---- code -----------------------------------------------------------------------------------------------------------

const LUA_WORDS = /(--[^\n]*)|("(?:[^"\\\n]|\\.)*")|\b(and|break|do|else|elseif|end|false|for|function|if|in|local|nil|not|or|repeat|return|then|true|until|while)\b/g;
const XML_WORDS = /(<!--[\s\S]*?-->)|("[^"\n]*")|(<\/?[\w?]+|\/?\??>)/g;

function coloured(text, file) {
  const code = made('code');
  if (!file) {
    code.append(text);
    return code;
  }
  let at = 0;
  for (const match of text.matchAll(/\.xml$/i.test(file) ? XML_WORDS : LUA_WORDS)) {
    code.append(text.slice(at, match.index), made('span', match[1] ? 'c' : match[2] ? 's' : 'k', match[0]));
    at = match.index + match[0].length;
  }
  code.append(text.slice(at));
  return code;
}

function listing(title, text, file = title) {
  const copy = made('button', 'copy', 'Copy');
  copy.type = 'button';
  copy.onclick = async () => {
    const done = await navigator.clipboard.writeText(text).then(() => true, () => false);
    copy.textContent = done ? 'Copied' : 'Select the text to copy it';
    setTimeout(() => (copy.textContent = 'Copy'), 2000);
  };
  const lines = made('pre', '', coloured(text, file));
  // a long line scrolls sideways, with the arrow keys too
  lines.tabIndex = 0;
  return made('figure', 'code', made('figcaption', '', made('span', '', title), copy), lines);
}

function snippet(name) {
  const { title, code, plain, file } = docs.SNIPPETS[name];
  return listing(title, code, plain ? '' : file);
}

async function showExample(place) {
  const [folder, ...path] = place.dataset.example.split('/'),
    file = path.join('/');
  try {
    const text = new TextDecoder().decode(await exampleFile({ folder }, file));
    place.replaceWith(listing(file, text.replaceAll('\r\n', '\n').trimEnd()));
  } catch (error) {
    console.error(error);
    place.textContent = `${file} could not be read. Reload the page to try again.`;
  }
}

// ---- downloads ------------------------------------------------------------------------------------------------------

function download(name, summary, archive) {
  const button = made('button', '', 'Download');
  button.type = 'button';
  button.setAttribute('aria-label', 'Download ' + name);
  const about = made('span', 'about', summary);
  button.onclick = async () => {
    button.disabled = true;
    try {
      const link = made('a');
      link.href = URL.createObjectURL(await archive());
      link.download = name + '.zip';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    } catch (error) {
      console.error(error);
      about.textContent = `The download failed: ${error.message}`;
    }
    button.disabled = false;
  };
  return made('li', '', made('b', '', name), about, button);
}

async function showDownloads() {
  const examples = docs.EXAMPLES.map(example => download(example.name, example.summary, () => exampleArchive(example)));
  $('downloads').append(...examples, ...(await embeddedMods()).map(mod => download(mod.name, mod.summary, () => embeddedArchive(mod))));
}

// ---- the page -------------------------------------------------------------------------------------------------------

const fill = (id, nodes) => $(id).append(...nodes);
fill('tags', tags());
fill('callbacks', callbacks());
fill('objects', objects());
fill('gameFunctions', gameFunctions());
fill('screens', screens());
fill('rules', rules());
fill('labels', labels());
fill('changeExample', [snippet('change-control')]);
fill('fontFaces', [entries(docs.FONT_FACES)]);
fill('fontTags', [entries(docs.FONT_TAGS)]);
fill('barTags', [entries(docs.BAR_TAGS)]);
fill('pilotTags', [entries(docs.PILOT_TAGS)]);
fill('barTextures', [table(['Tag', 'What it is', 'Where it is seen'], docs.BAR_TEXTURES.map(([tag, ...texts]) => [made('code', '', `<${tag}>`), ...texts]))]);
fill('barShapes', [table(['Shape', 'In battles', 'On the galaxy map'], docs.BAR_SHAPES.map(([shape, ...files]) => [shape, ...files.map(file => made('code', '', file))]))]);
for (const place of document.querySelectorAll('[data-snippet]')) place.replaceWith(snippet(place.dataset.snippet));
nameHeadings();
// the search and the address need the whole page, with the files that are still being read
await Promise.allSettled([...[...document.querySelectorAll('[data-example]')].map(showExample), showDownloads()]);
searchPage({ input: $('find'), list: $('found'), status: $('searchStatus'), panel: $('results') });
if (location.hash.length > 1 && scrollY === 0) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
followReader(document.querySelector('nav'));
