// The sandbox setup screen: pick a space or land battlefield, then start an empty battle. Teams are added, removed and
// taken over inside the battle (game/sandbox.js runs the battle tools).
import { mapTitle, mapHeader, loadMapPreview } from '../ted.js';
import { PALETTE } from './slotrows.js';

const STORAGE_KEY = 'swr-sandbox-setup';
// The battle is made with this many team slots so every part of it knows every team from the start; the sandbox
// switches them on and off. Two are on when the battle starts.
export const SANDBOX_TEAM_SLOTS = 6;
export const SANDBOX_START_TEAMS = 2;

const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (className, text, onClick) => {
  const node = element('button', 'sb-btn ' + (className || ''), text);
  node.type = 'button';
  node.onclick = onClick;
  return node;
};
const readSaved = () => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') || {};
  } catch {
    return {};
  }
};
const save = value => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {}
};
const playSound = name => window.game?.audio?.play(name);

// The factions of the team slots: Empire and Rebellion first when the game has them, then every other playable
// faction, round again until the slots are full.
function slotFactions(factions) {
  const first = factions.find(name => /^EMPIRE$/i.test(name)) || factions[0];
  const second = factions.find(name => /^REBEL$/i.test(name) && name !== first) || factions.find(name => name !== first) || first;
  const order = [first, second, ...factions.filter(name => name !== first && name !== second)];
  return Array.from({ length: SANDBOX_TEAM_SLOTS }, (_, index) => order[index % order.length]);
}

// The setup handed to the battle: one computer player per team slot, its commander idle until switched on, and one
// more player after them that is you watching: it owns nothing and plays no team until you take one over in the
// battle. The battle runs on the page so the tools can reach every unit.
export function sandboxSetup({ mode, mapFile, factions, fog = false, carrierFighters = true }) {
  const slots = slotFactions(factions);
  const teamFactions = [...slots, slots[0]];
  const colors = [PALETTE[1], PALETTE[0], ...PALETTE.slice(2)];
  return {
    mode,
    mapFile,
    carrierFighters: mode !== 'space' || carrierFighters !== false,
    credits: 10000,
    popCap: 0,
    fog,
    preBuilt: false,
    spaceWorker: false,
    teamFactions,
    players: teamFactions.map((_, index) => ({
      human: index === SANDBOX_TEAM_SLOTS,
      team: index,
      color: index === SANDBOX_TEAM_SLOTS ? '#7a7a7a' : colors[index % colors.length],
      difficulty: 'medium',
      auto: false
    })),
    sandbox: { teams: SANDBOX_TEAM_SLOTS, active: SANDBOX_START_TEAMS, observer: SANDBOX_TEAM_SLOTS }
  };
}

