import { db, factionColor, autoColors } from '../gamedata.js';
import { loadDialogs, openDialog } from './dialogs.js';
import { Menus } from './menus.js';
import { mapHeader, mapTitle, loadMapPreview } from '../ted.js';
import { startMarks } from './mapstarts.js';
import { PALETTE, ROWS, slotWindow, rowsOf } from './slotrows.js';
import { leaveTo } from '../leaveguard.js';
import { hostMenu } from './sfhost.js';
import { SF_MODES, sfModeKey, isSfMode, sfMapFilter, sfModeFog } from './sfmodes.js';
import { escapeLeaves, setTitle, sfAdvancedOptions, sfOptionGroups, sfOptionsIn, sfSetupOptions } from './sfoptions.js';
import { sfFactionsOf, sfPicks } from './sffactions.js';
import { hardcoreLabel } from './sfhardcore.js';
import { DYNAMIC_SIZES, isDynamic, dynamicSize, resizeDynamic, liveMaps, seedBar, dockSeedBar } from './dynamicmap.js';

const T = (id, fallback) => db.t(id) || fallback;

// Skirmish starting credits range: GameConstants Min_/Max_Skirmish_Credits, with the maximum never below 15,000.
export function skirmishCreditRange() {
  const lo = Math.max(0, db.constants?.num('Min_Skirmish_Credits', 2000) ?? 2000),
    hi = Math.max(15000, lo + 1000, db.constants?.num('Max_Skirmish_Credits', 15000) ?? 15000),
    step = [500, 1000, 2500, 5000, 10000, 25000, 50000, 100000].find(n => (hi - lo) / n <= 400) || 250000;
  return { lo, hi, step };
}
const POP_MAX = 10000,
  POP_STEP = 50,
  SETUP_KEY = 'swr-skirmish-setup',
  // (the Starfighter modes' own: Skirmish drops a setup with their game types and AI players)
  SF_SETUP_KEY = 'swr-sf-setup';
const KINDS = ['you', 'closed', 'easy', 'medium', 'hard'];
const MAX_TEAMS = 10;
export const SPECTATOR_TEAM = -1;
// the lobby service tells the host when its game could not go on the public list (or is back on it)
export const listingNote = (ok, why) =>
  ok
    ? 'The game is on the game list again.'
    : `The game could not be put on the game list${why ? ' (' + why.replace(/\.$/, '') + ')' : ''}. Players can still join with the invite link or the join code.`;

