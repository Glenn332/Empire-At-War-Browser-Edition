// The setup screen of a game mode with an entry of its own under Single Player (Own_Menu in its XML): pick a space or
// land battlefield, then start a battle without bases or starting forces. The mode's script takes it from there.
import { mapTitle, mapHeader, loadMapPreview } from '../ted.js';
import { modeSetup } from './gamemodes.js';
import { PALETTE } from './slotrows.js';
import { ownText } from '../ownlabels.js';

const storageKey = mode => `swr-${mode.id.toLowerCase()}-setup`;

const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (className, text, onClick) => {
  const node = element('button', 'ms-btn ' + (className || ''), text);
  node.type = 'button';
  node.onclick = onClick;
  return node;
};
const readSaved = mode => {
  try {
    return JSON.parse(localStorage.getItem(storageKey(mode)) || 'null') || {};
  } catch {
    return {};
  }
};
const save = (mode, value) => {
  try {
    localStorage.setItem(storageKey(mode), JSON.stringify(value));
  } catch {}
};
const playSound = name => window.game?.audio?.play(name);

// The factions of the team slots: Empire and Rebellion first when the game has them, then every other playable
// faction, round again until the slots are full.
function slotFactions(factions, count) {
  const first = factions.find(name => /^EMPIRE$/i.test(name)) || factions[0];
  const second = factions.find(name => /^REBEL$/i.test(name) && name !== first) || factions.find(name => name !== first) || first;
  const order = [first, second, ...factions.filter(name => name !== first && name !== second)];
  return Array.from({ length: count }, (_, index) => order[index % order.length]);
}

// The setup handed to the battle: one computer player per team slot, so every part of the battle knows every team from
// the start, its commander idle until switched on, and one
// more player after them that is you watching: it owns nothing and plays no team until you take one over in the
// battle. The battle runs on the page so the tools can reach every unit.
export function emptyBattleSetup({ mode, field, mapFile, factions, fog = false }) {
  const { teams, active, credits } = mode.ownMenu;
  const slots = slotFactions(factions, teams);
  const teamFactions = [...slots, slots[0]];
  const colors = [PALETTE[1], PALETTE[0], ...PALETTE.slice(2)];
  return {
    mode: field,
    mapFile,
    modes: [modeSetup(mode)],
    carrierFighters: true,
    credits,
    popCap: 0,
    fog,
    preBuilt: false,
    spaceWorker: false,
    teamFactions,
    players: teamFactions.map((_, index) => ({
      human: index === teams,
      team: index,
      color: index === teams ? '#7a7a7a' : colors[index % colors.length],
      difficulty: 'medium',
      auto: false
    })),
    emptyBattle: { teams, active, observer: teams }
  };
}

