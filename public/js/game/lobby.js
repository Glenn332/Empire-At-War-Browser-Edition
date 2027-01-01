import { db, factionColor, autoColors } from '../gamedata.js';
import { loadDialogs, openDialog } from './dialogs.js';
import { Menus } from './menus.js';
import { mapHeader, mapTitle, loadMapPreview } from '../ted.js';
import { startMarks } from './mapstarts.js';
import { PALETTE, ROWS, slotWindow, rowsOf } from './slotrows.js';
import { leaveTo } from '../leaveguard.js';
import { embeddedOn } from '../embedded.js';
import { watchGrounds } from './battlegrounds.js';
import { controlModes, frontModes, modeSetup, offeredModes } from './gamemodes.js';
import { limitsMaps, loadMapSizes, mapFits } from './mapsizes.js';
import { openSetupScreen } from './setupscreen.js';
import { DYNAMIC_SIZES, isDynamic, dynamicSize, resizeDynamic, liveMaps, seedBar, dockSeedBar } from './dynamicmap.js';
import { ownLine, ownText } from '../ownlabels.js';

const T = (id, fallback) => db.known(id) || ownText(fallback);

// Skirmish starting credits range: GameConstants Min_/Max_Skirmish_Credits, with the maximum never below 15,000.
export function skirmishCreditRange() {
  const lo = Math.max(0, db.constants?.num('Min_Skirmish_Credits', 2000) ?? 2000),
    hi = Math.max(15000, lo + 1000, db.constants?.num('Max_Skirmish_Credits', 15000) ?? 15000),
    step = [500, 1000, 2500, 5000, 10000, 25000, 50000, 100000].find(n => (hi - lo) / n <= 400) || 250000;
  return { lo, hi, step };
}
const POP_MAX = 10000,
  POP_STEP = 50,
  SETUP_KEY = 'swr-skirmish-setup';
const KINDS = ['you', 'closed', 'easy', 'medium', 'hard'];
const MAX_TEAMS = 10;
export const SPECTATOR_TEAM = -1;
// the lobby service tells the host when its game could not go on the public list (or is back on it)
export const listingNote = (ok, why) =>
  ok
    ? ownText('The game is on the game list again.')
    : why
      ? ownText('The game could not be put on the game list ({why}). Players can still join with the invite link or the join code.', { why: ownLine(why).replace(/\.$/, '') })
      : ownText('The game could not be put on the game list. Players can still join with the invite link or the join code.');

// (the modes behind a button of the main menu keep a setup of their own, by the name of the button)
const setupKey = menu => (menu ? `${SETUP_KEY} ${menu}` : SETUP_KEY);
const loadSetup = menu => {
  try {
    return JSON.parse(localStorage.getItem(setupKey(menu)) || 'null');
  } catch {
    return null;
  }
};
const saveSetup = (setup, menu) => {
  try {
    localStorage.setItem(setupKey(menu), JSON.stringify(setup));
  } catch {}
};

export const battlefrontLists = [
  { id: 'IDC_PLANETARY_PAIR_LIST', variant: 'orbital' },
  { id: 'IDC_STAGING_MAP_LIST', variant: 'land' },
  { id: 'IDC_PLANETARY_SPACE_LIST', variant: 'space' }
];

// Skirmish switches modes in place, so keep its full-height list for the other modes.
export const skirmishLists = battlefrontLists.map(list =>
  list.variant === 'land' ? { ...list, id: 'IDC_PLANETARY_LAND_LIST' } : list
);

export function battlefrontLayout(dialog, lists = battlefrontLists) {
  const list = dialog?.controls.find(control => control.id === 'IDC_STAGING_MAP_LIST');
  if (!list) return {};
  const height = Math.floor((list.h - 8) / 3);
  const controls = lists.map(({ id }, index) => ({
    ...list, id, y: list.y + index * (height + 4), h: height
  }));
  const replacement = controls.find(control => control.id === list.id);
  if (!replacement) return { extra: controls };
  return {
    adjust: control => control.id === list.id ? replacement : control,
    extra: controls.filter(control => control.id !== list.id)
  };
}

export function fillMapLists(dialog, lists, rows, selectedKey, choose) {
  const selected = rows.find(row => row.key === selectedKey);
  const pickers = new Map();
  const revealPair = row => {
    if (!row?.spaceMap) return;
    pickers.get('land')?.reveal('land:' + row.file);
    pickers.get('space')?.reveal('space:' + row.spaceMap);
  };
  let filling = true;
  for (const { id, variant } of lists) {
    const list = dialog.ctl(id);
    list.classList.toggle('battlefront-maps', lists.length > 1);
    const picker = dialog.list(id, rows.filter(row => row.variant === variant), row => {
      if (filling) return;
      revealPair(row);
      // Switching fronts keeps the other lists at their current scroll positions.
      for (const other of lists) {
        if (other.id !== id) dialog.ctl(other.id).querySelector('.sel')?.classList.remove('sel');
      }
      choose(row);
    });
    pickers.set(variant, picker);
    if (selected?.variant === variant) {
      picker.select(selected.key);
      list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    }
  }
  filling = false;
  revealPair(selected);
}

