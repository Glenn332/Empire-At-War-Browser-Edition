import { db, factionColor, autoColors } from '../gamedata.js';
import { openDialog } from './dialogs.js';
import { Menus } from './menus.js';
import { mapHeader, mapTitle, loadMapPreview } from '../ted.js';
import { startMarks } from './mapstarts.js';
import { PALETTE, ROWS, slotWindow, rowsOf } from './slotrows.js';
import { leaveTo } from '../leaveguard.js';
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
  SETUP_KEY = 'swr-skirmish-setup';
const KINDS = ['you', 'closed', 'easy', 'medium', 'hard'];
const MAX_TEAMS = 10;
export const SPECTATOR_TEAM = -1;
// the lobby service tells the host when its game could not go on the public list (or is back on it)
export const listingNote = (ok, why) =>
  ok
    ? 'The game is on the game list again.'
    : `The game could not be put on the game list${why ? ' (' + why.replace(/\.$/, '') + ')' : ''}. Players can still join with the invite link or the join code.`;

const loadSetup = () => {
  try {
    return JSON.parse(localStorage.getItem(SETUP_KEY) || 'null');
  } catch {
    return null;
  }
};
const saveSetup = setup => {
  try {
    localStorage.setItem(SETUP_KEY, JSON.stringify(setup));
  } catch {}
};

