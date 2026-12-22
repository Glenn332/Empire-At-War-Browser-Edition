// Finding the way on the modder documentation page: the list at the side follows the reader, and the search box at the
// top finds everything on the page.
import { createIndex, excerpt, search } from './moddocssearch.js';

const MOST_RESULTS = 40;
const headingOf = node => (node.firstChild ? node.firstChild.textContent : node.textContent).trim();
const slug = text => text.toLowerCase().replace(/[^a-z0-9_]+/g, '-').replace(/^-|-$/g, '');

function giveId(node, wanted) {
  if (node.id) return node.id;
  let id = wanted;
  for (let copy = 2; document.getElementById(id); copy++) id = `${wanted}-${copy}`;
  return (node.id = id);
}

// Every heading and every row of the reference gets an address of its own, so that it can be linked to.
export function nameHeadings() {
  for (const section of document.querySelectorAll('main > section'))
    for (const heading of section.querySelectorAll('h3')) giveId(placeOf(heading), `${section.id}-${slug(headingOf(heading))}`);
}
const placeOf = heading => heading.closest('.block') || heading;

// ---- the list at the side -------------------------------------------------------------------------------------------

// The line under the search box that a chapter has to pass to be the current one.
const readingLine = () => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) + 24;

export function followReader(nav) {
  const stops = [];
  for (const link of nav.querySelectorAll('a')) {
    const section = document.getElementById(link.hash.slice(1)),
      item = link.parentNode;
    stops.push({ node: section, link, item });
    const headings = section.querySelectorAll('h3');
    if (!headings.length) continue;
    const list = document.createElement('ul');
    list.className = 'parts';
    for (const heading of headings) {
      const part = document.createElement('a');
      part.href = '#' + placeOf(heading).id;
      part.textContent = headingOf(heading);
      const row = document.createElement('li');
      row.append(part);
      list.append(row);
      stops.push({ node: placeOf(heading), link: part, item });
    }
    item.append(list);
  }

  let current = null,
    jumped = null,
    waiting = false;
  function reached() {
    // a chapter near the end cannot scroll up to the line, so one that was chosen counts until the reader moves on
    if (jumped && Math.abs(scrollY - jumped.at) < 2) return jumped.stop;
    jumped = null;
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) return stops.at(-1);
    const line = readingLine();
    return stops.findLast(stop => stop.node.getBoundingClientRect().top <= line) || null;
  }
  function show() {
    waiting = false;
    const stop = reached();
    if (stop === current) return;
    current?.link.removeAttribute('aria-current');
    if (current?.item !== stop?.item) {
      current?.item.classList.remove('open');
      stop?.item.classList.add('open');
    }
    current = stop;
    if (!stop) return;
    stop.link.setAttribute('aria-current', 'location');
    const box = nav.getBoundingClientRect(),
      row = stop.link.getBoundingClientRect();
    if (row.top < box.top + 40 || row.bottom > box.bottom - 40) nav.scrollTop += row.top - box.top - box.height / 2;
  }
  const later = () => {
    if (!waiting) requestAnimationFrame(show);
    waiting = true;
  };
  addEventListener('scroll', later, { passive: true });
  addEventListener('resize', later);
  function arrive() {
    const node = document.getElementById(decodeURIComponent(location.hash.slice(1))),
      stop = node && stops.find(each => each.node === node);
    // after the browser has scrolled there
    requestAnimationFrame(() => {
      jumped = stop ? { stop, at: scrollY } : null;
      later();
    });
  }
  addEventListener('hashchange', arrive);
  nav.addEventListener('click', event => event.target.closest('a')?.hash === location.hash && arrive());
  arrive();
}

// ---- the search box -------------------------------------------------------------------------------------------------

const words = node => node.textContent.replace(/\s+/g, ' ').trim();

// Everything a reader can look for: chapters, their parts, rows of the reference, paragraphs and code.
function places() {
  const found = [];
  for (const section of document.querySelectorAll('main > section')) {
    const chapter = words(section.querySelector('h2'));
    let part = section,
      title = chapter;
    const add = (node, name, text, rest = {}) => {
      found.push({ node, title: name, crumb: title === chapter || name === title ? (name === chapter ? '' : chapter) : `${chapter} › ${title}`, text, ...rest });
    };
    for (const node of section.querySelectorAll('h2, h3, p, li, figure, .entry, tbody tr')) {
      if (node.matches('h2, h3')) {
        part = node.matches('h2') ? section : placeOf(node);
        title = headingOf(node);
        const next = node.nextElementSibling;
        add(part, title, next?.matches('p') ? words(next) : '', { group: part.id, lift: part === section ? 9 : 5 });
      } else if (node.matches('.entry, tr')) {
        const name = words(node.firstElementChild);
        giveId(node, `${part.id}-${slug(name.split('(')[0])}`);
        add(node, name, [...node.children].slice(1).map(words).join(' · '), { code: true, lift: section.id === 'labels' ? -5 : 0 });
      } else if (node.matches('figure')) {
        giveId(node, `${part.id}-code`);
        add(node, words(node.querySelector('figcaption span')), node.querySelector('pre').textContent, { group: node.id, lift: -3 });
      } else if (!node.closest('figure')) {
        const lead = node.matches('li') && node.querySelector(':scope > b');
        giveId(node, `${part.id}-${lead ? slug(words(lead)) : 'text'}`);
        if (lead) add(node, words(lead).replace(/\.$/, ''), words(node));
        else add(node, title, words(node), { group: part.id });
      }
    }
  }
  return found;
}