export async function openLobby({
  maps,
  landMaps = [],
  customMaps = { space: [], land: [] },
  factions,
  init,
  start,
  audio,
  cancel = null,
  // the button of the main menu whose modes are offered, and which of them comes first
  menu = '',
  first = null,
  // starts the battle with what the screen would offer, and shows the screen only if that is not possible
  atOnce = false
}) {
  const dialogId = 'IDD_SKIRMISH_STAGING_DIALOG';
  const layout = battlefrontLayout((await loadDialogs())?.dialogs.get(dialogId), skirmishLists);
  const dlg = await openDialog(dialogId, { modal: false, ...layout });
  if (!dlg) return false;
  if (atOnce) dlg.veil.style.display = 'none';
  const saved = (!atOnce && loadSetup(menu)) || {};
  const dynamic = maps.filter(isDynamic),
    official = { space: maps.filter(m => !isDynamic(m)), land: landMaps };
  const listFor = (custom, mode) =>
    mode === 'space' ? liveMaps([...(custom ? customMaps.space : official.space), ...dynamic]) : (custom ? customMaps : official)[mode];
  const officialPairs = planetaryPairs(official, customMaps);
  const customPairs = planetaryPairs(customMaps, official);
  const onlyCustom = mode => !official[mode].length && !!customMaps[mode].length;
  const st = {
    preBuilt: typeof saved.preBuilt === 'boolean' ? saved.preBuilt : true,
    mode: 'space',
    custom: onlyCustom('space'),
    mapFile: init.mapFile,
    teamFactions: init.teamFactions.map((f, i) => (factions.includes(saved.teamFactions?.[i]) ? saved.teamFactions[i] : f)),
    credits: Number.isFinite(saved.credits) ? saved.credits : init.credits,
    popCap: Number.isFinite(saved.popCap) ? saved.popCap : init.popCap,
    fog: typeof saved.fog === 'boolean' ? saved.fog : init.fog,
    kind: 'space',
    variant: 'space',
    modes: Array.isArray(saved.modes) ? saved.modes : [],
    rules: saved.rules,
    control: saved.control
  };
  const lastMap = { space: init.mapFile, land: landMaps.find(m => /TATOOINE/i.test(m)) || landMaps[0] };
  const orbital = () => st.kind === 'orbitalRTS' || (st.kind === 'battlefront' && st.variant === 'orbital');
  const mapsOf = () => listFor(st.custom, st.mode);
  const lastKey = () => (st.custom ? 'custom ' : '') + st.mode;
  if (
    (saved.mode === 'space' || saved.mode === 'land') &&
    listFor(!!saved.custom || onlyCustom(saved.mode), saved.mode).includes(saved.mapFile)
  ) {
    st.mode = saved.mode;
    st.kind = ['battlefront', 'orbitalRTS'].includes(saved.kind) ? saved.kind : st.mode;
    st.variant = saved.variant || st.mode;
    st.custom = !!saved.custom || onlyCustom(saved.mode);
    lastMap[lastKey()] = saved.mapFile;
  }
  const savedSlots =
    Array.isArray(saved.slots) &&
    saved.slots.filter(s => s?.kind === 'you').length === 1 &&
    saved.slots.every(
      s =>
        KINDS.includes(s?.kind) &&
        Number.isInteger(s.team) &&
        (s.team >= 0 || (s.kind === 'you' && s.team === SPECTATOR_TEAM)) &&
        s.team < MAX_TEAMS
    )
      ? saved.slots
      : null;
  const slots = [];
  for (let i = 0; i < Math.max(rowsOf(dlg) || ROWS, savedSlots?.length ?? init.players.length); i++) {
    const p = init.players[i],
      s = savedSlots?.[i];
    slots.push(
      s
        ? { kind: s.kind, team: s.team, color: typeof s.color === 'string' ? s.color : PALETTE[i % PALETTE.length], auto: s.auto !== false }
        : p && !savedSlots
          ? { kind: p.human ? 'you' : p.difficulty, team: p.team, color: p.color, auto: p.auto !== false }
          : { kind: 'closed', team: i % 2, color: PALETTE[i % PALETTE.length], auto: true }
    );
  }
  for (let t = 0; t < MAX_TEAMS; t++) if (!factions.includes(st.teamFactions[t])) st.teamFactions[t] = factions[t % factions.length];
  const fLabel = f => T(db.faction(f).str('Text_ID'), f);
  let note = null;
  const playing = s => s.kind !== 'closed' && s.team !== SPECTATOR_TEAM;
  const teamsUsed = () => [...new Set(slots.filter(playing).map(s => s.team))].sort((a, b) => a - b);
  const mapOpts = () => ({ teams: Math.max(2, teamsUsed().length) });
  const viewKey = m => (isDynamic(m) ? `${m}|${mapOpts().teams}` : m);

  dlg.setText('IDC_SCENARIO_DESCRIPTION_TEXT_BOX', '');
  const type = dlg.def.controls.find(c => c.id === 'IDC_GAME_TYPE_LIST'),
    mapList = dlg.def.controls.find(c => c.id === 'IDC_STAGING_MAP_LIST');
  if (type && mapList) {
    const resize = (box, w0, h0, w1, h1) => {
      box.style.width = w1 + 'px';
      box.style.height = h1 + 'px';
      box.style.overflow = 'hidden';
      for (const part of box.children) {
        const x = parseFloat(part.style.left),
          y = parseFloat(part.style.top),
          w = parseFloat(part.style.width),
          h = parseFloat(part.style.height);
        if (x > w0 / 2) part.style.left = x - (w0 - w1) + 'px';
        else if (w > w0 / 2) part.style.width = w - (w0 - w1) + 'px';
        if (y > h0 / 2) part.style.top = y - (h0 - h1) + 'px';
        else if (h > h0 / 2) part.style.height = h - (h0 - h1) + 'px';
      }
    };
    resize(dlg.ctl('IDC_GAME_TYPE_LIST'), type.w, type.h, mapList.w, Math.min(type.h, mapList.y - 4 - type.y));
    for (const id of ['IDC_SELECT_OFFICIAL_MAPS', 'IDC_SELECT_CUSTOM_MAPS']) {
      const c = dlg.def.controls.find(x => x.id === id);
      if (c && c.x + c.w > mapList.x - 8) dlg.ctl(id).style.width = mapList.x - 8 - c.x + 'px';
    }
  }
  const previews = new Map();
  const starts = startMarks(dlg, team => `${T('TEXT_MP_TEAM_NUMBER', 'Team')} ${team + 1}`);
  const markStarts = () => {
    const m = st.mapFile,
      used = teamsUsed();
    return starts.show(m, viewKey(m), mapOpts(), team => st.teamFactions[isDynamic(m) ? (used[team] ?? team) : team]);
  };
  const preview = async m => {
    const key = viewKey(m);
    seeds.update();
    if (!previews.has(key))
      previews.set(
        key,
        loadMapPreview(m, mapOpts())
          .then(cv => (cv ? cv.toDataURL() : ''))
          .catch(e => (console.warn('map preview', e), ''))
      );
    const url = await previews.get(key);
    if (viewKey(st.mapFile) === key) {
      dlg.setImage('IDC_IMAGE', url);
      markStarts();
    }
  };
  let shown = null;
  const freshPreview = () => {
    if (st.mapFile && shown !== viewKey(st.mapFile)) {
      shown = viewKey(st.mapFile);
      preview(st.mapFile);
    }
  };
  const seeds = seedBar({
    get: () => st.mapFile,
    set: next => {
      st.mapFile = lastMap[lastKey()] = next;
      fillMaps();
    },
    sound: () => audio?.play?.('GUI_Button_Press_2_SFX'),
    compact: true
  });
  dockSeedBar(dlg, seeds);
  const forceDynamic = () => {
    if (st.mode !== 'space' || teamsUsed().length <= 2 || isDynamic(st.mapFile)) return false;
    st.mapFile = lastMap[lastKey()] = mapsOf().find(isDynamic) || resizeDynamic('medium');
    if (note) note.textContent = ownText('Battles with more than two teams are played on a Dynamic Map.');
    return true;
  };
  // the maps on the lists now, and what chooses one of them
  let offered = [],
    pick = null;
  // the land maps the chosen mode fights over in space as it is set now, or null
  let groundMaps = null,
    stopWatching = () => {};
  const fillMaps = () => {
    const officialAvailable = st.kind === 'orbitalRTS' ? officialPairs.size :
      st.kind === 'battlefront' ? official.land.length || official.space.length : official[st.mode].length;
    if (st.kind === 'orbitalRTS' && !customPairs.size) st.custom = false;
    dlg.enable('IDC_SELECT_CUSTOM_MAPS', st.kind !== 'orbitalRTS' || !!customPairs.size);
    if (!officialAvailable) st.custom = true;
    dlg.enable('IDC_SELECT_OFFICIAL_MAPS', !!officialAvailable);
    const split = st.kind === 'battlefront',
      room = split ? controlling() : null;
    dlg.show('IDC_STAGING_MAP_LIST', !split);
    for (const { id } of skirmishLists) dlg.show(id, split);
    const rows = skirmishMapRows(st.kind, {
      land: listFor(st.custom, 'land'),
      space: (split && groundMaps) || listFor(st.custom, 'space').filter(map => mapFits(map, room))
    }, st.custom ? customPairs : officialPairs, split ? controlling()?.battles : undefined);
    const choose = row => {
      st.mode = row.mode;
      st.variant = row.variant;
      st.spaceMap = row.spaceMap;
      st.mapFile = lastMap[lastKey()] = row.file;
    };
    const selected = rows.find(row => row.variant === st.variant && row.file === lastMap[lastKey()]) ||
      rows.find(row => row.variant === st.variant) || rows[0];
    if (selected) choose(selected);
    else st.mapFile = null;
    forceDynamic();
    if (!st.mapFile) {
      starts.clear();
      dlg.setImage('IDC_IMAGE', '');
    }
    const lists = split ? skirmishLists : [{ id: 'IDC_STAGING_MAP_LIST', variant: st.variant }];
    offered = rows;
    pick = row => {
      const changedMode = st.mode !== row.mode;
      choose(row);
      if (changedMode) refresh();
      if (forceDynamic()) {
        queueMicrotask(fillMaps);
        return;
      }
      if (note && !isDynamic(row.file)) note.textContent = '';
      freshPreview();
    };
    fillMapLists(dlg, lists, rows, st.variant + ':' + st.mapFile, pick);
    shown = null;
    freshPreview();
  };
  const kinds = menu ? [] : [{ key: 'space', label: T('TEXT_GAME_TYPE_TEAM_SPACE', 'Space') }];
  if (!menu && (landMaps.length || customMaps.land.length)) kinds.push({ key: 'land', label: T('TEXT_GAME_TYPE_TEAM_LAND', 'Land') });
  // every mode fought as one of the units has a row, and so has every mode on two fronts
  const controlled = await controlModes(menu).catch(() => []);
  if (controlled.some(limitsMaps)) await loadMapSizes([...official.space, ...customMaps.space]);
  for (const mode of controlled) kinds.push({ key: 'battlefront', label: ownText(mode.name), rules: mode.id });
  if (menu && controlled.length) {
    if (st.kind !== 'battlefront') st.variant = 'orbital';
    st.kind = 'battlefront';
    st.control = first || st.control;
  }
  if (!controlled.length && st.kind === 'battlefront') st.kind = st.variant = st.mode;
  const paired = !menu && (officialPairs.size || customPairs.size) ? await frontModes().catch(() => []) : [];
  for (const mode of paired) kinds.push({ key: 'orbitalRTS', label: ownText(mode.name), rules: mode.id });
  if (!paired.length && st.kind === 'orbitalRTS') st.kind = st.variant = st.mode;
  st.rules = (paired.find(mode => mode.id === st.rules) || paired[0])?.id;
  const controlling = () => controlled.find(mode => mode.id === st.control) || controlled[0];
  st.control = controlling()?.id;
  if (controlled.some(mode => mode.ground))
    stopWatching = watchGrounds(() => (st.kind === 'battlefront' ? controlling() : null), maps => {
      groundMaps = maps;
      fillMaps();
    });
  const kindRow = row => (row.rules ? row.key + ':' + row.rules : row.key);
  dlg
    .list('IDC_GAME_TYPE_LIST', kinds.map(row => ({ ...row, key: kindRow(row), kind: row.key })), row => {
      const chosen = row.kind === 'battlefront' ? 'control' : 'rules',
        other = !!row.rules && st[chosen] !== row.rules;
      if (row.rules) st[chosen] = row.rules;
      if (st.kind !== row.kind || (other && chosen === 'control')) {
        st.kind = row.kind;
        st.variant = row.kind === 'orbitalRTS' || row.kind === 'battlefront' ? 'orbital' : row.kind;
        st.mode = st.variant === 'space' ? 'space' : 'land';
        fillMaps();
        refresh();
      }
    })
    .select(kindRow({ key: st.kind, rules: { orbitalRTS: st.rules, battlefront: st.control }[st.kind] }));
  const showCustom = on => {
    if (st.custom !== on) {
      st.custom = on;
      fillMaps();
    }
  };
  dlg.on('IDC_SELECT_OFFICIAL_MAPS', () => showCustom(false));
  dlg.on('IDC_SELECT_CUSTOM_MAPS', () => showCustom(true));

  const who = [
    ['closed', T('TEXT_NO_PLAYER', 'Closed')],
    ['easy', T('TEXT_EASY_AI_PLAYER', 'Easy AI')],
    ['medium', T('TEXT_MEDIUM_AI_PLAYER', 'Medium AI')],
    ['hard', T('TEXT_HARD_AI_PLAYER', 'Hard AI')]
  ];
  const colours = (r, s) => {
    const own = factionColor(st.teamFactions[s.team]);
    const list = [...new Set([own, ...PALETTE].filter(Boolean).map(c => c.toLowerCase()))];
    dlg.combo(
      `IDC_PLAYER_COLOR_${r}`,
      list.map(c => ({ value: c, label: c, color: c })),
      list.includes(String(s.color).toLowerCase()) ? String(s.color).toLowerCase() : list[0],
      v => {
        s.color = v;
        s.auto = false;
      }
    );
  };
  const row = r => {
    const s = slots[win.off + r];
    for (const k of ['NAME', 'FACTION', 'COLOR', 'TEAM']) dlg.show(`IDC_PLAYER_${k}_${r}`, !!s);
    if (!s) return;
    const watching = s.team === SPECTATOR_TEAM;
    const teamOptions = [
      ...(s.kind === 'you' ? [{ value: SPECTATOR_TEAM, label: T('TEXT_SPECTATOR', 'Spectator') }] : []),
      ...[...Array(st.mode === 'space' ? MAX_TEAMS : 2).keys()].map(t => ({ value: t, label: `${T('TEXT_MP_TEAM_NUMBER', 'Team')} ${t + 1}` }))
    ];
    if (s.kind === 'you') dlg.combo(`IDC_PLAYER_NAME_${r}`, [{ value: 'you', label: T('TEXT_PLAYER', 'Player') }], 'you', () => {});
    else
      dlg.combo(
        `IDC_PLAYER_NAME_${r}`,
        who.map(([value, label]) => ({ value, label })),
        s.kind,
        v => {
          s.kind = v;
          refresh();
        }
      );
    if (!watching) {
      dlg.combo(
        `IDC_PLAYER_FACTION_${r}`,
        factions.map(f => ({ value: f, label: fLabel(f) })),
        st.teamFactions[s.team],
        v => {
          st.teamFactions[s.team] = v;
          refresh();
        }
      );
      colours(r, s);
    }
    dlg.combo(`IDC_PLAYER_TEAM_${r}`, teamOptions, s.team, v => {
      s.team = +v;
      refresh();
    });
    const open = s.kind !== 'closed';
    dlg.enable(`IDC_PLAYER_NAME_${r}`, true);
    for (const k of ['FACTION', 'COLOR', 'TEAM']) dlg.enable(`IDC_PLAYER_${k}_${r}`, open);
    for (const k of ['FACTION', 'COLOR']) dlg.show(`IDC_PLAYER_${k}_${r}`, !watching);
  };
  const rows = () => {
    for (let r = 0; r < win.rows; r++) row(r);
  };
  const refresh = () => {
    if (st.mode !== 'space') for (const s of slots) if (s.team !== SPECTATOR_TEAM) s.team = Math.max(0, Math.min(1, s.team));
    autoColors(
      slots.filter(playing),
      st.teamFactions,
      PALETTE
    );
    rows();
    win.update();
    if (forceDynamic()) fillMaps();
    else if (isDynamic(st.mapFile)) freshPreview();
    markStarts();
  };
  const win = slotWindow(dlg, {
    count: () => slots.length,
    draw: rows,
    like: 'IDC_SELECT_OPTIONS',
    add: () => {
      const i = slots.length;
      slots.push({ kind: 'closed', team: i % 2, color: PALETTE[i % PALETTE.length], auto: true });
      refresh();
    }
  });
  fillMaps();
  refresh();

  const menus = new Menus({
    over: true,
    paused: false,
    audio,
    message: text => {
      note.textContent = text;
    }
  });
  note = document.createElement('div');
  note.className = 'dlg-txt';
  note.style.cssText = `position:absolute;left:${230 * dlg.kx}px;top:362px;width:${480 * dlg.kx}px;text-align:center;color:#ff6a5a;font-size:11px`;
  dlg.el.appendChild(note);
  const startBtn = dlg.def.controls.find(c => c.id === 'IDC_SKIRMISH_START_GAME_BUTTON'),
    opt = dlg.def.controls.find(c => c.id === 'IDC_SELECT_OPTIONS');
  menus.extra(
    dlg,
    'IDC_SELECT_OPTIONS',
    T('TEXT_BUTTON_LOAD_GAME', 'Load Game'),
    opt.x + opt.w + 12,
    opt.y,
    startBtn.x - opt.x - opt.w - 24,
    () => menus.load()
  );

  const remember = () =>
    saveSetup({
      kind: st.kind,
      variant: st.variant,
      mode: st.mode,
      custom: st.custom,
      mapFile: st.mapFile,
      preBuilt: st.preBuilt,
      credits: st.credits,
      popCap: st.popCap,
      fog: st.fog,
      modes: st.modes,
      rules: st.rules,
      control: st.control,
      teamFactions: st.teamFactions,
      slots: slots.map(({ kind, team, color, auto }) => ({ kind, team, color, auto }))
    }, menu);
  dlg.on('IDC_SELECT_OPTIONS', async () => {
    if (await advancedOptions(st)) remember();
  });
  const leave = () => {
    remember();
    if (cancel) {
      stopWatching();
      dlg.close();
      cancel();
    } else leaveTo('./');
  };
  dlg.on('IDC_CANCEL_BUTTON', leave);
  let begun = false;
  const begin = async () => {
    const spectate = slots.some(s => s.kind === 'you' && s.team === SPECTATOR_TEAM);
    const players = slots
      .filter(playing)
      .map(s =>
        s.kind === 'you'
          ? { human: true, team: s.team, color: s.color, auto: false }
          : { human: false, team: s.team, difficulty: s.kind, color: s.color, auto: false }
      );
    const used = [...new Set(players.map(p => p.team))].sort((a, b) => a - b);
    if (used.length < 2) {
      note.textContent = ownText('At least two teams need a player.');
      return;
    }
    if (forceDynamic()) {
      fillMaps();
      return;
    }
    if (!st.mapFile || (orbital() && !st.spaceMap)) return;
    if (spectate && st.kind === 'battlefront') {
      note.textContent = ownText('Choose a team to play Battlefront.');
      return;
    }
    for (const p of players) p.team = used.indexOf(p.team);
    begun = true;
    if (!atOnce) remember();
    const modes = await chosenModes(st);
    stopWatching();
    dlg.close();
    start({
      ...(modes.length ? { modes } : {}),
      mode: st.mode,
      ...(st.kind === 'battlefront' ? { controlRules: st.control } : {}),
      ...(st.kind === 'battlefront' ? (st.mode === 'land' ? { shooter: true } : { spaceShooter: true }) : {}),
      ...(orbital() ? { orbital: true, spaceMap: st.spaceMap, orbitalRTS: st.kind === 'orbitalRTS', ...(st.kind === 'orbitalRTS' ? { frontRules: st.rules } : {}) } : {}),
      preBuilt: st.preBuilt,
      mapFile: st.mapFile,
      credits: st.credits,
      popCap: st.popCap,
      fog: st.fog,
      teamFactions: used.map(t => st.teamFactions[t]),
      players,
      ...(spectate ? { spectate: true } : {})
    });
  };
  dlg.on('IDC_SKIRMISH_START_GAME_BUTTON', begin);
  if (atOnce) {
    await begin();
    if (!begun) dlg.veil.style.display = '';
    atOnce = false;
  }
  // a mode with a setup screen of its own draws it over this one
  if (menu && !begun)
    await openSetupScreen(st.control, {
      dialog: dlg,
      isHost: true,
      isShared: false,
      isReady: () => false,
      problem: () => note.textContent,
      maps: () => offered,
      map: () => st.mapFile,
      chooseMap: row => {
        pick(row);
        fillMaps();
      },
      factions: factions.map(name => ({ name, label: fLabel(name) })),
      seats: () => slots.map(({ kind, team }) => ({ kind, team, faction: st.teamFactions[team], isYou: kind === 'you', canChange: true })),
      changeSeat: (index, what, value) => {
        const slot = slots[index];
        if (what === 'kind' && slot.kind !== 'you' && value !== 'you' && KINDS.includes(value)) slot.kind = value;
        else if (what === 'team' && value < (st.mode === 'space' ? MAX_TEAMS : 2) && (value >= 0 || slot.kind === 'you')) slot.team = value;
        else if (what === 'faction' && slot.team >= 0) st.teamFactions[slot.team] = value;
        refresh();
      },
      changed: () => {},
      start: begin,
      leave
    });
  return true;
}