const loadSetup = sf => {
  try {
    return JSON.parse((sf && localStorage.getItem(SF_SETUP_KEY)) || localStorage.getItem(SETUP_KEY) || 'null');
  } catch {
    return null;
  }
};
const spaceBfPref = on => {
  globalThis.spaceBattlefront = on;
  try {
    localStorage.setItem('swr-space-battlefront', on ? '1' : '0');
  } catch {}
  const box = typeof document !== 'undefined' && document.getElementById('optSpaceBattlefront');
  if (box) box.checked = on;
};
export const loadSpaceBfPref = () => {
  if (typeof globalThis.spaceBattlefront === 'boolean') return globalThis.spaceBattlefront;
  try {
    const v = localStorage.getItem('swr-space-battlefront');
    if (v !== null) return v === '1';
  } catch {}
  return false;
};
const saveSetup = (setup, sf) => {
  try {
    localStorage.setItem(sf ? SF_SETUP_KEY : SETUP_KEY, JSON.stringify(setup));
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
  only = null
}) {
  // `only`: a Starfighter mode's key when Starfighter Command opens this screen for that mode; otherwise Skirmish's own
  // game types.
  const allowed = m => (only ? sfModeKey(m) === only : m === 'space' || m === 'land');
  const dialogId = 'IDD_SKIRMISH_STAGING_DIALOG';
  const layout = battlefrontLayout((await loadDialogs())?.dialogs.get(dialogId), skirmishLists);
  const dlg = await openDialog(dialogId, { modal: false, ...layout });
  if (!dlg) return false;
  if (only) {
    setTitle(dlg, `${SF_MODES[only].label} Setup`);
    escapeLeaves(dlg, 'IDC_CANCEL_BUTTON');
  }
  const saved = loadSetup(only) || {};
  const dynamic = maps.filter(isDynamic),
    official = { space: maps.filter(m => !isDynamic(m)), land: landMaps };
  const listFor = (custom, mode) =>
    mode === 'space' ? liveMaps([...(custom ? customMaps.space : official.space), ...dynamic]) : (custom ? customMaps : official)[mode];
  const officialPairs = planetaryPairs(official, customMaps);
  const customPairs = planetaryPairs(customMaps, official);
  const onlyCustom = mode => !official[mode].length && !!customMaps[mode].length;
  const st = {
    preBuilt: typeof saved.preBuilt === 'boolean' ? saved.preBuilt : true,
    mode: only || 'space',
    custom: onlyCustom('space'),
    mapFile: init.mapFile,
    teamFactions: init.teamFactions.map((f, i) => (factions.includes(saved.teamFactions?.[i]) ? saved.teamFactions[i] : f)),
    credits: Number.isFinite(saved.credits) ? saved.credits : init.credits,
    popCap: Number.isFinite(saved.popCap) ? saved.popCap : init.popCap,
    fog: typeof saved.fog === 'boolean' ? saved.fog : init.fog,
    kind: only || 'space',
    variant: only || 'space',
    spaceBattlefront: loadSpaceBfPref(),
    dsRole: saved.dsRole === 'defend' ? 'defend' : 'attack',
    ...sfOptionsIn(saved)
  };
  const mapKind = m => (m === 'land' ? 'land' : 'space');
  const lastMap = { space: init.mapFile, land: landMaps.find(m => /TATOOINE/i.test(m)) || landMaps[0] };
  // Each starfighter mode lists only the maps it fits (Fleet Battle needs a large one); sizes load in the background.
  const sfFit = sfMapFilter(() => {
    if (dlg.el.isConnected && isSfMode(st.mode)) fillMaps();
  });
  sfFit.preload([...official.space, ...customMaps.space, ...dynamic]);
  const orbital = () => st.kind === 'orbitalRTS' || (st.kind === 'battlefront' && st.variant === 'orbital');
  const mapsOf = () => (isSfMode(st.mode) ? sfFit(st.mode, listFor(st.custom, 'space'), st.dsVariant) : listFor(st.custom, mapKind(st.mode)));
  const lastKey = () => (st.custom ? 'custom ' : '') + mapKind(st.mode);
  if (
    allowed(saved.mode) &&
    listFor(!!saved.custom || onlyCustom(mapKind(saved.mode)), mapKind(saved.mode)).includes(saved.mapFile)
  ) {
    st.mode = only || saved.mode;
    st.kind = !only && ['battlefront', 'orbitalRTS'].includes(saved.kind) ? saved.kind : st.mode;
    st.variant = (!only && saved.variant) || st.mode;
    st.custom = !!saved.custom || onlyCustom(mapKind(saved.mode));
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
  // The factions to choose from in this mode, and each team's: the Starfighter modes offer only some.
  const offered = () => (isSfMode(st.mode) ? sfFactionsOf(factions) : factions);
  const picks = () => (isSfMode(st.mode) ? sfPicks(st.teamFactions, factions) : st.teamFactions);
  const fLabel = f => T(db.faction(f).str('Text_ID'), f);
  let note = null;
  const playing = s => s.kind !== 'closed' && s.team !== SPECTATOR_TEAM;
  const teamsUsed = () =>
    isSfMode(st.mode)
      ? [0, 1]
      : [...new Set(slots.filter(playing).map(s => s.team))].sort((a, b) => a - b);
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
    // (Humanity's Retaliation has the game types left of the maps, not above them: only kept clear of them there)
    const beside = type.x < mapList.x && type.y > mapList.y;
    if (beside) resize(dlg.ctl('IDC_GAME_TYPE_LIST'), type.w, type.h, Math.min(type.w, mapList.x - 6 - type.x), type.h);
    else resize(dlg.ctl('IDC_GAME_TYPE_LIST'), type.w, type.h, mapList.w, Math.min(type.h, mapList.y - 4 - type.y));
    for (const id of ['IDC_SELECT_OFFICIAL_MAPS', 'IDC_SELECT_CUSTOM_MAPS']) {
      const c = dlg.def.controls.find(x => x.id === id);
      if (c && c.x + c.w > mapList.x - 8) dlg.ctl(id).style.width = mapList.x - 8 - c.x + 'px';
    }
  }
  const previews = new Map();
  const starts = startMarks(dlg, team => `${T('TEXT_TEAM', 'Team')} ${team + 1}`);
  const markStarts = () => {
    const m = st.mapFile,
      used = teamsUsed();
    // A starfighter battle has two sides whatever the map was made for: no marker for a third team's start.
    return starts.show(m, viewKey(m), mapOpts(), team => (isSfMode(st.mode) && team > 1 ? null : picks()[isDynamic(m) ? (used[team] ?? team) : team]));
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
    if (note) note.textContent = 'Battles with more than two teams are played on a Dynamic Map.';
    return true;
  };
  const fillMaps = () => {
    const officialAvailable = st.kind === 'orbitalRTS' ? officialPairs.size :
      st.kind === 'battlefront' ? official.land.length || official.space.length : official[mapKind(st.mode)].length;
    if (st.kind === 'orbitalRTS' && !customPairs.size) st.custom = false;
    dlg.enable('IDC_SELECT_CUSTOM_MAPS', st.kind !== 'orbitalRTS' || !!customPairs.size);
    if (!officialAvailable) st.custom = true;
    dlg.enable('IDC_SELECT_OFFICIAL_MAPS', !!officialAvailable);
    const split = st.kind === 'battlefront';
    dlg.show('IDC_STAGING_MAP_LIST', !split);
    for (const { id } of skirmishLists) dlg.show(id, split);
    // (a Starfighter mode's rows are the space maps it fits, under its own key)
    const rows = isSfMode(st.kind)
      ? skirmishMapRows('space', { space: mapsOf() }).map(row => ({ ...row, key: st.kind + ':' + row.file, variant: st.kind, mode: st.kind }))
      : skirmishMapRows(st.kind, {
          land: listFor(st.custom, 'land'),
          space: listFor(st.custom, 'space')
        }, st.custom ? customPairs : officialPairs);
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
    fillMapLists(dlg, lists, rows, st.variant + ':' + st.mapFile, row => {
      const changedMode = st.mode !== row.mode;
      choose(row);
      if (changedMode) refresh();
      if (forceDynamic()) {
        queueMicrotask(fillMaps);
        return;
      }
      if (note && !isDynamic(row.file)) note.textContent = '';
      freshPreview();
    });
    shown = null;
    freshPreview();
  };
  const kinds = only ? [{ key: only, label: SF_MODES[only].label }] : [{ key: 'space', label: T('TEXT_GAME_TYPE_TEAM_SPACE', 'Space') }];
  if (!only) {
    if (landMaps.length || customMaps.land.length) kinds.push({ key: 'land', label: T('TEXT_GAME_TYPE_TEAM_LAND', 'Land') });
    kinds.push({ key: 'battlefront', label: 'Battlefront' });
    if (officialPairs.size || customPairs.size) kinds.push({ key: 'orbitalRTS', label: 'Planetary' });
    else if (st.kind === 'orbitalRTS') st.kind = st.variant = st.mode;
  }
  dlg
    .list('IDC_GAME_TYPE_LIST', kinds, row => {
      if (st.kind !== row.key) {
        st.kind = row.key;
        st.variant = row.key === 'orbitalRTS' || row.key === 'battlefront' ? 'orbital' : row.key;
        st.mode = st.variant === 'space' ? 'space' : 'land';
        fillMaps();
        refresh();
      }
    })
    .select(st.kind);
  const showCustom = on => {
    if (st.custom !== on) {
      st.custom = on;
      fillMaps();
    }
  };
  dlg.on('IDC_SELECT_OFFICIAL_MAPS', () => showCustom(false));
  dlg.on('IDC_SELECT_CUSTOM_MAPS', () => showCustom(true));

  const who = [
    ['closed', T('TEXT_CLOSED', 'Closed')],
    ['easy', T('TEXT_EASY_AI_PLAYER', 'Easy AI')],
    ['medium', T('TEXT_MEDIUM_AI_PLAYER', 'Medium AI')],
    ['hard', T('TEXT_HARD_AI_PLAYER', 'Hard AI')]
  ];
  const colours = (r, s) => {
    const own = factionColor(picks()[s.team]);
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
  const sfMode = () => isSfMode(st.mode);
  // On a controller, all of it for a Starfighter mode, and only the way to one (or out) for the rest (menupad.js).
  dlg.padScope = () => sfMode() || new Set(['IDC_GAME_TYPE_LIST', 'IDC_CANCEL_BUTTON']);
  const row = r => {
    const sf = sfMode();
    const s = sf ? (r < 2 ? slots[r] : null) : slots[win.off + r];
    for (const k of ['NAME', 'FACTION', 'COLOR', 'TEAM']) dlg.show(`IDC_PLAYER_${k}_${r}`, !!s);
    if (!s) return;
    const watching = !sf && s.team === SPECTATOR_TEAM;
    const teamOptions = [
      ...(!sf && s.kind === 'you' ? [{ value: SPECTATOR_TEAM, label: T('TEXT_SPECTATOR', 'Spectator') }] : []),
      ...[...Array(st.mode === 'space' ? MAX_TEAMS : 2).keys()].map(t => ({ value: t, label: `${T('TEXT_TEAM', 'Team')} ${t + 1}` }))
    ];
    // (a Starfighter battle also has Hardcore: sfhardcore.js)
    const aiOpts = sf ? [...who.filter(([v]) => v !== 'closed'), ['hardcore', hardcoreLabel()]] : who;
    if (s.kind === 'you') dlg.combo(`IDC_PLAYER_NAME_${r}`, [{ value: 'you', label: T('TEXT_PLAYER', 'Player') }], 'you', () => {});
    else
      dlg.combo(
        `IDC_PLAYER_NAME_${r}`,
        aiOpts.map(([value, label]) => ({ value, label })),
        sf && s.kind === 'closed' ? 'medium' : s.kind,
        v => {
          s.kind = v;
          refresh();
        }
      );
    if (!watching) {
      dlg.combo(
        `IDC_PLAYER_FACTION_${r}`,
        offered().map(f => ({ value: f, label: fLabel(f) })),
        picks()[s.team],
        v => {
          st.teamFactions[s.team] = v;
          refresh();
        }
      );
      colours(r, s);
    }
    // Deep Strike: the team box picks your side's role (the AI takes the other).
    const strike = st.mode === 'deep_strike';
    if (strike) {
      const roles = [
        { value: 'attack', label: 'Attackers' },
        { value: 'defend', label: 'Defenders' }
      ];
      const mine = st.dsRole === 'defend' ? 'defend' : 'attack';
      dlg.combo(`IDC_PLAYER_TEAM_${r}`, roles, r === 0 ? mine : mine === 'attack' ? 'defend' : 'attack', v => {
        st.dsRole = r === 0 ? v : v === 'attack' ? 'defend' : 'attack';
        refresh();
      });
    } else
      dlg.combo(`IDC_PLAYER_TEAM_${r}`, teamOptions, s.team, v => {
        s.team = +v;
        refresh();
      });
    const open = sf || s.kind !== 'closed';
    dlg.enable(`IDC_PLAYER_NAME_${r}`, true);
    for (const k of ['FACTION', 'COLOR']) dlg.enable(`IDC_PLAYER_${k}_${r}`, open);
    dlg.enable(`IDC_PLAYER_TEAM_${r}`, strike || (open && !sf));
    for (const k of ['FACTION', 'COLOR']) dlg.show(`IDC_PLAYER_${k}_${r}`, !watching);
  };
  const rows = () => {
    for (let r = 0; r < win.rows; r++) row(r);
  };
  const refresh = () => {
    const sf = sfMode();
    dlg.enable('IDC_SELECT_OPTIONS', !sf || !!sfOptionGroups(st.mode).length);
    if (sf) {
      if (slots[0]) {
        slots[0].kind = 'you';
        slots[0].team = 0;
      }
      if (slots[1]) {
        if (slots[1].kind === 'closed' || slots[1].kind === 'you') slots[1].kind = 'medium';
        slots[1].team = 1;
      }
    } else if (st.mode !== 'space') {
      for (const s of slots) if (s.team !== SPECTATOR_TEAM) s.team = Math.max(0, Math.min(1, s.team));
    }
    autoColors(
      sf ? slots.slice(0, 2) : slots.filter(playing),
      picks(),
      PALETTE
    );
    rows();
    win.update();
    if (forceDynamic()) fillMaps();
    else if (isDynamic(st.mapFile)) freshPreview();
    markStarts();
  };
  const win = slotWindow(dlg, {
    count: () => (sfMode() ? 2 : slots.length),
    canAdd: () => !sfMode(),
    draw: rows,
    like: 'IDC_SELECT_OPTIONS',
    add: () => {
      if (sfMode()) return;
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
  if (!hostMenu()) menus.extra(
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
      teamFactions: st.teamFactions,
      dsRole: st.dsRole,
      ...sfOptionsIn(st),
      slots: slots.map(({ kind, team, color, auto }) => ({ kind, team, color, auto }))
    }, only);
  dlg.on('IDC_SELECT_OPTIONS', async () => {
    if (await advancedOptions(st)) {
      remember();
      // (a Deep Strike's target may have maps of its own)
      if (isSfMode(st.mode)) fillMaps();
    }
  });
  dlg.on('IDC_CANCEL_BUTTON', () => {
    remember();
    if (cancel) {
      dlg.close();
      cancel();
    } else leaveTo('index.html');
  });
  dlg.on('IDC_SKIRMISH_START_GAME_BUTTON', () => {
    const isSf = sfMode();
    const spectate = !isSf && slots.some(s => s.kind === 'you' && s.team === SPECTATOR_TEAM);
    const activeSlots = isSf ? slots.slice(0, 2) : slots.filter(playing);
    const players = activeSlots.map((s, idx) =>
      s.kind === 'you'
        ? { human: true, team: isSf ? 0 : s.team, color: s.color, auto: false }
        : { human: false, team: isSf ? 1 : s.team, difficulty: s.kind === 'closed' ? 'medium' : s.kind, color: s.color, auto: false }
    );
    const used = [...new Set(players.map(p => p.team))].sort((a, b) => a - b);
    if (used.length < 2) {
      note.textContent = 'At least two teams need a player.';
      return;
    }
    if (forceDynamic()) {
      fillMaps();
      return;
    }
    if (!st.mapFile || (orbital() && !st.spaceMap)) return;
    if (spectate && st.kind === 'battlefront') {
      note.textContent = 'Choose a team to play Battlefront.';
      return;
    }
    for (const p of players) p.team = used.indexOf(p.team);
    remember();
    dlg.close();
    const sfOptions = isSf && sfSetupOptions(st, st.mode, st.dsRole === 'defend' ? 1 : 0);
    start({
      mode: isSf ? 'space' : st.mode,
      ...(st.kind === 'battlefront' ? (st.mode === 'land' ? { shooter: true } : { spaceShooter: true }) : {}),
      ...(orbital() ? { orbital: true, spaceMap: st.spaceMap, orbitalRTS: st.kind === 'orbitalRTS' } : {}),
      preBuilt: st.preBuilt,
      mapFile: st.mapFile,
      credits: st.credits,
      popCap: st.popCap,
      fog: isSf ? sfModeFog(st.mode) : st.fog,
      teamFactions: used.map(t => picks()[t]),
      players,
      ...(isSf ? { spaceBattlefront: true, starfighterMode: st.mode } : st.kind === 'space' && st.spaceBattlefront ? { spaceBattlefront: true } : {}),
      ...(sfOptions ? { sfOptions } : {}),
      ...(spectate ? { spectate: true } : {})
    });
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

export function skirmishMapRows(kind, catalog, pairs) {
  const variants = kind === 'battlefront' ? ['orbital', 'land', 'space'] : [kind === 'orbitalRTS' ? 'orbital' : kind];
  return variants.flatMap(variant => {
    const mode = variant === 'orbital' ? 'land' : variant;
    const files = variant === 'orbital' ? [...pairs.keys()] : catalog[mode];
    const note = kind === 'battlefront' ? { land: 'Land', space: 'Space', orbital: 'Planetary' }[variant] : '';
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

export async function advancedOptions(st, { multiplayer = false } = {}) {
  const sf = multiplayer ? st.type : st.mode;
  if (isSfMode(sf)) return sfAdvancedOptions(st, sf, { multiplayer });
  const dlg = await openDialog('IDD_INTERNET_STAGING_DIALOG_ADVANCED_SKIRMISH_OPTIONS');
  if (!dlg) return;
  const was = { ...st };
  if (typeof st.spaceBattlefront !== 'boolean') st.spaceBattlefront = loadSpaceBfPref();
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
  fog.lastChild.textContent = 'Fog of War';
  fog.onclick = () => {
    st.fog = !st.fog;
    fog.classList.toggle('on', st.fog);
  };
  dlg.el.appendChild(fog);
  const gun = fog.cloneNode(true);
  gun.style.top = parseFloat(fog.style.top || like.y) + 30 + 'px';
  gun.lastChild.textContent = 'Battlefront mode';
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
    gun.lastChild.textContent = 'Battlefront';
    gun.onclick = null;
    gun.style.pointerEvents = 'none';
  }
  if (multiplayer && st.type !== 'planetaryRTS') dlg.el.appendChild(gun);
  const sbf = fog.cloneNode(true);
  sbf.style.top = parseFloat(fog.style.top || like.y) + (multiplayer ? 60 : 30) + 'px';
  sbf.lastChild.textContent = 'Squadron piloting';
  sbf.classList.toggle('on', !!st.spaceBattlefront);
  sbf.onclick = () => {
    st.spaceBattlefront = !st.spaceBattlefront;
    sbf.classList.toggle('on', st.spaceBattlefront);
  };
  if (!['planetary', 'planetaryRTS'].includes(st.type)) dlg.el.appendChild(sbf);
  if (hot) {
    hot.style.top = parseFloat(gun.style.top) + 60 + 'px';
    hot.lastChild.textContent = 'Hot join';
    hot.title = 'Keep the game listed during the battle: players take the open slots and load straight into it';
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
    cheats.lastChild.textContent = 'Cheats';
    cheats.title = 'Every player may use the console cheats (` opens the console, "cheats" lists them)';
    cheats.classList.toggle('on', !!st.cheats);
    cheats.onclick = () => {
      st.cheats = !st.cheats;
      cheats.classList.toggle('on', st.cheats);
    };
    dlg.el.appendChild(cheats);
  }
  show();
  return new Promise(done => {
    dlg.on('IDC_BUTTON_ACCEPT', () => {
      spaceBfPref(!!st.spaceBattlefront);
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
      st.spaceBattlefront = false;
      st.hotjoin = false;
      st.cheats = false;
      gun.classList.toggle('on', st.shooter);
      sbf.classList.toggle('on', false);
      cheats?.classList.toggle('on', false);
      showHot();
      show();
    });
  });
}