export async function openModeSetup({ mode, spaceMaps, landMaps, factions, cancel, start }) {
  if (!mode.battles.includes('space')) spaceMaps = [];
  if (!mode.battles.includes('land')) landMaps = [];
  if (!factions.length || (!spaceMaps.length && !landMaps.length)) return false;
  const saved = readSaved(mode);
  const mapsFor = field => (field === 'land' ? landMaps : spaceMaps);
  const state = {
    mode: saved.mode === 'land' && landMaps.length ? 'land' : spaceMaps.length ? 'space' : 'land',
    maps: { space: saved.maps?.space, land: saved.maps?.land },
    search: ''
  };
  for (const field of ['space', 'land'])
    if (!mapsFor(field).includes(state.maps[field])) state.maps[field] = mapsFor(field).find(name => /KUAT|TATOOINE/i.test(name)) || mapsFor(field)[0];

  const root = element('div');
  root.id = 'modeSetup';
  const panel = element('div', 'ms-panel');
  root.appendChild(panel);

  const head = element('div', 'ms-head');
  const title = element('div');
  title.append(element('h1', '', ownText(mode.name)), element('p', '', ownText(mode.description)));
  const modeSwitch = element('div', 'ms-seg');
  const modeButtons = ['space', 'land'].map(field => {
    const node = button('', field === 'space' ? ownText('Space battle') : ownText('Land battle'), () => {
      state.mode = field;
      state.search = '';
      search.value = '';
      playSound('GUI_Generic_Button_Select');
      refresh();
    });
    node.disabled = !mapsFor(field).length;
    modeSwitch.appendChild(node);
    return { field, node };
  });
  head.append(title, modeSwitch);

  const body = element('div', 'ms-body');
  const mapColumn = element('div', 'ms-col');
  const search = element('input', 'ms-input');
  search.placeholder = ownText('Search maps');
  search.oninput = () => {
    state.search = search.value.trim().toLowerCase();
    fillMaps();
  };
  const mapList = element('div', 'ms-maps ms-scroll');
  mapColumn.append(element('h2', 'ms-h2', ownText('Battlefield')), search, mapList);

  const detailColumn = element('div', 'ms-col ms-scroll');
  const preview = element('div', 'ms-preview ms-preview-large');
  const previewBox = element('div', 'ms-preview-box');
  const previewText = element('div', 'ms-preview-text');
  preview.append(previewBox, previewText);
  const about = element('div', 'ms-about');
  for (const line of mode.ownMenu.lines)
    about.appendChild(element('p', '', line));
  detailColumn.append(preview, about);
  body.append(mapColumn, detailColumn);

  const foot = element('div', 'ms-foot');
  const back = button('ms-wide', ownText('Back'), () => {
    remember();
    close();
    cancel?.();
  });
  const go = button('ms-wide', ownText('Start ') + ownText(mode.name), () => {
    const mapFile = state.maps[state.mode];
    if (!mapFile) return;
    remember();
    close();
    start(emptyBattleSetup({ mode, field: state.mode, mapFile, factions }));
  });
  foot.append(back, element('div', 'ms-note'), go);
  panel.append(head, body, foot);

  function remember() {
    save(mode, { mode: state.mode, maps: state.maps });
  }
  function close() {
    removeEventListener('keydown', onKey, true);
    root.remove();
  }
  function onKey(event) {
    if (event.code !== 'Escape' || event.target === search) return;
    event.stopPropagation();
    back.click();
  }

  function fillMaps() {
    mapList.textContent = '';
    const list = mapsFor(state.mode).filter(name => !state.search || mapTitle(name).toLowerCase().includes(state.search));
    for (const name of list) {
      const row = button('ms-map', '');
      row.classList.toggle('ms-on', name === state.maps[state.mode]);
      const players = mapHeader(name)?.players;
      row.append(element('span', '', mapTitle(name)), element('small', '', players ? ownText('{players} players', { players }) : ''));
      row.onclick = () => {
        state.maps[state.mode] = name;
        playSound('GUI_Generic_Button_Select');
        fillMaps();
        showPreview();
      };
      mapList.appendChild(row);
    }
    if (!list.length) mapList.appendChild(element('div', 'ms-label', ownText('No map matches.')));
    requestAnimationFrame(() => mapList.querySelector('.ms-on')?.scrollIntoView({ block: 'nearest' }));
  }

  let previewFor = '';
  function showPreview() {
    const name = state.maps[state.mode];
    previewText.textContent = '';
    previewText.append(
      element('div', 'ms-map-title', name ? mapTitle(name) : ownText('No map')),
      element('div', 'ms-label', state.mode === 'land' ? ownText('Land battlefield') : ownText('Space battlefield'))
    );
    if (previewFor === name) return;
    previewFor = name;
    previewBox.style.backgroundImage = '';
    if (name)
      loadMapPreview(name, { teams: 2, instant: true })
        .then(canvas => {
          if (canvas && previewFor === name) previewBox.style.backgroundImage = `url(${canvas.toDataURL()})`;
        })
        .catch(() => {});
  }

  function refresh() {
    for (const { field, node } of modeButtons) node.classList.toggle('ms-on', field === state.mode);
    fillMaps();
    showPreview();
  }

  refresh();
  document.body.appendChild(root);
  addEventListener('keydown', onKey, true);
  return true;
}