// A Planetary skirmish requires both tactical maps for the same planet.
export function planetaryPairs(catalog, other) {
  const planet = file => mapHeader(file)?.planet?.trim().toUpperCase();
  const orbits = new Map();
  for (const file of [...catalog.space, ...other.space]) {
    const name = planet(file);
    if (name && !orbits.has(name)) orbits.set(name, file);
  }
  const pairs = new Map();
  for (const surface of catalog.land) {
    const orbit = orbits.get(planet(surface));
    if (orbit) pairs.set(surface, orbit);
  }
  return pairs;
}

export function skirmishMapRows(kind, catalog, pairs, battles = ['land', 'space']) {
  // Battlefront on two fronts follows the rules of Planetary, so it needs that mod too.
  const battlefront = [...(embeddedOn('planetary') && battles.length > 1 ? ['orbital'] : []), ...['land', 'space'].filter(battle => battles.includes(battle))];
  const variants = kind === 'battlefront' ? battlefront : [kind === 'orbitalRTS' ? 'orbital' : kind];
  return variants.flatMap(variant => {
    const mode = variant === 'orbital' ? 'land' : variant;
    const files = variant === 'orbital' ? [...pairs.keys()] : catalog[mode];
    const note = kind === 'battlefront' ? { land: ownText('Land'), space: ownText('Space'), orbital: ownText('Planetary') }[variant] : '';
    return files.map(file => {
      const name = mapTitle(file);
      const players = mapHeader(file)?.players;
      const label = (players ? '(' + players + ') ' : '') + name;
      const spaceMap = variant === 'orbital' ? pairs.get(file) : undefined;
      return { key: variant + ':' + file, file, name, label, note, variant, mode, spaceMap };
    }).sort((first, second) =>
      isDynamic(second.file) - isDynamic(first.file) ||
      (isDynamic(first.file)
        ? DYNAMIC_SIZES.indexOf(dynamicSize(first.file)) - DYNAMIC_SIZES.indexOf(dynamicSize(second.file))
        : first.name.localeCompare(second.name))
    );
  });
}