export async function openSandbox({ spaceMaps, landMaps, factions, cancel, start }) {
  if (!factions.length || (!spaceMaps.length && !landMaps.length)) return false;
  const saved = readSaved();
  const mapsFor = mode => (mode === 'land' ? landMaps : spaceMaps);
  const state = {
    mode: saved.mode === 'land' && landMaps.length ? 'land' : spaceMaps.length ? 'space' : 'land',
    maps: { space: saved.maps?.space, land: saved.maps?.land },
    carrierFighters: saved.carrierFighters !== false,
    fog: false,
    search: ''
  };
  for (const mode of ['space', 'land'])
    if (!mapsFor(mode).includes(state.maps[mode])) state.maps[mode] = mapsFor(mode).find(name => /KUAT|TATOOINE/i.test(name)) || mapsFor(mode)[0];

  const root = element('div');
  root.id = 'sandboxSetup';
  const panel = element('div', 'sb-panel');
  root.appendChild(panel);

  const head = element('div', 'sb-head');
  const title = element('div');
  title.append(element('h1', '', 'Sandbox'), element('p', '', 'Place any unit, structure or prop for any team, tune their stats and watch them fight.'));
  const modeSwitch = element('div', 'sb-seg');
  const modeButtons = ['space', 'land'].map(mode => {
    const node = button('', mode === 'space' ? 'Space battle' : 'Land battle', () => {
      state.mode = mode;
      state.search = '';
      search.value = '';
      playSound('GUI_Generic_Button_Select');
      refresh();
    });
    node.disabled = !mapsFor(mode).length;
    modeSwitch.appendChild(node);
    return { mode, node };
  });
  head.append(title, modeSwitch);

  const body = element('div', 'sb-body');
  const mapColumn = element('div', 'sb-col');
  const search = element('input', 'sb-input');
  search.placeholder = 'Search maps';
  search.oninput = () => {
    state.search = search.value.trim().toLowerCase();
    fillMaps();
  };
  const mapList = element('div', 'sb-maps sb-scroll');
  mapColumn.append(element('h2', 'sb-h2', 'Battlefield'), search, mapList);

  const detailColumn = element('div', 'sb-col sb-scroll');
  const preview = element('div', 'sb-preview sb-preview-large');
  const previewBox = element('div', 'sb-preview-box');
  const previewText = element('div', 'sb-preview-text');
  preview.append(previewBox, previewText);
  const fog = element('label', 'sb-toggle');
  const fogBox = element('input');
  fogBox.type = 'checkbox';
  fogBox.onchange = () => {
    state.fog = fogBox.checked;
  };
  fog.append(fogBox, element('span', '', 'Fog of war'));
  const launches = element('label', 'sb-toggle');
  const launchBox = element('input');
  launchBox.type = 'checkbox';
  launchBox.checked = state.carrierFighters;
  launchBox.onchange = () => {
    state.carrierFighters = launchBox.checked;
  };
  launches.append(launchBox, element('span', '', 'Carriers launch fighters and bombers'));
  const about = element('div', 'sb-about');
  for (const line of [
    'The battle starts empty. Choose an era in Place units before adding each group.',
    'You watch until you take a team over with Play as in the Teams panel; add and remove teams there too.',
    'A team can field units of every faction. Its faction only sets what its computer commander builds.'
  ])
    about.appendChild(element('p', '', line));
  detailColumn.append(preview, element('h2', 'sb-h2', 'Options'), fog, launches, about);
  body.append(mapColumn, detailColumn);

  const foot = element('div', 'sb-foot');
  const back = button('sb-wide', 'Back', () => {
    remember();
    close();
    cancel?.();
  });
  const go = button('sb-wide', 'Start sandbox', () => {
    const mapFile = state.maps[state.mode];
    if (!mapFile) return;
    remember();
    close();
    start(sandboxSetup({ ...state, mapFile, factions }));
  });
  foot.append(back, element('div', 'sb-note'), go);
  panel.append(head, body, foot);

  function remember() {
    save({ mode: state.mode, maps: state.maps, carrierFighters: state.carrierFighters });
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
      const row = button('sb-map', '');
      row.classList.toggle('sb-on', name === state.maps[state.mode]);
      const players = mapHeader(name)?.players;
      row.append(element('span', '', mapTitle(name)), element('small', '', players ? `${players} players` : ''));
      row.onclick = () => {
        state.maps[state.mode] = name;
        playSound('GUI_Generic_Button_Select');
        fillMaps();
        showPreview();
      };
      mapList.appendChild(row);
    }
    if (!list.length) mapList.appendChild(element('div', 'sb-label', 'No map matches.'));
    requestAnimationFrame(() => mapList.querySelector('.sb-on')?.scrollIntoView({ block: 'nearest' }));
  }

  let previewFor = '';
  function showPreview() {
    const name = state.maps[state.mode];
    previewText.textContent = '';
    previewText.append(
      element('div', 'sb-map-title', name ? mapTitle(name) : 'No map'),
      element('div', 'sb-label', state.mode === 'land' ? 'Land battlefield' : 'Space battlefield')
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
    for (const { mode, node } of modeButtons) node.classList.toggle('sb-on', mode === state.mode);
    fogBox.checked = state.fog;
    launches.style.display = state.mode === 'space' ? '' : 'none';
    fillMaps();
    showPreview();
  }

  refresh();
  document.body.appendChild(root);
  addEventListener('keydown', onKey, true);
  return true;
}