function marked(text, wanted) {
  const longest = [...wanted].sort((a, b) => b.length - a.length),
    // a short word counts at the start of a word, as in the search
    pattern = longest.filter(word => word.length > 1).map(word => (word.length > 3 ? word : '(?<![a-z0-9])' + word)).join('|');
  if (!pattern) return [text];
  return text.split(new RegExp(`(${pattern})`, 'gi')).map((piece, at) => {
    if (at % 2 === 0) return piece;
    const mark = document.createElement('mark');
    mark.textContent = piece;
    return mark;
  });
}

export function searchPage({ input, list, status, panel }) {
  const index = createIndex(places());
  let chosen = -1;

  const choose = at => {
    const rows = list.children;
    rows[chosen]?.setAttribute('aria-selected', 'false');
    chosen = rows.length ? (at + rows.length) % rows.length : -1;
    input.removeAttribute('aria-activedescendant');
    if (chosen < 0) return;
    rows[chosen].setAttribute('aria-selected', 'true');
    rows[chosen].scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', rows[chosen].id);
  };
  const open = shown => {
    panel.hidden = !shown;
    input.setAttribute('aria-expanded', String(shown));
  };
  function goTo(place) {
    open(false);
    input.blur();
    document.querySelector('.found')?.classList.remove('found');
    if (!place.node.matches('main > section')) place.node.classList.add('found');
    if (location.hash.slice(1) === place.node.id) place.node.scrollIntoView();
    else location.hash = place.node.id;
  }
  function row(place, at, wanted) {
    const link = document.createElement('a');
    link.id = 'result-' + at;
    link.href = '#' + place.node.id;
    link.setAttribute('role', 'option');
    link.setAttribute('aria-selected', 'false');
    link.tabIndex = -1;
    const name = document.createElement(place.code ? 'code' : 'b');
    name.append(...marked(place.title, wanted));
    const where = document.createElement('small');
    where.textContent = place.crumb;
    const text = document.createElement('span');
    text.append(...marked(excerpt(place.text, wanted), wanted));
    link.append(name, where, text);
    link.onclick = event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      goTo(place);
    };
    return link;
  }
  function find() {
    const query = input.value.trim();
    if (!query) return open(false);
    const { results, words: wanted, corrections, complete } = search(index, query);
    list.replaceChildren(...results.slice(0, MOST_RESULTS).map((place, at) => row(place, at, wanted)));
    const said = [];
    if (corrections.length) said.push(`Showing ${corrections.map(([typed, used]) => `“${used}” for “${typed}”`).join(' and ')}.`);
    if (!results.length) said.push('Nothing on this page has these words. Try one word, such as unit, screen or planet.');
    else if (!complete) said.push('No place has all of these words. These have some of them.');
    else said.push(results.length === 1 ? '1 result' : results.length > MOST_RESULTS ? `The best ${MOST_RESULTS} of ${results.length} results` : `${results.length} results`);
    status.textContent = said.join(' ');
    list.scrollTop = 0;
    open(true);
    chosen = -1;
    choose(0);
  }

  input.oninput = find;
  input.onfocus = () => input.value.trim() && find();
  input.onkeydown = event => {
    if (event.key === 'Escape') {
      if (panel.hidden) input.blur();
      open(false);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (panel.hidden) find();
      else choose(chosen + (event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key === 'Enter' && !panel.hidden && list.children[chosen]) list.children[chosen].click();
    else return;
    event.preventDefault();
  };
  // a click elsewhere closes the results, one in them does not
  document.addEventListener('pointerdown', event => !event.target.closest('.finder') && open(false));
  addEventListener('keydown', event => {
    const typing = event.target.closest?.('input, textarea');
    if ((event.key === '/' && !typing && !event.ctrlKey && !event.metaKey) || (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey))) {
      event.preventDefault();
      input.focus();
      input.select();
    }
  });
  if (input.value.trim() && document.activeElement === input) find();
}