export async function openLobby({
  maps,
  landMaps = [],
  customMaps = { space: [], land: [] },
  factions,
  init,
  start,
  audio,
  cancel = null
}) {
  const dlg = await openDialog('IDD_SKIRMISH_STAGING_DIALOG', { modal: false });
  if (!dlg) return false;
  const saved = loadSetup() || {};
  const dynamic = maps.filter(isDynamic),
    official = { space: maps.filter(m => !isDynamic(m)), land: landMaps };
  const listFor = (custom, mode) =>
    mode === 'space' ? liveMaps([...(custom ? customMaps.space : official.space), ...dynamic]) : (custom ? customMaps : official)[mode];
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
    variant: 'space'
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
  const mapName = mapTitle;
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
  const players = { get: m => mapHeader(m)?.players || 0 };
  const mapRows = list =>
    list
      .map(m => ({ key: m, name: mapName(m), label: (players.get(m) ? `(${players.get(m)}) ` : '') + mapName(m) }))
      .sort(
        (a, b) =>
          isDynamic(b.key) - isDynamic(a.key) ||
          (isDynamic(a.key)
            ? DYNAMIC_SIZES.indexOf(dynamicSize(a.key)) - DYNAMIC_SIZES.indexOf(dynamicSize(b.key))
            : a.name.localeCompare(b.name))
      );
  const previews = new Map();
  const starts = startMarks(dlg, team => `${T('TEXT_TEAM', 'Team')} ${team + 1}`);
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
    if (note) note.textContent = 'Battles with more than two teams are played on a Dynamic Map.';
    return true;
  };
  const fillMaps = () => {
    const officialAvailable = st.kind === 'battlefront' ? official.land.length || official.space.length : official[st.mode].length;
    if (!officialAvailable) st.custom = true;
    dlg.enable('IDC_SELECT_OFFICIAL_MAPS', !!officialAvailable);
    dlg.ctl('IDC_STAGING_MAP_LIST').classList.toggle('battlefront-maps', st.kind === 'battlefront');
    const variants = st.kind === 'battlefront' ? ['land', 'space', 'orbital'] : [st.kind === 'orbitalRTS' ? 'orbital' : st.kind];
    const rows = variants.flatMap(variant => {
      const mode = variant === 'orbital' ? 'land' : variant;
      const suffix = st.kind === 'battlefront' ? { land: 'Land', space: 'Space', orbital: 'Planetary' }[variant] : '';
      return mapRows(listFor(st.custom, mode)).map(row => ({
        ...row, variant, mode, file: row.key, key: variant + ':' + row.key, note: suffix
      }));
    });
    const choose = row => {
      st.mode = row.mode;
      st.variant = row.variant;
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
    dlg
      .list('IDC_STAGING_MAP_LIST', rows, row => {
        const changedMode = st.mode !== row.mode;
        choose(row);
        if (changedMode) refresh();
        if (forceDynamic()) {
          queueMicrotask(fillMaps);
          return;
        }
        if (note && !isDynamic(row.file)) note.textContent = '';
        freshPreview();
      })
      .select(st.variant + ':' + st.mapFile);
    shown = null;
    freshPreview();
    const picked = dlg.ctl('IDC_STAGING_MAP_LIST').querySelector('.sel');
    if (picked) picked.scrollIntoView({ block: 'nearest' });
  };
  const kinds = [{ key: 'space', label: T('TEXT_GAME_TYPE_TEAM_SPACE', 'Space') }];
  if (landMaps.length || customMaps.land.length) kinds.push({ key: 'land', label: T('TEXT_GAME_TYPE_TEAM_LAND', 'Land') });
  kinds.push({ key: 'battlefront', label: 'Battlefront' });
  if (landMaps.length || customMaps.land.length) kinds.push({ key: 'orbitalRTS', label: 'Planetary' });
  dlg
    .list('IDC_GAME_TYPE_LIST', kinds, row => {
      if (st.kind !== row.key) {
        st.kind = row.key;
        st.variant = row.key === 'orbitalRTS' ? 'orbital' : row.key === 'battlefront' ? 'land' : row.key;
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
      ...[...Array(st.mode === 'space' ? MAX_TEAMS : 2).keys()].map(t => ({ value: t, label: `${T('TEXT_TEAM', 'Team')} ${t + 1}` }))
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
  note.style.cssText = 'position:absolute;left:230px;top:362px;width:480px;text-align:center;color:#ff6a5a;font-size:11px';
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
      teamFactions: st.teamFactions,
      slots: slots.map(({ kind, team, color, auto }) => ({ kind, team, color, auto }))
    });
  dlg.on('IDC_SELECT_OPTIONS', async () => {
    if (await advancedOptions(st)) remember();
  });
  dlg.on('IDC_CANCEL_BUTTON', () => {
    remember();
    if (cancel) {
      dlg.close();
      cancel();
    } else leaveTo('./');
  });
  dlg.on('IDC_SKIRMISH_START_GAME_BUTTON', () => {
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
      note.textContent = 'At least two teams need a player.';
      return;
    }
    if (forceDynamic()) {
      fillMaps();
      return;
    }
    if (!st.mapFile) return;
    if (spectate && st.kind === 'battlefront') {
      note.textContent = 'Choose a team to play Battlefront.';
      return;
    }
    for (const p of players) p.team = used.indexOf(p.team);
    remember();
    dlg.close();
    const spaceMap = pairedSpaceMap(st.mapFile, [...official.space, ...customMaps.space, ...dynamic]);
    start({
      mode: st.mode,
      ...(st.kind === 'battlefront' ? (st.mode === 'land' ? { shooter: true } : { spaceShooter: true }) : {}),
      ...(orbital() ? { orbital: true, spaceMap, orbitalRTS: st.kind === 'orbitalRTS' } : {}),
      preBuilt: st.preBuilt,
      mapFile: st.mapFile,
      credits: st.credits,
      popCap: st.popCap,
      fog: st.fog,
      teamFactions: used.map(t => st.teamFactions[t]),
      players,
      ...(spectate ? { spectate: true } : {})
    });
  });
  return true;
}

export function pairedSpaceMap(surface, maps, fallback = maps[0]) {
  const planet = mapHeader(surface)?.planet?.toUpperCase();
  return maps.find(file => planet && mapHeader(file)?.planet?.toUpperCase() === planet) || fallback;
}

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
  fog.style.left = like.x + 300 + 'px';
  fog.style.width = '220px';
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
    gun.lastChild.textContent = 'Planetary Battlefront';
    gun.onclick = null;
    gun.style.pointerEvents = 'none';
  }
  if (multiplayer && st.type !== 'planetaryRTS') dlg.el.appendChild(gun);
  if (hot) {
    hot.style.top = parseFloat(gun.style.top) + 30 + 'px';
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
      cheats?.classList.toggle('on', false);
      showHot();
      show();
    });
  });
}