// The mods' own game modes a setup can be fought with. They change the RTS battle; Battlefront and Planetary have rules
// of their own.
async function scriptedModes(st) {
  if (st.kind === 'battlefront' || st.kind === 'orbitalRTS') return [];
  return (await offeredModes().catch(() => [])).filter(mode => mode.script && !mode.fronts && !mode.control && !mode.ownMenu && mode.battles.includes(st.mode));
}
const chosenModes = async st => (await scriptedModes(st)).filter(mode => st.modes?.includes(mode.id)).map(modeSetup);

export async function advancedOptions(st, { multiplayer = false } = {}) {
  const dlg = await openDialog('IDD_INTERNET_STAGING_DIALOG_ADVANCED_SKIRMISH_OPTIONS');
  if (!dlg) return;
  const was = { ...st };
  const { lo: LO, hi: HI, step: STEP } = skirmishCreditRange(),
    toV = c => Math.min(1, Math.max(0, (c - LO) / (HI - LO))),
    toC = v => Math.min(HI, Math.max(LO, LO + Math.round((v * (HI - LO)) / STEP) * STEP));
  st.credits = toC(toV(st.credits));
  const show = () => {
    dlg.slider('IDC_SKIRMISH_CREDITS_SLIDER', toV(st.credits), v => {
      st.credits = toC(v);
      dlg.setText('IDC_SKIRMISH_CREDITS_VALUE', st.credits.toLocaleString());
    });
    dlg.setText('IDC_SKIRMISH_CREDITS_VALUE', st.credits.toLocaleString());
    fog.classList.toggle('on', !!st.fog);
    dlg.slider(
      'IDC_POP_CAP_SLIDER',
      Math.min(POP_MAX, st.popCap) / POP_MAX,
      v => {
        st.popCap = Math.round((v * POP_MAX) / POP_STEP) * POP_STEP;
        popText();
      },
      POP_MAX / POP_STEP + 1
    );
    popText();
  };
  for (const id of ['IDC_ALLOW_HEROES', 'IDC_ALLOW_STARTING_UNIT_PURCHASE', 'IDC_ALLOW_SUPER_WEAPONS']) dlg.enable(id, false);
  dlg.check('IDC_PRE_BUILT_BASE', st.preBuilt, v => {
    st.preBuilt = v;
  });
  dlg.check('IDC_ALLOW_HEROES', true, () => {});
  dlg.setText('IDC_WIN_CONDITION_TEXT', T('TEXT_POP_CAP', 'Unit Max'));
  const box = id => {
    const s = dlg.ctl(id)?.style;
    return s && { x: parseFloat(s.left), y: parseFloat(s.top), h: parseFloat(s.height) };
  };
  const combo = box('IDC_WIN_CONDITION_COMBO'),
    credits = box('IDC_SKIRMISH_CREDITS_SLIDER'),
    creditsText = box('IDC_SKIRMISH_CREDITS_VALUE');
  if (combo && credits && creditsText) {
    const y = combo.y + (combo.h - credits.h) / 2;
    dlg.show('IDC_WIN_CONDITION_COMBO', false);
    dlg.clone('IDC_SKIRMISH_CREDITS_SLIDER', 'IDC_POP_CAP_SLIDER', combo.x, y);
    dlg.clone('IDC_SKIRMISH_CREDITS_VALUE', 'IDC_POP_CAP_VALUE', creditsText.x, y + creditsText.y - credits.y);
  }
  const popText = () => dlg.setText('IDC_POP_CAP_VALUE', st.popCap ? st.popCap.toLocaleString() : T('TEXT_DEFAULT', 'Default'));
  const like = dlg.def.controls.find(c => c.id === 'IDC_ALLOW_HEROES');
  const fog = dlg.ctl('IDC_ALLOW_HEROES').cloneNode(true);
  fog.classList.remove('off', 'on');
  fog.style.left = like.x + 300 * dlg.kx + 'px';
  fog.style.width = 220 * dlg.kx + 'px';
  fog.lastChild.textContent = ownText('Fog of War');
  fog.onclick = () => {
    st.fog = !st.fog;
    fog.classList.toggle('on', st.fog);
  };
  dlg.el.appendChild(fog);
  const gun = fog.cloneNode(true);
  gun.style.top = parseFloat(fog.style.top || like.y) + 30 + 'px';
  gun.lastChild.textContent = ownText('Battlefront mode');
  gun.classList.toggle('on', !!st.shooter);
  // multiplayer: the host may keep the game listed and open while the battle runs
  const hot = multiplayer ? fog.cloneNode(true) : null;
  const showHot = () => {
    if (!hot) return;
    hot.classList.toggle('on', !!st.hotjoin);
  };
  gun.onclick = () => {
    st.shooter = !st.shooter;
    gun.classList.toggle('on', st.shooter);
    showHot();
  };
  if (multiplayer && st.type === 'planetary') {
    gun.lastChild.textContent = ownText('Battlefront');
    gun.onclick = null;
    gun.style.pointerEvents = 'none';
  }
  if (!embeddedOn('battlefront') && st.type !== 'planetary') st.shooter = false;
  else if (multiplayer && st.type !== 'planetaryRTS') dlg.el.appendChild(gun);
  if (hot) {
    hot.style.top = parseFloat(gun.style.top) + 30 + 'px';
    hot.lastChild.textContent = ownText('Hot join');
    hot.title = ownText('Keep the game listed during the battle: players take the open slots and load straight into it');
    hot.onclick = () => {
      st.hotjoin = !st.hotjoin;
      showHot();
    };
    if (st.type !== 'planetaryRTS') dlg.el.appendChild(hot);
    showHot();
  }
  // multiplayer: the host may let every player use the console cheats
  const cheats = multiplayer ? fog.cloneNode(true) : null;
  if (cheats) {
    cheats.style.top = parseFloat(hot.style.top) + 30 + 'px';
    cheats.lastChild.textContent = ownText('Cheats');
    cheats.title = ownText('Every player may use the console cheats (` opens the console, "cheats" lists them)');
    cheats.classList.toggle('on', !!st.cheats);
    cheats.onclick = () => {
      st.cheats = !st.cheats;
      cheats.classList.toggle('on', st.cheats);
    };
    dlg.el.appendChild(cheats);
  }
  // the game modes mods add with a script of their own
  const chosen = new Set(st.modes || []);
  let below = parseFloat(fog.style.top);
  const modeRows = [],
    scripted = multiplayer ? [] : await scriptedModes(st),
    pitch = Math.min(30, 90 / scripted.length);
  for (const mode of scripted) {
    const row = fog.cloneNode(true);
    row.style.top = (below += pitch) + 'px';
    row.lastChild.textContent = ownText(mode.name);
    row.title = ownText(mode.description);
    row.classList.toggle('on', chosen.has(mode.id));
    row.onclick = () => {
      if (!chosen.delete(mode.id)) chosen.add(mode.id);
      row.classList.toggle('on', chosen.has(mode.id));
      st.modes = [...chosen];
    };
    modeRows.push(row);
    dlg.el.appendChild(row);
  }
  show();
  return new Promise(done => {
    dlg.on('IDC_BUTTON_ACCEPT', () => {
      dlg.close();
      done(true);
    });
    dlg.on('IDC_CANCEL_BUTTON', () => {
      Object.assign(st, was);
      dlg.close();
      done(false);
    });
    dlg.on('IDC_DEFAULTS_BUTTON', () => {
      st.credits = toC(toV(6000));
      st.popCap = 0;
      st.fog = true;
      st.shooter = st.type === 'planetary';
      st.hotjoin = false;
      st.cheats = false;
      gun.classList.toggle('on', st.shooter);
      chosen.clear();
      st.modes = [];
      for (const row of modeRows) row.classList.remove('on');
      cheats?.classList.toggle('on', false);
      showHot();
      show();
    });
  });
}
