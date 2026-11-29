// The sandbox setup screen: pick a space or land battlefield and the teams, then start an empty battle where units of
// any faction can be placed for any team (game/sandbox.js runs the battle tools).
import { db } from '../gamedata.js';
import { mapTitle, mapHeader, loadMapPreview } from '../ted.js';
import { PALETTE } from './slotrows.js';

const STORAGE_KEY = 'swr-sandbox-setup';
export const SANDBOX_MAX_TEAMS = 6;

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
const factionLabel = name => db.t(db.faction(name)?.str('Text_ID')) || name;

// The setup handed to the battle: one player per team, the chosen one human, every other one a computer commander
// that stays idle until switched on in the battle. The battle runs on the page so the tools can reach every unit.
export function sandboxSetup({ mode, mapFile, teams, you = 0, fog = false }) {
  return {
    mode,
    mapFile,
    credits: 10000,
    popCap: 0,
    fog,
    preBuilt: false,
    spaceWorker: false,
    teamFactions: teams.map(team => team.faction),
    players: teams.map((team, index) => ({
      human: index === you,
      team: index,
      color: team.color,
      difficulty: 'medium',
      auto: false
    })),
    sandbox: { teams: teams.length }
  };
}

export function defaultSandboxTeams(factions) {
  const first = factions.find(name => /^EMPIRE$/i.test(name)) || factions[0];
  const second = factions.find(name => /^REBEL$/i.test(name) && name !== first) || factions.find(name => name !== first) || first;
  return [
    { faction: first, color: PALETTE[1] },
    { faction: second, color: PALETTE[0] }
  ];
}

export async function openSandbox({ spaceMaps, landMaps, factions, cancel, start }) {
  if (!factions.length || (!spaceMaps.length && !landMaps.length)) return false;
  const saved = readSaved();
  const mapsFor = mode => (mode === 'land' ? landMaps : spaceMaps);
  const state = {
    mode: saved.mode === 'land' && landMaps.length ? 'land' : spaceMaps.length ? 'space' : 'land',
    maps: { space: saved.maps?.space, land: saved.maps?.land },
    teams: Array.isArray(saved.teams) && saved.teams.length >= 2 ? saved.teams.filter(team => factions.includes(team.faction)) : [],
    you: saved.you | 0,
    fog: !!saved.fog,
    search: ''
  };
  if (state.teams.length < 2) state.teams = defaultSandboxTeams(factions);
  state.you = Math.min(state.you, state.teams.length - 1);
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

  const setupColumn = element('div', 'sb-col sb-scroll');
  const preview = element('div', 'sb-preview');
  const previewBox = element('div', 'sb-preview-box');
  const previewText = element('div', 'sb-preview-text');
  preview.append(previewBox, previewText);
  const teamsHead = element('div', 'sb-row');
  teamsHead.style.cssText = 'display:flex;justify-content:space-between;align-items:center';
  const addTeam = button('', 'Add team', () => {
    if (state.teams.length >= SANDBOX_MAX_TEAMS) return;
    const used = new Set(state.teams.map(team => team.color));
    state.teams.push({ faction: factions[state.teams.length % factions.length], color: PALETTE.find(color => !used.has(color)) || PALETTE[0] });
    fillTeams();
  });
  teamsHead.append(element('h2', 'sb-h2', 'Teams'), addTeam);
  const teamList = element('div', 'sb-teams');
  const teamNote = element('div', 'sb-label');
  teamNote.style.textTransform = 'none';
  teamNote.textContent =
    'A team can field units of every faction. Its faction only sets the command bar and what its computer commander builds when you switch that on.';
  const options = element('div');
  const fog = element('label', 'sb-toggle');
  const fogBox = element('input');
  fogBox.type = 'checkbox';
  fogBox.onchange = () => {
    state.fog = fogBox.checked;
  };
  fog.append(fogBox, element('span', '', 'Fog of war'));
  options.append(element('h2', 'sb-h2', 'Options'), fog);
  setupColumn.append(preview, teamsHead, teamList, teamNote, options);
  body.append(mapColumn, setupColumn);

  const foot = element('div', 'sb-foot');
  const note = element('div', 'sb-note');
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
    start(sandboxSetup({ mode: state.mode, mapFile, teams: state.teams, you: state.you, fog: state.fog }));
  });
  foot.append(back, note, go);
  panel.append(head, body, foot);

  function remember() {
    save({ mode: state.mode, maps: state.maps, teams: state.teams, you: state.you, fog: state.fog });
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

  function fillTeams() {
    teamList.textContent = '';
    state.teams.forEach((team, index) => {
      const row = element('div', 'sb-team');
      row.style.setProperty('--team', team.color);
      const swatch = element('div', 'sb-swatch');
      swatch.style.background = team.color;
      swatch.title = 'Change colour';
      swatch.onclick = () => {
        const used = new Set(state.teams.map(other => other.color));
        const start = PALETTE.indexOf(team.color);
        for (let step = 1; step <= PALETTE.length; step++) {
          const next = PALETTE[(start + step) % PALETTE.length];
          if (!used.has(next)) {
            team.color = next;
            break;
          }
        }
        fillTeams();
      };
      const faction = element('select', 'sb-select');
      for (const name of factions) {
        const option = element('option', '', factionLabel(name));
        option.value = name;
        faction.appendChild(option);
      }
      faction.value = team.faction;
      faction.onchange = () => {
        team.faction = faction.value;
      };
      const you = element('span', 'sb-you' + (index === state.you ? ' sb-on' : ''), index === state.you ? 'You' : 'Play as');
      you.onclick = () => {
        state.you = index;
        fillTeams();
      };
      const remove = button('sb-x sb-danger', '×', () => {
        state.teams.splice(index, 1);
        if (state.you >= state.teams.length || state.you === index) state.you = 0;
        else if (state.you > index) state.you--;
        fillTeams();
      });
      remove.disabled = state.teams.length <= 2;
      row.append(swatch, element('span', '', `Team ${index + 1}`), faction, you, remove);
      teamList.appendChild(row);
    });
    addTeam.disabled = state.teams.length >= SANDBOX_MAX_TEAMS;
  }

  function refresh() {
    for (const { mode, node } of modeButtons) node.classList.toggle('sb-on', mode === state.mode);
    fogBox.checked = state.fog;
    fillMaps();
    showPreview();
    fillTeams();
    note.textContent = 'The battle starts empty. Computer commanders stay off until you switch them on.';
  }

  refresh();
  document.body.appendChild(root);
  addEventListener('keydown', onKey, true);
  return true;
}
