import { matchesSnapshot, validMatchSetup } from './matchdata.js';
import { startRoomLogin } from '../roompassword.js';
import { db, factionColor, autoColors } from '../gamedata.js';
import { PALETTE, ROWS, slotFaction, slotWindow, rowsOf } from './slotrows.js';
import { openDialog, loadDialogs } from './dialogs.js';
import { mapHeader, mapTitle, controlMap, loadMapPreview } from '../ted.js';
import { NetSession, Hall, listGames, newGameId, lobbyUrl, lobbyFromLink, cleanName, rateGate, CHAT_BURST, CHAT_RATE } from '../net.js';

import { LOBBY, SITE } from '../deploy.js';
import { channel } from './galacticmpbattle.js';
import { advancedOptions, battlefrontLayout, battlefrontLists, fillMapLists, planetaryPairs, skirmishMapRows, SPECTATOR_TEAM, listingNote } from './lobby.js';
import { seatsFor } from './hotjoin.js';
import { openInstantBattle } from './instantmenu.js';
import { dynamicMaps, isDynamic, parseDynamic, adoptDynamic, seedBar, dockSeedBar, shareDynamicMap } from './dynamicmap.js';
import { startMarks } from './mapstarts.js';
import { loadCampaignData } from './galaxy.js';
import { contentNow } from '../content.js';
import { controlModes, frontModes, runningMods } from './gamemodes.js';
import { decideGround, watchGrounds } from './battlegrounds.js';
import { battleValues, openSetupScreen } from './setupscreen.js';
import { tellPiloting } from './squadronpiloting.js';
import { limitsMaps, loadMapSizes, mapFits } from './mapsizes.js';
import { listedBehind, listingContent, listLocalPref, setListLocalPref, describeListing, detailLines } from './lobbycontent.js';
import { listSaves, getSave, deleteSave, importSaveFile, validate, packSave, unpackMatchSave } from './savegame.js';
import { inApp } from '../platform.js';
import { browserMath, helloRefusal } from './mathcheck.js';
import { dataFingerprint } from './datafingerprint.js';
import { battleChecks, optionBoxes, offersRandomEvents, popCapRowsLayout, popCapSliders, popCapText, localCraftScale } from './campaignsettings.js';
import { ownLine, ownText } from '../ownlabels.js';

const T = (id, fallback) => db.text.get(id) ?? ownText(fallback);
const NAME_KEY = 'swr.mpname';
const MAX_TEAMS = 10;

export const storedName = () => {
  try {
    return localStorage.getItem(NAME_KEY) || '';
  } catch {
    return '';
  }
};
const storeName = n => {
  try {
    localStorage.setItem(NAME_KEY, n);
  } catch {}
};

export { browserMath, dataFingerprint, helloRefusal };

export function inviteLink(gameId, kind = 'internet') {
  const u = inApp() ? new URL('play.html', SITE + '/') : new URL(location.pathname, location.origin);
  u.search = (kind === 'lan' ? 'multiplayer=lan' : 'multiplayer') + '&join=' + gameId;
  const lobby = inApp() ? (lobbyUrl() !== LOBBY ? lobbyUrl() : null) : lobbyFromLink();
  if (lobby) u.search += '&lobby=' + encodeURIComponent(lobby);
  return u.href;
}

export function inviteLines(gameId, kind = 'internet') {
  const lines = [];
  lines.push({
    text: ownText('Invite link (click to copy, send it to whoever you want to play): ') + inviteLink(gameId, kind),
    copy: inviteLink(gameId, kind)
  });
  lines.push({
    text: (kind === 'lan'
      ? ownText('Join code (click to copy, players enter it at Join by Code in the LAN lobby): ')
      : ownText('Join code (click to copy, players enter it at Join by Code in the internet lobby): ')) + gameId,
    copy: gameId
  });
  return lines;
}

const CODE_RE = /^[A-Za-z0-9_-]{6,32}$/;
export function parseJoinCode(text) {
  text = String(text || '').trim();
  if (CODE_RE.test(text)) return text;
  try {
    const id = new URL(text).searchParams.get('join');
    if (id && CODE_RE.test(id)) return id;
  } catch {}
  const m = /[?&]join=([A-Za-z0-9_-]{6,32})/.exec(text);
  return m ? m[1] : null;
}

async function askJoinCode() {
  const dlg = await openDialog('IDD_ENTER_GAME_PASSWORD_DIALOG', SCREEN);
  if (!dlg) {
    const p = prompt(ownText('Enter the join code or invite link:'));
    return p === null ? null : p;
  }
  const labels = [...dlg.el.querySelectorAll('[data-id="IDC_STATIC"]')];
  const paint = (el, text) => {
    if (!el) return;
    if (el._setText) el._setText(text);
    else el.textContent = text;
  };
  paint(labels[0], ownText('Join by Code'));
  paint(labels[1], ownText('Code'));
  const box = dlg.edit('IDC_INTERNET_GAME_PASSWORD_EDIT');
  if (box) {
    box.maxLength = 300;
    box.placeholder = 'qzbw4yqhd';
    box.spellcheck = false;
    box.focus();
  }
  dlg.setText('IDC_OK', () => ownText('Join'));
  const cancel = dlg.def.controls.find(c => c.id === 'IDC_CANCEL_BUTTON'),
    ok = dlg.def.controls.find(c => c.id === 'IDC_OK');
  const paste = cancel && ok && dlg.clone('IDC_CANCEL_BUTTON', 'IDC_SWR_PASTE_CODE', parseFloat(dlg.ctl('IDC_CANCEL_BUTTON').style.left) + (parseFloat(dlg.ctl('IDC_OK').style.left) - parseFloat(dlg.ctl('IDC_CANCEL_BUTTON').style.left)) / 2, null);
  if (paste) {
    paste.classList.remove('off');
    dlg.setText('IDC_SWR_PASTE_CODE', () => ownText('Paste'));
  }
  return new Promise(done => {
    const finish = v => {
      dlg.close();
      done(v);
    };
    const hint = () => {
      if (!box) return;
      box.value = '';
      box.placeholder = ownText('Press Ctrl+V to paste');
      box.focus();
    };
    dlg.on('IDC_SWR_PASTE_CODE', () => {
      if (!navigator.clipboard?.readText) return hint();
      navigator.clipboard.readText().then(text => {
        if (!box) return;
        box.value = parseJoinCode(text) || text.trim();
        box.focus();
      }, hint);
    });
    dlg.on('IDC_OK', () => finish(box?.value || ''));
    box?.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(box.value || '');
      if (e.key === 'Escape') finish(null);
    });
    dlg.on('IDC_CANCEL_BUTTON', () => finish(null));
    dlg.on('IDC_DIALOG_CLOSE_BUTTON', () => finish(null));
  });
}

function resizeFramed(box, w0, h0, w1, h1) {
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
}

export const GAME_TYPES = [
  {
    id: 1,
    type: 'campaign',
    text: 'TEXT_GAME_TYPE_CAMPAIGN',
    desc: 'TEXT_GAME_DESCRIPTION_CAMPAIGN',
    fallback: 'Campaign',
    about:
      'Galactic conquest for several players. Players who join the host side play it together; other players may take a side of their own.'
  },
  { id: 2, type: 'land', text: 'TEXT_GAME_TYPE_TEAM_LAND', desc: 'TEXT_GAME_DESCRIPTION_TEAM_LAND', fallback: 'Land' },
  { id: 3, type: 'space', text: 'TEXT_GAME_TYPE_TEAM_SPACE', desc: 'TEXT_GAME_DESCRIPTION_TEAM_SPACE01', fallback: 'Space' },
  {
    id: 4,
    type: 'control',
    text: 'TEXT_GAME_TYPE_CAPTURE_CONTROL_POINTS',
    desc: 'TEXT_GAME_DESCRIPTION_CAPTURE_CONTROL_POINTS',
    fallback: 'Land Control'
  },
  {
    id: 5,
    type: 'instant',
    text: '',
    desc: '',
    fallback: 'Instant Battle',
    about:
      'Space only. Every player buys a fleet from the same budget, any number of fleets on up to ten teams come in from the edges of the map, and the last team with ships left wins.'
  },
  {
    id: 6,
    type: 'planetary',
    text: '',
    desc: '',
    fallback: 'Battlefront',
    about: 'Fight on land, in space or on both fronts with a Planetary map. Double-click friendly units to take control or open the map to give orders.'
  },
  {
    id: 7,
    type: 'planetaryRTS',
    text: '',
    desc: '',
    fallback: 'Planetary',
    about: 'Command land and space forces in one RTS match. Switch fronts independently while both battles continue.'
  }
];
// Keep the existing lobby type identifiers so saved lobby preferences and listings still work.
export function planetaryMapPicker(dialog, settings, official, custom, changed) {
  const battlefront = settings.type === 'planetary';
  const kind = battlefront ? 'battlefront' : 'orbitalRTS';
  const rowsFor = (catalog, other) => skirmishMapRows(kind, catalog, planetaryPairs(catalog, other), battlefront ? settings.battles : undefined);
  // the space maps the mode can be fought on, or the land maps it is fought over (battlegrounds.js)
  const roomy = catalog => {
    if (settings.groundMaps) return { ...catalog, space: settings.groundMaps };
    return limitsMaps(settings) ? { ...catalog, space: catalog.space.filter(map => mapFits(map, settings)) } : catalog;
  };
  let standardRows, customRows;
  const lists = battlefront ? battlefrontLists : [{ id: 'IDC_STAGING_MAP_LIST', variant: 'orbital' }];
  const matches = row => row.file === settings.mapFile && row.spaceMap === settings.spaceMap;
  const choose = row => {
    settings.mapFile = row?.file || null;
    settings.spaceMap = row?.spaceMap;
  };
  const fill = (rows, initial = false) => {
    const selected = rows.find(matches) || rows[0];
    const different = selected && !matches(selected);
    choose(selected);
    fillMapLists(dialog, lists, rows, selected?.key, row => {
      if (matches(row)) return;
      choose(row);
      changed();
    });
    if (!initial && different) changed();
  };
  dialog.on('IDC_SELECT_OFFICIAL_MAPS', () => fill(standardRows));
  dialog.on('IDC_SELECT_CUSTOM_MAPS', () => fill(customRows));
  const refresh = () => {
    standardRows = rowsFor(roomy(official), custom);
    customRows = rowsFor(roomy(custom), official);
    dialog.enable('IDC_SELECT_OFFICIAL_MAPS', !!standardRows.length);
    dialog.enable('IDC_SELECT_CUSTOM_MAPS', !!customRows.length);
    fill(!standardRows.length || customRows.some(matches) ? customRows : standardRows, true);
  };
  refresh();
  refresh.rows = () => [...new Set([...standardRows, ...customRows])];
  refresh.choose = row => {
    choose(row);
    refresh();
    changed();
  };
  return refresh;
}

const planetaryType = type => type === 'planetary' || type === 'planetaryRTS';
const gameType = t => GAME_TYPES.find(g => g.type === t) || GAME_TYPES[2];
// Game data (the stock text or a mod's) may mark a game type as not supported, as the original multiplayer did for
// campaigns. This engine runs every type it lists, so such a note is left out of the name and such a description is
// replaced with our own.
const UNSUPPORTED = /not\s+supported|unsupported/i;
export const gameTypeName = g =>
  T(g.text, g.fallback)
    .replace(/\s*[([][^)\]]*(?:not\s+supported|unsupported)[^)\]]*[)\]]/gi, '')
    .trim() || ownText(g.fallback);
export const gameTypeAbout = g => {
  const text = T(g.desc, g.about || '');
  return UNSUPPORTED.test(text) ? ownText(g.about || '') : text;
};
const typeLabel = mode => gameTypeName(gameType(mode === 'galactic' ? 'campaign' : mode));
const TYPE_KEY = 'swr.mptype';

const SCREEN = { stretch: true, nativeFrame: true };

// Game text is read as Windows-1252. A mod that writes its words straight into Text_ID (decorated with UTF-8 marks
// such as ►) gets them back as UTF-8 here; anything that is not valid UTF-8 stays as it was read.
const WINDOWS_1252_BYTE = new Map(
  [...new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 256 }, (_, i) => i))].map((char, byte) => [char, byte])
);
function utf8Text(text) {
  const bytes = [...text].map(char => WINDOWS_1252_BYTE.get(char));
  if (bytes.some(byte => byte === undefined)) return text;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes));
  } catch {
    return text;
  }
}
// A Text_ID that is not in the game text: an id falls back to the campaign name, words written into it are shown.
function campaignLabel(campaign) {
  const textId = campaign.str('Text_ID').trim(),
    text = T(textId);
  if (text !== undefined) return text;
  return textId && !/^[\w.-]+$/.test(textId) ? utf8Text(textId).trim() : campaign.name.replace(/_/g, ' ');
}
const OFFICIAL_MP_TAG = 'Official MP';
const compareLabels = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' });

export async function multiplayerCampaigns() {
  const data = await loadCampaignData().catch(() => null);
  if (!data) return [];
  const playable = new Set([...db.factions.values()].filter(f => f.bool('Is_Playable')).map(f => f.name.toUpperCase()));
  const sides = c => [
    ...new Set(
      [...c.tuples('Starting_Credits'), ...c.tuples('Home_Location')]
        .map(t => db.faction(t[0])?.name)
        .filter(f => f && playable.has(f.toUpperCase()))
    )
  ];
  // Listed by Sort_Order, then by name, as the single-player conquest list is. A campaign with no planets is a heading
  // some mods put between groups of conquests: it is listed but cannot be picked.
  const mp = [...data.campaigns.values()]
    .filter(c => c.bool('Is_Multiplayer') && c.bool('Is_Listed', true))
    .map(c => ({
      name: c.name,
      label: campaignLabel(c),
      campaign: c,
      factions: sides(c),
      variants: null,
      order: c.num('Sort_Order'),
      heading: !c.list('Locations').length
    }))
    .sort((a, b) => a.order - b.order || compareLabels(a.label, b.label));
  const official = mp.some(c => !c.heading);
  for (const c of mp) c.official = official && !c.heading;
  // The single-player conquests are offered too, after the mod's own multiplayer ones (or alone when it has none).
  const sets = new Map();
  for (const c of data.campaigns.values()) {
    if (c.bool('Is_Multiplayer')) continue;
    if (!c.bool('Is_Listed', true) && (c.bool('Is_Story_Campaign') || c.bool('Is_Tutorial') || c.list('Locations').length < 3)) continue;
    const set = c.str('Campaign_Set') || c.name,
      e = sets.get(set.toUpperCase()) || { set, variants: [] };
    e.variants.push(c);
    sets.set(set.toUpperCase(), e);
  }
  const rows = [...sets.values()]
    .map(({ set, variants }) => {
      const c = variants[0],
        factions = [...new Set(variants.map(v => db.faction(v.str('Starting_Active_Player'))?.name).filter(Boolean))];
      const menu = variants.length === 1 && c.list('Locations').length < 3,
        own = factions.length >= 2 ? factions : sides(c);
      return {
        name: c.name,
        set,
        label: T(c.str('Text_ID'), /\s/.test(c.str('Text_ID')) ? c.str('Text_ID') : set.replace(/_/g, ' ')),
        campaign: c,
        factions: !menu && own.length >= 2 ? own : [...playable].map(f => db.faction(f).name),
        menu: menu ? db.faction(c.str('Starting_Active_Player'))?.name || null : null,
        variants,
        listed: variants.some(v => v.bool('Is_Listed', true))
      };
    })
    .filter(r => !(r.menu && db.faction(r.menu)?.bool('Is_Neutral')))
    .sort((a, b) => b.listed - a.listed);
  const count = new Map(),
    same = r => r.label.trim().toUpperCase();
  for (const r of rows) count.set(same(r), (count.get(same(r)) || 0) + 1);
  for (const r of rows) if (count.get(same(r)) > 1) r.label = `${r.label.trim()} (${r.set.replace(/_/g, ' ')})`;
  return official ? [...mp, ...rows] : rows;
}

export function campaignVariant(entry, faction) {
  const key = String(faction || '').toUpperCase();
  return entry.variants?.find(v => String(v.str('Starting_Active_Player')).toUpperCase() === key) || entry.campaign;
}

// `menu`: the button of the main menu whose modes alone are offered.
async function hostOptions({ name, campaigns, maps, landMaps, customMaps, menu = '' }) {
  const official = { space: maps, land: landMaps };
  const hasPairs = planetaryPairs(official, customMaps).size || planetaryPairs(customMaps, official).size;
  const paired = hasPairs && !menu ? await frontModes().catch(() => []) : [];
  const offered = GAME_TYPES.filter(
    g =>
      (!menu || g.type === 'planetary') &&
      (g.type !== 'campaign' || campaigns.length) &&
      (g.type === 'campaign' || g.type === 'space' || g.type === 'instant' || g.type === 'planetary' || landMaps.length || customMaps.land.length)
  );
  // every mode on two fronts and every mode fought as one of the units has a row of its own
  const ruled = { planetaryRTS: paired, planetary: await controlModes(menu).catch(() => []) };
  if (ruled.planetary.some(limitsMaps)) await loadMapSizes([...maps, ...customMaps.space]);
  const types = offered.flatMap(g => !ruled[g.type] ? { ...g, key: g.type } :
    ruled[g.type].map(mode => ({ ...g, key: g.type + ':' + mode.id, rules: mode.id, battles: mode.battles, smallestMap: mode.smallestMap, largestMap: mode.largestMap, fallback: mode.name, about: mode.description || g.about })));
  let chosen = (() => {
    try {
      return localStorage.getItem(TYPE_KEY);
    } catch {
      return null;
    }
  })();
  chosen = types.find(g => g.key === chosen) || types[0];
  const dlg = await openDialog('IDD_INTERNET_HOST_OPTIONS_DIALOG', SCREEN);
  if (!dlg) return { name: `${name}'s game`, password: '', type: chosen.type, rules: chosen.rules, rulesName: chosen.rules && chosen.fallback, battles: chosen.battles, smallestMap: chosen.smallestMap, largestMap: chosen.largestMap };
  for (const id of ['IDC_INTERNET_HOST_CLAN_COMBO', 'IDC_TEXT_HOST_CLAN']) dlg.show(id, false);
  const nameBox = dlg.edit('IDC_INTERNET_GAME_NAME_EDIT'),
    passBox = dlg.edit('IDC_INTERNET_GAME_PASSWORD_EDIT');
  if (nameBox) {
    nameBox.maxLength = 48;
    nameBox.value = name;
    nameBox.addEventListener('focus', () => nameBox.select());
  }
  if (passBox) configurePassword(passBox);
  // local (non-workshop) mods are listed only by count unless the host opts in to showing their names
  const localCount = (contentNow()?.mods || []).filter(m => !/^\d{1,20}$/.test(String(m.workshop ?? ''))).length;
  if (passBox && localCount) {
    const label = document.createElement('label'),
      box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = listLocalPref();
    box.onchange = () => setListLocalPref(box.checked);
    label.append(box, ownText(' Show my local mod names on the game list'));
    label.style.cssText = `position:absolute;left:${passBox.style.left || passBox.offsetLeft + 'px'};top:calc(${passBox.style.top || passBox.offsetTop + 'px'} + ${passBox.offsetHeight + 8}px);font-size:12px;color:inherit;white-space:nowrap`;
    passBox.parentElement?.appendChild(label);
  }
  const describe = () => {
    dlg.setText('IDC_GAME_TYPE_DESCRIPTION_TEXT', gameTypeAbout(chosen));
    const d = dlg.ctl('IDC_GAME_TYPE_DESCRIPTION_TEXT');
    if (d) d.style.whiteSpace = 'normal';
  };
  dlg
    .list(
      'IDC_GAME_TYPE_LIST',
      types.map(g => ({ key: g.key, label: gameTypeName(g) })),
      row => {
        chosen = types.find(g => g.key === row.key);
        describe();
      }
    )
    ?.select(chosen.key);
  describe();
  return new Promise(done => {
    const finish = v => {
      dlg.close();
      done(v);
    };
    dlg.on('IDC_INTERNET_CREATE_GAME_BUTTON', () => {
      try {
        localStorage.setItem(TYPE_KEY, chosen.key);
      } catch {}
      finish({ name: (nameBox?.value.trim() || `${name}'s game`).slice(0, 48), password: passBox?.value || '', type: chosen.type, rules: chosen.rules, rulesName: chosen.rules && chosen.fallback, battles: chosen.battles, smallestMap: chosen.smallestMap, largestMap: chosen.largestMap });
    });
    dlg.on('IDC_CANCEL_BUTTON', () => finish(null));
    dlg.on('IDC_DIALOG_CLOSE_BUTTON', () => finish(null));
  });
}

const PASSWORD_WARNING = 'Use a unique game password. Never reuse a personal password.';
function configurePassword(field) {
  field.type = 'password';
  field.maxLength = 24;
  field.autocomplete = 'new-password';
  field.placeholder = ownText('Game only. Never reuse.');
  field.title = ownText(PASSWORD_WARNING);
  field.setAttribute('aria-description', ownText(PASSWORD_WARNING));
}

async function askPassword() {
  const dlg = await openDialog('IDD_ENTER_GAME_PASSWORD_DIALOG', SCREEN);
  if (!dlg) {
    return prompt(ownText(PASSWORD_WARNING) + '\n' + T('TEXT_ENTER_GAME_PASSWORD', 'Enter the password for this game:'));
  }
  const box = dlg.edit('IDC_INTERNET_GAME_PASSWORD_EDIT');
  if (box) {
    configurePassword(box);
    box.focus();
  }
  return new Promise(done => {
    const finish = v => {
      dlg.close();
      done(v);
    };
    dlg.on('IDC_OK', () => finish(box?.value || ''));
    box?.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(box.value || '');
    });
    dlg.on('IDC_CANCEL_BUTTON', () => finish(null));
    dlg.on('IDC_DIALOG_CLOSE_BUTTON', () => finish(null));
  });
}

const KINDS = {
  lan: {
    lobby: 'IDD_LAN_LOBBY_DIALOG',
    staging: 'IDD_LAN_STAGING_DIALOG',
    lobbyChat: 'IDC_LAN_CHAT_LIST',
    lobbyEdit: 'IDC_LAN_CHAT_EDIT',
    host: 'IDC_LAN_HOST_GAME_BUTTON',
    join: 'IDC_LAN_JOIN_GAME_BUTTON',
    exit: 'IDC_LAN_CANCEL_BUTTON',
    nameEdit: 'IDC_LAN_NAME_EDIT',
    refresh: null,
    off: ['IDC_SET_FILTER_BUTTON', 'IDC_LAN_COLOR_SELECT'],
    stagingChat: 'IDC_LAN_CHAT_LIST',
    stagingEdit: 'IDC_LAN_CHAT_EDIT',
    start: 'IDC_LAN_START_GAME_BUTTON',
    stagingOff: []
  },
  internet: {
    lobby: 'IDD_INTERNET_LOBBY_DIALOG',
    staging: 'IDD_INTERNET_STAGING_DIALOG',
    lobbyChat: 'IDC_INTERNET_CHAT_LIST',
    lobbyEdit: 'IDC_INTERNET_CHAT_EDIT',
    host: 'IDC_INTERNET_HOST_GAME_BUTTON',
    join: 'IDC_INTERNET_JOIN_GAME_BUTTON',
    exit: 'IDC_INTERNET_EXIT_BUTTON',
    nameEdit: null,
    refresh: 'IDC_INTERNET_REFRESH_GAME_LIST_BUTTON',
    off: [
      'IDC_SET_FILTER_BUTTON',
      'IDC_INTERNET_HOME_BUTTON',
      'IDC_INTERNET_PLAYER_PROFILE_BUTTON',
      'IDC_INTERNET_COMMUNITY_BUTTON',
      'IDC_INTERNET_QUICK_MATCH_BUTTON',
      'IDC_INTERNET_CUSTOM_MATCH_BUTTON',
      'IDC_INTERNET_OPTIONS_BUTTON',
      'IDC_INTERNET_BUDDIES_BUTTON',
      'IDC_INTERNET_IGNORE_PLAYER_BUTTON',
      'IDC_ROOM_LIST'
    ],
    stagingChat: 'IDC_INTERNET_CHAT_LIST',
    stagingEdit: 'IDC_INTERNET_CHAT_EDIT',
    start: 'IDC_INTERNET_START_GAME_BUTTON',
    stagingOff: ['IDC_INTERNET_BUDDIES_BUTTON']
  }
};

export async function openMultiplayer({
  maps,
  landMaps = [],
  customMaps = { space: [], land: [] },
  factions,
  audio,
  launch,
  relaunch,
  quit,
  back,
  version,
  join: invited = null,
  kind = 'internet',
  menu = ''
}) {
  const K = KINDS[kind] || KINDS.internet;
  const dlg = await openDialog(K.lobby, { ...SCREEN, modal: false });
  if (!dlg) return false;
  const data = dataFingerprint();
  const def = id => dlg.def.controls.find(c => c.id === id);
  {
    const list = def(K.lobbyChat),
      edit = def(K.lobbyEdit),
      players = def('IDC_PLAYER_LIST'),
      name = K.nameEdit && def(K.nameEdit);
    if (list && edit && list.y + list.h > edit.y)
      resizeFramed(dlg.ctl(K.lobbyChat), list.w, list.h, Math.min(list.w, edit.x + edit.w - list.x), edit.y - 4 - list.y);
    if (players && name) resizeFramed(dlg.ctl('IDC_PLAYER_LIST'), players.w, players.h, name.x + name.w - players.x, players.h);
    const shown = c => dlg.ctl(c.id) && !dlg.ctl(c.id).hidden;
    for (const l of dlg.def.controls.filter(c => c.kind === 'LISTBOX' && shown(c))) {
      const below = dlg.def.controls.filter(
        b => /PUSHBUTTON/.test(b.kind) && shown(b) && b.y > l.y + l.h / 2 && b.y < l.y + l.h && b.x < l.x + l.w && b.x + b.w > l.x
      );
      if (!below.length) continue;
      const box = dlg.ctl(l.id),
        w0 = parseFloat(box.style.width),
        h0 = parseFloat(box.style.height);
      const right = l.id === 'IDC_GAME_LIST' && list ? Math.min(w0, parseFloat(dlg.ctl(K.lobbyChat).style.width) + list.x - l.x) : w0;
      resizeFramed(box, w0, h0, right, Math.min(...below.map(b => b.y)) - 4 - l.y);
    }
  }
  const nameBox = K.nameEdit ? dlg.edit(K.nameEdit) : null;
  const fixedName = storedName() || 'Player' + (1000 + Math.floor(Math.random() * 9000));
  if (nameBox) nameBox.value = storedName() || 'Player' + (1000 + Math.floor(Math.random() * 9000));
  if (nameBox) nameBox.maxLength = 24;
  const myName = () => ((nameBox ? nameBox.value.trim() : fixedName) || 'Player').slice(0, 24);
  for (const id of K.off) dlg.enable(id, false);
  dlg.show('IDC_GAME_LIST2', false);

  const lines = [];
  const show = () => {
    dlg.list(
      K.lobbyChat,
      lines.map((l, i) => ({ key: i, label: l }))
    );
    dlg.ctl(K.lobbyChat)?.querySelector('.dlg-row:last-child')?.scrollIntoView({ block: 'nearest' });
  };
  const say = text => {
    if (!text) return;
    lines.push(text);
    if (lines.length > 100) lines.shift();
    show();
  };
  const hall = new Hall(myName());
  hall.on('players', names =>
    dlg.list(
      'IDC_PLAYER_LIST',
      names.map((n, i) => ({ key: i, label: n }))
    )
  );
  hall.on('chat', (who, text) => say(`${who}: ${text}`));
  if (nameBox)
    nameBox.onchange = () => {
      storeName(myName());
      hall.rename(myName());
    };
  const chatBox = dlg.edit(K.lobbyEdit);
  if (chatBox) {
    chatBox.maxLength = 200;
    chatBox.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const text = chatBox.value.trim();
      chatBox.value = '';
      if (text) hall.say(text);
    });
  }

  const columns = [
    'IDC_INTERNET_SERVER_NAME_BUTTON',
    'IDC_INTERNET_GAME_TYPE_BUTTON',
    'IDC_INTERNET_PLAYERS_BUTTON',
    'IDC_INTERNET_MAP_NAME_BUTTON',
    'IDC_INTERNET_PING_BUTTON'
  ].map(def);
  const listX = (def('IDC_GAME_LIST')?.x || 20) + 3;
  const lay = (rowEl, parts) => {
    rowEl.replaceChildren();
    rowEl.style.position = 'relative';
    rowEl.style.display = 'block';
    rowEl.style.height = '1.4em';
    parts.forEach((text, k) => {
      const c = columns[k];
      if (!c) return;
      const sp = document.createElement('span');
      sp.textContent = text;
      sp.style.cssText = `position:absolute;left:${Math.max(0, c.x - listX)}px;width:${c.w}px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:${/BS_RIGHT/.test(c.style) ? 'right' : 'left'}`;
      if (k === 0) sp.style.width = columns[1].x - c.x - 6 + 'px';
      rowEl.appendChild(sp);
    });
  };

  let games = [],
    picked = null,
    timer = 0,
    busy = false,
    shown = '';
  const priv = kind === 'lan';
  const mapName = mapTitle;
  const campaigns = await multiplayerCampaigns(),
    controlled = await controlModes(null).catch(() => []);
  const campaignName = n => {
    const c = campaigns.find(x => x.name.toUpperCase() === String(n).toUpperCase());
    return c ? c.label : String(n).replace(/_/g, ' ');
  };
  const refresh = async () => {
    if (priv) {
      dlg.list('IDC_GAME_LIST', [
        { key: 'a', label: ownText('Games hosted here are private: they are not listed anywhere.') },
        { key: 'b', label: ownText("Host Game, then send the join code from the game's chat to your friends.") },
        { key: 'c', label: ownText("To join a friend's game, enter their join code at Join by Code.") }
      ]);
      return;
    }
    let failed = null;
    try {
      games = (await listGames()).filter(g => (!g.started || g.hotjoin) && listedBehind(g, menu, controlled));
    } catch (e) {
      failed = e;
      games = [];
    }
    const ours = g => g.version === version && g.mod === data;
    const ids = new Map(games.map(g => [g.id, describeListing(g, { version, data })]));
    const rows = games.map(g => ({
      key: g.id,
      label: g.name,
      parts: [
        (g.locked ? '* ' : '') + g.name + (g.started ? ownText(' (in battle)') : '') + (ours(g) ? '' : ownText(' (other version)')) + `  [${ids.get(g.id).label} #${ids.get(g.id).hash}]`,
        ownText(controlled.find(mode => mode.id === g.rules)?.name || '') || typeLabel(g.mode),
        `${g.players}/${g.slots}`,
        g.mode === 'galactic' ? campaignName(g.map) : mapName(g.map),
        ''
      ]
    }));
    const sig = JSON.stringify(rows) + !!failed;
    if (sig === shown) return;
    shown = sig;
    const list = dlg.list(
      'IDC_GAME_LIST',
      rows,
      row => {
        picked = games.find(g => g.id === row.key);
        if (picked) for (const line of detailLines(picked, { version, data })) say(line);
      },
      row => {
        picked = games.find(g => g.id === row.key);
        join();
      }
    );
    const els = dlg.ctl('IDC_GAME_LIST')?.querySelectorAll('.dlg-row') || [];
    rows.forEach((r, i) => els[i] && lay(els[i], r.parts));
    games.forEach((g, i) => els[i] && (els[i].title = detailLines(g, { version, data }).join('\n')));
    if (picked && games.some(g => g.id === picked.id)) list?.select(picked.id);
    else picked = null;
    if (failed) say(ownText('The game list could not be reached: ') + failed.message);
    else if (!games.length) say(T('TEXT_LAN_NO_GAMES', 'No games are open. Host one, or wait for one to appear.'));
  };
  // each list fetch is a paid lobby-service request: skip it while the page is hidden and catch up when it's shown
  const onShown = () => !document.hidden && refresh();
  const stop = () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onShown);
    hall.close();
    dlg.close();
  };
  if (!priv) {
    timer = setInterval(() => !document.hidden && refresh(), 10000);
    document.addEventListener('visibilitychange', onShown);
  }
  refresh();

  const enter = async (gameId, host, options = null, locked = false) => {
    if (busy) return;
    busy = true;
    storeName(myName());
    const net = new NetSession();
    let initialLogin = null;
    try {
      if (!host && locked) {
        const password = await askPassword();
        if (password === null) {
          busy = false;
          return;
        }
        initialLogin = await startRoomLogin(password);
      }
      if (host && options?.password) {
        const registration = net.protect(gameId, options.password);
        delete options.password;
        await registration;
      }
      await net.connect(gameId, { host, name: myName(), gated: true });
    } catch (e) {
      busy = false;
      say((host ? ownText('Could not open the game: ') : ownText('Could not join: ')) + e.message);
      return;
    }
    stop();
    const ok = await openStaging({
      initialLogin,
      net,
      host,
      name: myName(),
      maps,
      landMaps,
      customMaps,
      campaigns,
      factions,
      audio,
      version,
      data,
      launch,
      relaunch,
      quit,
      K,
      kind,
      options,
      back: () => {
        openMultiplayer({ maps, landMaps, customMaps, factions, audio, launch, relaunch, quit, back, version, kind, menu });
      }
    });
    if (!ok) {
      net.close();
      back();
    }
  };
  const byCode = async () => {
    if (busy) return;
    const text = await askJoinCode();
    if (text === null || !text.trim()) return;
    const id = parseJoinCode(text);
    if (!id) {
      say(ownText('That is not a join code.'));
      return;
    }
    say(ownText('Joining game ') + id + '…');
    enter(id, false);
  };
  const join = () => {
    if (priv) return byCode();
    if (!picked) {
      say(T('TEXT_LAN_SELECT_GAME', 'Pick a game from the list first.'));
      return;
    }
    if (picked.version !== version || picked.mod !== data) {
      say(ownText('That game runs a different version of the game or its data.'));
      return;
    }
    if (picked.players >= picked.slots) {
      say(ownText('That game is full.'));
      return;
    }
    enter(picked.id, false, null, picked.locked);
  };
  dlg.on(K.host, async () => {
    if (busy) return;
    const o = await hostOptions({ name: myName(), campaigns, maps, landMaps, customMaps, menu });
    if (o) enter(newGameId(), true, o);
  });
  if (K.refresh)
    dlg.on(K.refresh, () => {
      shown = '';
      refresh();
    });
  if (invited && /^[A-Za-z0-9_-]{6,32}$/.test(invited)) {
    try {
      const u = new URL(location.href);
      u.searchParams.delete('join');
      history.replaceState(null, '', u.pathname + '?' + u.searchParams.toString().replace(/=(&|$)/g, '$1'));
    } catch {}
    // an invite link only opens the lobby: joining (and with it the host's game and saved game) waits for a yes
    (async () => {
      const listed = await listGames().catch(() => []);
      const g = Array.isArray(listed) ? listed.find(x => x && x.id === invited) : null;
      const what = g ? ownText('Join "{name}", hosted by {host}?', { name: String(g.name).slice(0, 48), host: String(g.host).slice(0, 32) }) : ownText('Join the game you were invited to?');
      if (!(await confirmBox(what))) return;
      say(ownText('Joining the game you were invited to…'));
      enter(invited, false);
    })();
  }
  dlg.on(K.join, join);
  {
    const px = (el, k) => parseFloat(el.style[k]) || 0;
    const anchor = dlg.ctl(K.join),
      f = dlg.ctl('IDC_SET_FILTER_BUTTON');
    const rowOf = (top, skip) =>
      anchor ? [...anchor.parentNode.querySelectorAll('.dlg-btn')].filter(e => !skip.includes(e) && !e.hidden && Math.abs(px(e, 'top') - top) < 8) : [];
    let b = null;
    if (f && dlg.clone('IDC_SET_FILTER_BUTTON', 'IDC_SWR_JOIN_BY_CODE')) {
      f.hidden = true;
      b = dlg.ctl('IDC_SWR_JOIN_BY_CODE');
    } else if (anchor) {
      const row = rowOf(px(anchor, 'top'), []).sort((a, c) => px(a, 'left') - px(c, 'left'));
      let slot = null;
      for (let i = 1; i < row.length; i++) {
        const l = px(row[i - 1], 'left') + px(row[i - 1], 'width'),
          r = px(row[i], 'left');
        if (r - l >= 120 * dlg.kx && (!slot || r - l > slot.r - slot.l)) slot = { l, r };
      }
      if (slot && dlg.clone(K.join, 'IDC_SWR_JOIN_BY_CODE', slot.l + 10 * dlg.kx, null)) {
        b = dlg.ctl('IDC_SWR_JOIN_BY_CODE');
        b.style.width = slot.r - slot.l - 20 * dlg.kx + 'px';
      }
    }
    if (b) {
      b.classList.remove('off');
      b.hidden = false;
      const left = px(b, 'left');
      const row = rowOf(px(b, 'top'), [b, f]);
      const prev = Math.max(...row.map(e => px(e, 'left') + px(e, 'width')).filter(x => x <= left)),
        next = Math.min(...row.map(e => px(e, 'left')).filter(x => x >= left + px(b, 'width')));
      const gap = Number.isFinite(prev) ? left - prev : 10 * dlg.kx,
        want = Math.max(...row.map(e => px(e, 'width')));
      if (Number.isFinite(next) && Number.isFinite(want)) b.style.width = Math.max(px(b, 'width'), Math.min(want, next - gap - left)) + 'px';
      dlg.setText('IDC_SWR_JOIN_BY_CODE', () => ownText('Join by Code'));
      dlg.on('IDC_SWR_JOIN_BY_CODE', byCode);
    }
  }
  dlg.on(K.exit, () => {
    stop();
    back();
  });
  return true;
}

const CHEATS_BOX_OFFSET = 240;

// the host may keep a conquest listed and open while it runs: players take the open factions
function hotJoinBox(dlg, st) {
  const box = dlg.ctl('IDC_ALLOW_RANDOM_EVENTS');
  if (!box) return;
  if (!dlg.ctl('IDC_SWR_HOT_JOIN')) {
    const top = parseFloat(box.style.top) || 0,
      step = Math.max(20, (parseFloat(box.style.height) || 0) * 1.8),
      rows = dlg.ctl('IDC_SWR_GROUND_AUTORESOLVE') ? 2 : 1;
    dlg.clone('IDC_ALLOW_RANDOM_EVENTS', 'IDC_SWR_HOT_JOIN', null, top + (box.parentNode?._top || 0) + step * rows);
  }
  dlg.setText('IDC_SWR_HOT_JOIN', () => ownText('Hot join'));
  dlg.check('IDC_SWR_HOT_JOIN', !!st.hotjoin, on => {
    st.hotjoin = on;
  });
  cheatsBox(dlg, st);
}

// the host may let every player use the console cheats; it sits beside Hot join
function cheatsBox(dlg, st) {
  const hot = dlg.ctl('IDC_SWR_HOT_JOIN');
  if (!hot) return;
  if (!dlg.ctl('IDC_SWR_CHEATS'))
    dlg.clone(
      'IDC_SWR_HOT_JOIN',
      'IDC_SWR_CHEATS',
      (parseFloat(hot.style.left) || 0) + CHEATS_BOX_OFFSET * dlg.kx,
      (parseFloat(hot.style.top) || 0) + (hot.parentNode?._top || 0)
    );
  dlg.setText('IDC_SWR_CHEATS', () => ownText('Cheats'));
  dlg.check('IDC_SWR_CHEATS', !!st.cheats, on => {
    st.cheats = on;
  });
}

// the host may keep every playable faction nobody took in the conquest, run by the computer; it sits under Hot join
function everyFactionBox(dlg, st) {
  const hot = dlg.ctl('IDC_SWR_HOT_JOIN');
  if (!hot) return;
  if (!dlg.ctl('IDC_SWR_EVERY_FACTION'))
    dlg.clone(
      'IDC_SWR_HOT_JOIN',
      'IDC_SWR_EVERY_FACTION',
      null,
      (parseFloat(hot.style.top) || 0) + (hot.parentNode?._top || 0) + Math.max(20, (parseFloat(hot.style.height) || 0) * 1.8)
    );
  dlg.setText('IDC_SWR_EVERY_FACTION', () => ownText(EVERY_FACTION));
  const box = dlg.ctl('IDC_SWR_EVERY_FACTION');
  if (box) box.title = ownText('Factions nobody picked stay in as computer players instead of leaving the galaxy. Bigger, slower games.');
  dlg.check('IDC_SWR_EVERY_FACTION', !!st.everyFaction, on => {
    st.everyFaction = on;
  });
}
const EVERY_FACTION = 'All factions play (AI)';

async function campaignOptions(st, campaign) {
  const id = 'IDD_CAMPAIGN_ADVANCED_OPTIONS_DIALOG',
    dlg = await openDialog(id, { ...SCREEN, ...popCapRowsLayout((await loadDialogs())?.dialogs.get(id)) });
  if (!dlg) return false;
  const was = { ...st },
    C = db.constants,
    custom = !campaign || campaign.bool('Supports_Custom_Settings', true);
  const lo = campaign?.num('Min_Custom_Starting_Credits', 1000) ?? 1000,
    hi = Math.max(lo + 500, campaign?.num('Max_Custom_Starting_Credits', 20000) ?? 20000);
  const tlo = campaign?.num('Min_Custom_Tech_Level', 1) ?? 1,
    thi = Math.max(tlo, campaign?.num('Max_Custom_Tech_Level', 5) ?? 5),
    tsteps = thi - tlo + 1;
  const clamp = () => {
    st.credits = Math.max(lo, Math.min(hi, st.credits));
    st.tech = Math.max(tlo, Math.min(thi, st.tech));
    st.maxTech = Math.max(st.tech, Math.min(thi, st.maxTech));
  };
  const show = () => {
    clamp();
    dlg.slider('IDC_SKIRMISH_CREDITS_SLIDER', (st.credits - lo) / (hi - lo), v => {
      st.credits = Math.round((lo + v * (hi - lo)) / 500) * 500;
      dlg.setText('IDC_SKIRMISH_CREDITS_VALUE', st.credits.toLocaleString());
    });
    dlg.setText('IDC_SKIRMISH_CREDITS_VALUE', st.credits.toLocaleString());
    dlg.slider(
      'IDC_SKIRMISH_STARTING_TECH_LEVEL_SLIDER',
      tsteps > 1 ? (st.tech - tlo) / (tsteps - 1) : 0,
      v => {
        st.tech = tlo + Math.round(v * (tsteps - 1));
        if (st.maxTech < st.tech) {
          st.maxTech = st.tech;
          show();
        }
        dlg.setText('IDC_SKIRMISH_STARTING_TECH_LEVEL_VALUE', String(st.tech));
      },
      tsteps
    );
    dlg.setText('IDC_SKIRMISH_STARTING_TECH_LEVEL_VALUE', String(st.tech));
    dlg.slider(
      'IDC_SKIRMISH_MAX_TECH_LEVEL_SLIDER',
      tsteps > 1 ? (st.maxTech - tlo) / (tsteps - 1) : 0,
      v => {
        st.maxTech = Math.max(st.tech, tlo + Math.round(v * (tsteps - 1)));
        dlg.setText('IDC_SKIRMISH_MAX_TECH_LEVEL_VALUE', String(st.maxTech));
      },
      tsteps
    );
    dlg.setText('IDC_SKIRMISH_MAX_TECH_LEVEL_VALUE', String(st.maxTech));
    dlg.combo(
      'IDC_ALLOW_AUTORESOLVE_COMBO',
      [
        { value: 0, label: T('TEXT_ALLOW_AUTORESOLVE_ALWAYS', 'Always') },
        { value: 2, label: T('TEXT_ALLOW_AUTORESOLVE_ASK', 'Ask') }
      ],
      st.autoResolve,
      v => {
        st.autoResolve = +v;
      }
    );
    optionBoxes(dlg, st, T('TEXT_GROUND_AUTORESOLVE', 'Auto-resolve all ground battles'));
    hotJoinBox(dlg, st);
    everyFactionBox(dlg, st);
    popCapSliders(dlg, st);
    battleChecks(dlg, st);
  };
  for (const id of ['IDC_SKIRMISH_CREDITS_SLIDER', 'IDC_SKIRMISH_STARTING_TECH_LEVEL_SLIDER', 'IDC_SKIRMISH_MAX_TECH_LEVEL_SLIDER'])
    dlg.enable(id, custom);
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
      Object.assign(st, {
        credits: C.num('MP_Default_Credits', 6000),
        tech: C.num('MP_Default_Start_Tech_Level', 1),
        maxTech: C.num('MP_Default_Max_Tech_Level', 5),
        autoResolve: C.num('MP_Default_Allow_Auto_Resolve', 2) === 0 ? 0 : 2,
        battleModes: {},
        groundAutoResolve: false,
        randomEvents: true,
        landPopCap: 0,
        spacePopCap: 0,
        hotjoin: false,
        cheats: false,
        everyFaction: true
      });
      show();
    });
  });
}

async function confirmBox(question) {
  const dlg = await openDialog('IDD_DIALOG_BOX_QUIT_CONFIRM', SCREEN);
  if (!dlg) return confirm(question);
  dlg.setText('IDC_CAPTION', question);
  for (const id of ['IDC_USER_TEXT_STRING_1', 'IDC_USER_TEXT_STRING_2', 'IDC_USER_TEXT_STRING_3']) dlg.show(id, false);
  dlg.setText('IDC_DIALOG_BOX_BUTTON_LEFT', T('TEXT_BUTTON_YES', 'Yes'));
  dlg.setText('IDC_DIALOG_BOX_BUTTON_RIGHT', T('TEXT_BUTTON_NO', 'No'));
  return new Promise(done => {
    dlg.on('IDC_DIALOG_BOX_BUTTON_LEFT', () => {
      dlg.close();
      done(true);
    });
    dlg.on('IDC_DIALOG_BOX_BUTTON_RIGHT', () => {
      dlg.close();
      done(false);
    });
  });
}

async function pickSave(type, tell) {
  const dlg = await openDialog('IDD_LOAD_GAME_DIALOG', SCREEN);
  if (!dlg) return null;
  dlg.show('IDC_CHECK_RECORDINGS', false);
  const when = iso => {
    try {
      return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    } catch {
      return '';
    }
  };
  const rows = async () =>
    (await listSaves())
      .filter(s => s.mp && s.mp.type === type)
      .map(s => ({
        key: s.id,
        label: s.name,
        note: `${s.mp.slots
          .filter(x => x.human)
          .map(x => x.name || '?')
          .join(', ')}   ${when(s.saved)}`
      }));
  return new Promise(done => {
    let list = null;
    const finish = v => {
      dlg.close();
      done(v);
    };
    const pick = () => {
      const on = !!list?.selected();
      dlg.enable('IDC_LOAD_GAME_BUTTON', on);
      dlg.enable('IDC_DELETE_GAME_BUTTON', on);
    };
    const refresh = async () => {
      list = dlg.list('IDC_SAVE_GAME_LIST', await rows(), pick, row => finish(row.key));
      pick();
    };
    dlg.on('IDC_LOAD_GAME_BUTTON', () => {
      const cur = list?.selected();
      if (cur) finish(cur.key);
    });
    dlg.on('IDC_LOAD_CANCEL_BUTTON', () => finish(null));
    dlg.on('IDC_DIALOG_CLOSE_BUTTON', () => finish(null));
    dlg.on('IDC_DELETE_GAME_BUTTON', async () => {
      const cur = list?.selected();
      if (cur && (await confirmBox(T('TEXT_DELETE_CONFIRM', 'Delete saved game?')))) {
        await deleteSave(cur.key);
        refresh();
      }
    });
    const c = dlg.def.controls.find(x => x.id === 'IDC_SAVE_GAME_LIST'),
      like = dlg.ctl('IDC_LOAD_CANCEL_BUTTON');
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.swrsave,.json,application/json';
    file.hidden = true;
    dlg.el.appendChild(file);
    file.onchange = async () => {
      const f = file.files[0];
      file.value = '';
      if (!f) return;
      try {
        const { id, snap } = await importSaveFile(f);
        if (!snap.multiplayer || snap.multiplayer.type !== type)
          tell(snap.multiplayer ? ownText('That save is of another game type.') : ownText('That save is not of a multiplayer game.'));
        await refresh();
        list?.select(id);
        pick();
      } catch (e) {
        tell(e.message);
      }
    };
    if (c && like) {
      const b = like.cloneNode(true);
      b.style.left = c.x + c.w - 150 * dlg.kx + 'px';
      b.style.top = '38px';
      b.style.width = 150 * dlg.kx + 'px';
      b.firstChild.textContent = ownText('Import');
      b.classList.remove('off');
      b.onclick = () => file.click();
      dlg.el.appendChild(b);
    }
    refresh();
  });
}

async function openStaging(args) {
  const {
    net,
    host,
    name,
    maps,
    landMaps = [],
    customMaps = { space: [], land: [] },
    campaigns = [],
    factions,
    audio,
    version,
    data,
    launch,
    relaunch,
    quit,
    back,
    K,
    kind,
    options = null,
    resume = null
  } = args;
  const offs = [];
  const track = (ev, fn) => {
    const off = net.on(ev, fn);
    offs.push(off);
    return off;
  };
  let kept = null;
  const again = state => {
    if (host) net.broadcast({ k: 'rehost' });
    quit();
    openStaging({ ...args, resume: state }).then(ok => {
      if (!ok) {
        net.close();
        back();
      }
    });
  };
  const netFor = () => {
    const n = { session: net, me: net.id, relaunch };
    if (!quit) return n;
    if (host) n.rehost = () => again(kept);
    else {
      const off = net.on('message', (from, m) => {
        if (m.k === 'rehost' && from === 0) {
          off();
          again(null);
        }
      });
    }
    return n;
  };
  const instant = (initial = null, resumed = null) =>
    openInstantBattle({
      maps: [...maps, ...customMaps.space.filter(m => !maps.includes(m)), ...dynamicMaps()],
      factions,
      audio,
      start: (setup, hot = null) =>
        launch({ ...setup, net: { ...netFor(), ...(setup.spectators ? { spectators: setup.spectators } : {}), ...(hot ? { hot } : {}) } }),
      mp: {
        session: net,
        host,
        name,
        gameName: options?.name || `${name}'s game`,
        version,
        data,
        kind,
        invites: host ? inviteLines(net.gameId, kind) : null,
        initial,
        resume: resumed,
        started: ib => {
          kept = { ib };
        },
        back
      }
    });
  if (host && (resume?.ib || (!resume && options?.type === 'instant'))) return instant(null, resume?.ib || null);
  const stagingType = resume?.st?.type || options?.type;
  const paired = host && planetaryType(stagingType);
  const layout = host && stagingType === 'planetary' ? battlefrontLayout((await loadDialogs())?.dialogs.get(K.staging)) : {};
  const dlg = await openDialog(K.staging, { ...SCREEN, modal: false, ...layout });
  if (!dlg) return false;
  for (const id of K.stagingOff) dlg.enable(id, false);
  const fLabel = f => T(db.faction(f).str('Text_ID'), f);
  const mapName = mapTitle;
  const factionsFor = [factions[0], factions.find(f => f !== factions[0]) || factions[0]];
  for (let t = 2; t < MAX_TEAMS; t++) factionsFor.push(factions[t % factions.length]);

  const isLand = m => !st.groundMaps?.includes(m) && (landMaps.includes(m) || mapHeader(m)?.kind === 1);
  const mapPlayers = { get: m => mapHeader(m)?.players || 0 };
  const loadAllPlayers = Promise.resolve();
  const kindLabel = m => (isLand(m) ? T('TEXT_GAME_TYPE_TEAM_LAND', 'Land') : T('TEXT_GAME_TYPE_TEAM_SPACE', 'Space'));
  const C = db.constants,
    campaignOf = n => campaigns.find(c => c.name.toUpperCase() === String(n).toUpperCase()),
    playableCampaigns = campaigns.filter(c => !c.heading);
  const allPlayable = [...db.factions.values()].filter(f => f.bool('Is_Playable')).map(f => f.name);
  const sidesOf = n => campaignOf(n)?.factions || allPlayable;
  const type0 = options?.type || 'space';
  let st = {
    type: type0,
    ...(options?.rules ? { rules: options.rules, rulesName: options.rulesName, battles: options.battles, ...(options.smallestMap ? { smallestMap: options.smallestMap } : {}), ...(options.largestMap ? { largestMap: options.largestMap } : {}) } : {}),
    name: options?.name || `${name}'s game`,
    mapFile:
      type0 === 'campaign'
        ? playableCampaigns[0]?.name
        : planetaryType(type0)
          ? null
          : type0 === 'land'
            ? landMaps[0]
            : type0 === 'control'
              ? landMaps.find(controlMap) || landMaps[0]
              : maps.find(m => /KUAT/i.test(m)) || maps[0],
    teamFactions: factionsFor,
    credits: type0 === 'campaign' ? C.num('MP_Default_Credits', 6000) : 6000,
    popCap: 0,
    fog: true,
    shooter: type0 === 'planetary',
    preBuilt: true,
    tech: C.num('MP_Default_Start_Tech_Level', 1),
    maxTech: C.num('MP_Default_Max_Tech_Level', 5),
    autoResolve: C.num('MP_Default_Allow_Auto_Resolve', 2) === 0 ? 0 : 2,
    groundAutoResolve: false,
    randomEvents: true,
    landPopCap: 0,
    spacePopCap: 0,
    cheats: false,
    everyFaction: true
  };
  const campaign = () => st.type === 'campaign';
  // The staging dialogs leave the ninth row for Add Slot and scrolling.
  const visibleRows = Math.min(rowsOf(dlg) || ROWS, ROWS);
  let slots = Array.from({ length: visibleRows }, (_, i) => ({
    kind: i === 0 ? 'human' : i === 1 ? 'open' : 'closed',
    peer: i === 0 ? 0 : null,
    name: i === 0 ? name : '',
    team: i % 2,
    color: PALETTE[i],
    auto: true,
    ready: false,
    faction: slotFaction(sidesOf(st.mapFile), i)
  }));
  if (host && resume?.st) {
    st = resume.st;
    slots = resume.slots.map(x =>
      x.kind === 'human' && x.peer !== 0 ? { ...x, kind: 'open', peer: null, was: x.name, name: '', ready: false } : { ...x, ready: false }
    );
  }
  const chat = [];
  let told = '';
  let left = false;

  const note = document.createElement('div');
  note.className = 'dlg-txt';
  {
    const ctl = id => dlg.def.controls.find(c => c.id === id),
      edit = ctl(K.stagingEdit),
      start = ctl(K.start);
    const top = edit ? edit.y + edit.h : 640,
      h = Math.max(12, (start ? start.y : top + 16) - top);
    note.style.cssText = `position:absolute;left:${edit ? edit.x : 10 * dlg.kx}px;top:${top}px;width:${edit ? edit.w : 930 * dlg.kx}px;height:${h}px;line-height:${h}px;text-align:center;color:#ff6a5a;font-size:11px;overflow:hidden;text-overflow:ellipsis`;
  }
  dlg.el.appendChild(note);
  const addChat = (who, text, link = null) => {
    chat.push({ key: chat.length, label: who ? `${who}: ${text}` : ownLine(text), link });
    if (chat.length > 200) chat.shift();
    dlg.list(K.stagingChat, chat, row => {
      if (!row.link) return;
      const fallback = () => {
        const t = document.createElement('textarea');
        t.value = row.link;
        t.style.cssText = 'position:fixed;opacity:0';
        document.body.appendChild(t);
        t.select();
        let ok = false;
        try {
          ok = document.execCommand('copy');
        } catch {}
        t.remove();
        addChat('', ok ? ownText('Copied: ') + row.link : ownText('Copy it by hand: ') + row.link);
      };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(row.link).then(() => addChat('', ownText('Copied: ') + row.link), fallback);
      else fallback();
    });
    dlg.ctl(K.stagingChat)?.querySelector('.dlg-row:last-child')?.scrollIntoView({ block: 'nearest' });
  };
  const leave = why => {
    if (left) return;
    left = true;
    clearInterval(beat);
    stopWatching();
    net.close();
    dlg.close();
    if (why) alert(ownLine(why));
    back();
  };

  const humans = () => slots.filter(s => s.kind === 'human');
  const listingMeta = () => ({
    name: st.name,
    host: name,
    map: st.mapFile,
    mode: campaign() ? 'galactic' : st.type === 'control' || planetaryType(st.type) ? st.type : isLand(st.mapFile) ? 'land' : 'space',
    rules: st.rules || '',
    locked: net.locked,
    players: humans().length,
    slots: slots.filter(s => s.kind === 'human' || s.kind === 'open').length,
    version,
    mod: data,
    content: listingContent(contentNow(), { listLocal: listLocalPref() })
  });
  const listing = () => kind !== 'lan' && net.setListing(listingMeta());
  const single = () => campaign() && !!campaignOf(st.mapFile)?.variants,
    menuEntry = () => campaign() && !!campaignOf(st.mapFile)?.menu;
  const lead = () => slots.find(s => s.kind === 'human' && s.peer === 0)?.faction;
  // A loaded campaign: seats can be added and players may change sides, to any side of the saved galaxy. A side no
  // seat plays goes to the computer when the game starts.
  const campaignSave = () => campaign() && !!st.save;
  const sideChoices = () => (campaignSave() && st.save.sides?.length ? st.save.sides : sidesOf(st.mapFile));
  const together = () => {
    if (!menuEntry() || st.save) return;
    for (const s of slots) if (s.kind === 'human' && lead()) s.faction = lead();
  };
  // The scripts of the host's mods run in the game for everyone, so everyone is told which.
  let modsTold = '';
  const tellMods = () => {
    const names = (Array.isArray(st.mods) ? st.mods : []).slice(0, 20).map(mod => cleanName(mod, '')).filter(Boolean).join(', ');
    if (!names || names === modsTold) return;
    modsTold = names;
    addChat('', ownText("Mods with scripts of their own in this game: {names}. They run on the host's computer, for all players.", { names }));
  };
  const publish = () => {
    if (manyTeams() && !isDynamic(st.mapFile)) {
      st.mapFile = dynamicMaps()[1];
      fillMaps();
      addChat('', ownText('Battles with more than two teams are played on a Dynamic Map.'));
    }
    together();
    for (const s of slots) if (s.team === SPECTATOR_TEAM && (campaign() || s.kind !== 'human')) s.team = 0;
    autoColors(
      slots.filter(s => s.kind !== 'closed' && s.kind !== 'open' && s.team !== SPECTATOR_TEAM),
      st.teamFactions,
      PALETTE
    );
    net.broadcast({ k: 'state', st, slots });
    listing();
    render();
  };
  const unready = () => {
    for (const s of slots) if (s.peer !== 0) s.ready = false;
  };
  const spaceTeams = () => !campaign() && !planetaryType(st.type) && !isLand(st.mapFile);
  const hotjoinOn = () => st.type !== 'planetaryRTS' && !!st.hotjoin;
  const teamCount = () => (spaceTeams() ? MAX_TEAMS : 2);
  const usedTeams = () =>
    [...new Set(slots.filter(s => s.kind !== 'closed' && s.kind !== 'open' && s.team !== SPECTATOR_TEAM).map(s => s.team))].sort(
      (a, b) => a - b
    );
  const manyTeams = () => spaceTeams() && usedTeams().length > 2;
  if (host) {
    const chatGate = rateGate(CHAT_BURST, CHAT_RATE);
    track('message', (from, m) => {
      const i = slots.findIndex(s => s.kind === 'human' && s.peer === from);
      if (m.k === 'hello') {
        const refusal = helloRefusal(m, data, version);
        if (refusal) {
          net.send(from, { k: 'refuse', why: refusal });
          setTimeout(() => net.kick(from), 300);
          return;
        }
        if (!net.passwordAccepted(from, m)) return;
        if (slots.some(s => s.kind === 'human' && s.peer === from)) return;
        const who = cleanName(m.name);
        const free = slots.find(s => s.kind === 'open' && s.was && s.was === who) || slots.find(s => s.kind === 'open');
        if (!free) {
          net.send(from, { k: 'refuse', why: 'The game is full.' });
          setTimeout(() => net.kick(from), 300);
          return;
        }
        Object.assign(free, { kind: 'human', peer: from, name: who, ready: false, auto: !free.saved });
        net.admit(from);
        if (single() && lead() && !free.saved) free.faction = lead();
        unready();
        publish();
        addChat('', ownText('{name} joined the game.', { name: free.name }));
        net.broadcast({ k: 'chat', name: '', text: `${free.name} joined the game.` });
      } else if (i < 0) return;
      else if (m.k === 'take') {
        if (take(i, m.slot)) {
          unready();
          publish();
        }
      } else if (m.k === 'mine') {
        const s = slots[i];
        if (campaignSave()) {
          if (typeof m.faction === 'string' && st.save.sides.includes(m.faction)) s.faction = m.faction;
          unready();
          publish();
          return;
        }
        if (s.saved) return;
        if (Number.isInteger(m.team) && ((m.team >= 0 && m.team < teamCount()) || (m.team === SPECTATOR_TEAM && !campaign())))
          s.team = m.team;
        if (typeof m.faction === 'string' && campaign() && menuEntry()) {
        } else if (typeof m.faction === 'string' && campaign() && sidesOf(st.mapFile).includes(m.faction)) s.faction = m.faction;
        else if (typeof m.faction === 'string' && factions.includes(m.faction)) st.teamFactions[s.team] = m.faction;
        if (typeof m.color === 'string' && /^#[0-9a-f]{6}$/i.test(m.color)) {
          s.color = m.color;
          s.auto = false;
        }
        unready();
        publish();
      } else if (m.k === 'ready') {
        slots[i].ready = !!m.on;
        publish();
      } else if (m.k === 'chat' && chatGate(from)) {
        const text = String(m.text || '').slice(0, 200);
        if (text) {
          addChat(slots[i].name, text);
          net.broadcast({ k: 'chat', name: slots[i].name, text });
        }
      }
    });
    track('listing', (ok, why) => addChat('', listingNote(ok, why)));
    track('leave', peer => {
      const s = slots.find(x => x.kind === 'human' && x.peer === peer);
      if (!s) return;
      addChat('', ownText('{name} left the game.', { name: s.name }));
      net.broadcast({ k: 'chat', name: '', text: `${s.name} left the game.` });
      Object.assign(s, { kind: 'open', peer: null, name: '', ready: false });
      publish();
    });
  } else {
    const hello = fields => net.send(0, { k: 'hello', name, version, data, math: browserMath(), ...fields });
    let asking = false;
    let loadingMatch = false;
    let login = args.initialLogin;
    delete args.initialLogin;
    let awaitingPrompt = !!login;
    const requestPassword = async () => {
      if (asking || left || login) return;
      asking = true;
      try {
        const password = await askPassword();
        if (left) return;
        if (password === null) return leave(null);
        login = await startRoomLogin(password);
        if (!left) hello({ login: login.login });
      } catch {
        leave(ownText('Could not start the secure password check.'));
      } finally {
        asking = false;
      }
    };
    const forgetLogin = () => {
      login = null;
      awaitingPrompt = false;
    };
    offs.push(forgetLogin);
    const offMessage = track('message', (from, m) => {
      if (from !== 0) return;
      if (m.k === 'state' || m.k === 'refuse' || m.k === 'kicked') forgetLogin();
      if (m.k === 'state' && m.ib) {
        if (left) return;
        left = true;
        offMessage();
        offClosed();
        dlg.close();
        instant(m.ib);
        return;
      }
      if (m.k === 'state') {
        st = m.st;
        slots = Array.isArray(m.slots) ? m.slots : [];
        for (const s of slots) if (s && typeof s === 'object') for (const k of ['name', 'was']) if (s[k]) s[k] = cleanName(s[k], '');
        render();
        tellMods();
        showSetupScreen();
      } else if (m.k === 'chat') addChat(cleanName(m.name, ''), m.text);
      else if (m.k === 'refuse') leave(m.why);
      else if (m.k === 'password') {
        if (m.wrong) addChat('', T('TEXT_BAD_PASSWORD', 'The password is not right.'));
        if (awaitingPrompt) {
          awaitingPrompt = false;
          hello({ login: login.login });
        } else requestPassword();
      } else if (m.k === 'challenge' && login && !awaitingPrompt && !left) {
        const proof = login.finish(m.response);
        login = null;
        hello({ proof });
      } else if (m.k === 'kicked') leave(ownText('The host removed you from the game.'));
      else if (m.k === 'hot' || m.k === 'start') {
        if (left || started || loadingMatch) return;
        const joining = m.k === 'hot';
        if (joining ? !st.hot : !slots.find(slot => slot.kind === 'human' && slot.peer === net.id)?.ready) return;
        const needsSave = joining ? !(m.setup?.shooter || m.setup?.spaceShooter) || m.setup?.mode === 'galactic' : !!st.save;
        // An instant battle advertises its open seats through the space staging screen.
        const instant = joining && st.type === 'space' && m.setup?.type === 'instant';
        if (needsSave !== (m.save !== undefined) || (!instant && m.setup?.type !== st.type) || !validMatchSetup(m.setup, st.cheats, null, net.id))
          return leave(ownText('The match settings do not agree with the lobby.'));
        if (joining && m.epoch !== undefined && (!Number.isSafeInteger(m.epoch) || m.epoch < 0)) return;
        if (m.save === undefined) return begin(m.setup);
        loadingMatch = true;
        note.textContent = joining ? ownText('Joining the battle...') : ownText('Opening the saved game...');
        unpackMatchSave(m.save, m.setup).then(
          snapshot => {
            if (left || started) return;
            const restore = snapshot.mode === 'galactic' ? snapshot.galaxy : snapshot;
            begin({ ...m.setup, restore }, joining ? m.epoch : 0, joining ? m.gen : 0);
          },
          error => leave(ownText('The saved game could not be read: ') + error.message)
        );
      }
    });
    // said again until the host answers: a hot-join host may still be loading its battle
    hello();
    const helloAgain = setInterval(hello, 4000);
    track('message', () => clearInterval(helloAgain));
    offs.push(() => clearInterval(helloAgain));
  }
  const offClosed = track('closed', why => {
    if (!started) leave(why === 'host left' ? ownText('The host closed the game.') : ownText('The connection to the game was lost (') + why + ').');
  });

  let loaded = null;
  const AI_KINDS = ['easy', 'medium', 'hard'];
  const wasLabel = (s, label) => (s.was && s.was !== s.name ? `${label} (was ${s.was})` : label);
  const take = (from, to) => {
    const a = slots[from],
      b = slots[to];
    if (!st.save || !a || !b || a === b || a.kind !== 'human' || b.kind !== 'open') return false;
    Object.assign(b, { kind: 'human', peer: a.peer, name: a.name, ready: false });
    Object.assign(a, { kind: 'open', peer: null, name: '', ready: false });
    return true;
  };
  const freshSlots = () => {
    const people = humans().sort((a, b) => a.peer - b.peer),
      sides = sidesOf(st.mapFile);
    slots = Array.from({ length: Math.max(visibleRows, people.length) }, (_, i) => ({
      kind: i < people.length ? 'human' : i === people.length ? 'open' : 'closed',
      peer: people[i]?.peer ?? null,
      name: people[i]?.name || '',
      team: i % 2,
      color: PALETTE[i],
      auto: true,
      ready: false,
      faction: slotFaction(sides, i)
    }));
  };
  const dropSave = () => {
    if (!st.save) return;
    st.save = null;
    loaded = null;
    freshSlots();
    addChat('', ownText('A new game: the saved game is put away.'));
  };
  const useSave = async id => {
    const snap = await getSave(id);
    const why = !snap
      ? ownText('That save could not be read.')
      : validate(snap) ||
        (!snap.multiplayer
          ? ownText('That save is not of a multiplayer game.')
          : snap.multiplayer.type !== st.type
            ? ownText('That save is of another game type.')
            : null);
    if (why) {
      addChat('', why);
      return;
    }
    const base = snap.setup,
      mp = snap.multiplayer;
    if (!matchesSnapshot(snap, { ...base, mode: snap.mode, type: st.type })) {
      addChat('', ownText('That multiplayer save has invalid match data.'));
      return;
    }
    if (campaign()) {
      const want = String(base.campaign).toUpperCase();
      if (!(await loadCampaignData()).campaigns.has(want)) {
        addChat('', ownText('The campaign of that save is not in this game data.'));
        return;
      }
      st.mapFile =
        campaigns.find(c => c.name.toUpperCase() === want || c.variants?.some(v => v.name.toUpperCase() === want))?.name || base.campaign;
      const o = base.options || {};
      Object.assign(st, {
        credits: o.credits ?? st.credits,
        tech: o.tech ?? st.tech,
        maxTech: o.maxTech ?? st.maxTech,
        autoResolve: o.autoResolve ?? st.autoResolve,
        // a save from before the option keeps the old prompt until the host turns it on
        groundAutoResolve: o.groundAutoResolve ?? false,
        randomEvents: o.randomEvents ?? true,
        battleModes: o.battleModes || {},
        landPopCap: o.landPopCap ?? 0,
        spacePopCap: o.spacePopCap ?? 0
      });
    } else {
      const knownMap = isDynamic(base.mapFile)
        ? !!parseDynamic(base.mapFile)
        : [maps, landMaps, customMaps.space, customMaps.land].some(list => list.includes(base.mapFile));
      if (!knownMap) {
        addChat('', ownText('The map of that save is not in this game data.'));
        return;
      }
      Object.assign(st, {
        mapFile: isDynamic(base.mapFile) ? adoptDynamic(base.mapFile) : base.mapFile,
        teamFactions: base.teamFactions.slice(),
        credits: base.credits,
        popCap: base.popCap,
        fog: base.fog !== false,
        preBuilt: base.preBuilt !== false
      });
    }
    const people = humans().sort((a, b) => a.peer - b.peer);
    slots = mp.slots.map((x, i) => ({
      kind: x.human ? 'open' : AI_KINDS.includes(x.difficulty) ? x.difficulty : 'medium',
      peer: null,
      name: '',
      team: x.team ?? i % 2,
      color: String(x.color || PALETTE[i % PALETTE.length]).toLowerCase(),
      auto: false,
      ready: false,
      faction: x.faction,
      was: x.human ? x.name || `Player ${i + 1}` : '',
      saved: true
    }));
    const own = h => slots.some(s => s.was === h.name);
    for (const h of [...people.filter(own), ...people.filter(h => !own(h))]) {
      const t =
        slots.find(s => s.kind === 'open' && s.was === h.name) || slots.find(s => s.kind === 'open') || slots.find(s => s.kind !== 'human');
      if (t) Object.assign(t, { kind: 'human', peer: h.peer, name: h.name, ready: false });
      else {
        net.send(h.peer, { k: 'refuse', why: 'The saved game the host loaded has no room for you.' });
        setTimeout(() => net.kick(h.peer), 300);
      }
    }
    loaded = snap;
    st.save = { id, name: snap.name, ...(campaign() ? { sides: savedSides(snap) } : {}) };
    if (campaign()) {
      addChat('', ownText('Loaded "{name}". Each slot keeps its side unless its player picks another, also one to share in co-op.', { name: snap.name }));
      addChat('', ownText('More slots can be added. A side nobody plays is taken over by the computer. Pick a map to start a new game instead.'));
    } else addChat('', ownText('Loaded "{name}". Each slot keeps its side; whoever takes a slot plays it. Pick a map to start a new game instead.', { name: snap.name }));
    unready();
    publish();
    fillMaps();
  };
  // the playable sides of a saved galaxy, the ones its seats played first
  const savedSides = snap => {
    const sides = [...snap.multiplayer.slots, ...(snap.galaxy?.players || [])]
      .map(p => db.faction(p.faction))
      .filter(f => f?.bool('Is_Playable') && !f.bool('Is_Neutral'))
      .map(f => f.name);
    return [...new Set(sides)];
  };
  // A saved slot left open is played by the computer, as a side nobody picks is; open and closed slots added to a
  // loaded campaign are dropped (they come after the saved ones, so the saved seats keep their places).
  const savedSeat = s => s.kind !== 'closed' && (s.kind !== 'open' || (campaignSave() && s.saved));
  const startSaved = async () => {
    const snap = loaded,
      base = snap.setup;
    const players = slots.filter(savedSeat).map((s, i) => {
      const p = { ...(base.players[i] || {}) };
      for (const k of ['peer', 'peers', 'name', 'left', 'difficulty']) delete p[k];
      if (campaign()) p.faction = s.faction;
      if (s.kind === 'human') return { ...p, human: true, peer: s.peer, name: s.name, color: s.color, auto: false };
      const savedDifficulty = snap.multiplayer.slots[i]?.difficulty,
        difficulty = AI_KINDS.includes(s.kind) ? s.kind : AI_KINDS.includes(savedDifficulty) ? savedDifficulty : 'medium';
      return { ...p, human: false, difficulty, color: s.color, auto: false };
    });
    const saver = snap.multiplayer.saver;
    const setup = {
      ...base,
      mode: snap.mode,
      type: st.type,
      cheats: st.cheats === true,
      players,
      seed: crypto.getRandomValues(new Uint32Array(1))[0],
      // the saver's camera, for whoever plays that seat on the same side
      restoreSlot: players[saver] && players[saver].faction === base.players[saver]?.faction ? saver : -1,
      spaceWorker: !new URLSearchParams(location.search).has('nospaceworker')
    };
    note.textContent = ownText('Sending the saved game to the players...');
    await shareDynamicMap(setup);
    const save = await packSave(snap);
    await tellPiloting(setup);
    net.setListing(null);
    net.broadcast({ k: 'start', setup, save });
    begin({ ...setup, restore: snap.mode === 'galactic' ? snap.galaxy : snap });
  };
  let fillMaps = () => {},
    stopWatching = () => {};

  const mine = () => slots.findIndex(s => s.kind === 'human' && s.peer === net.id);
  const previews = new Map();
  const seeds = seedBar({
    get: () => st.mapFile,
    set: next => {
      if (!host) return;
      dropSave();
      st.mapFile = next;
      unready();
      publish();
      fillMaps();
    },
    readonly: () => !host,
    sound: () => audio?.play?.('GUI_Button_Press_2_SFX'),
    compact: true
  });
  dockSeedBar(dlg, seeds);
  const starts = startMarks(dlg, team => `${T('TEXT_MP_TEAM_NUMBER', 'Team')} ${team + 1}`);
  const preview = async m => {
    seeds.update();
    const teams = Math.max(2, usedTeams().length),
      key = isDynamic(m) ? `${m}|${teams}` : m;
    if (!previews.has(key))
      previews.set(
        key,
        loadMapPreview(m, { teams })
          .then(cv => (cv ? cv.toDataURL() : ''))
          .catch(() => '')
      );
    const url = await previews.get(key);
    if (st.mapFile !== m) return;
    dlg.setImage('IDC_IMAGE', url);
    const used = usedTeams();
    starts.show(m, key, { teams }, team => st.teamFactions?.[isDynamic(m) ? (used[team] ?? team) : team]);
  };
  dlg.enable('IDC_LOAD_GAME', host && st.type !== 'planetaryRTS');
  for (const id of ['IDC_STAGING_MAP_LIST', 'IDC_SELECT_OFFICIAL_MAPS', 'IDC_SELECT_CUSTOM_MAPS']) dlg.show(id, host);
  for (const id of ['IDC_GAME_OPTIONS_CLIENT_DISPLAY_LEFT', 'IDC_GAME_OPTIONS_CLIENT_DISPLAY_RIGHT']) dlg.show(id, !host);
  if (!host) dlg.enable('IDC_SELECT_OPTIONS', false);
  if (paired) {
    const told = () => {
      dropSave();
      unready();
      publish();
    };
    delete st.groundMaps;
    fillMaps = planetaryMapPicker(dlg, st, { land: landMaps, space: maps }, customMaps, told);
    // a mode that can be fought over land maps shows those while its settings ask for it
    const mode = st.rules && (await controlModes(null).catch(() => [])).find(({ id }) => id === st.rules);
    if (mode?.ground)
      stopWatching = watchGrounds(() => mode, groundMaps => {
        st.groundMaps = groundMaps || undefined;
        fillMaps();
        told();
      });
  } else if (host) {
    const byName = (a, b) => a.name.localeCompare(b.name);
    const row = m => ({
      key: m,
      name: mapName(m),
      label: `${mapPlayers.get(m) ? `(${mapPlayers.get(m)}) ` : ''}${mapName(m)} (${kindLabel(m)})`
    });
    let custom = false;
    const pool = () => (custom ? customMaps : { space: maps, land: landMaps });
    // The mod's own multiplayer campaigns come first in their own order (Sort_Order), tagged as official; the
    // single-player conquests offered with them (or instead of them) follow by name, untagged, since they play in
    // multiplayer here as well.
    const campaignRows = () => {
      const row = c => ({ key: c.name, name: c.label, label: c.official ? `${c.label}  [${OFFICIAL_MP_TAG}]` : c.label });
      return [...campaigns.filter(c => !c.variants).map(row), ...campaigns.filter(c => c.variants).map(row).sort(byName)];
    };
    const rows = () => {
      const P = pool();
      return campaign()
        ? campaignRows()
        : st.type === 'land'
          ? P.land.map(row).sort(byName)
          : st.type === 'control'
            ? P.land.filter(controlMap).map(row).sort(byName)
            : st.type === 'space'
              ? [...(custom ? [] : dynamicMaps().map(row)), ...P.space.map(row).sort(byName)]
              : [...P.space.map(row).sort(byName), ...P.land.map(row).sort(byName)];
    };
    let filling = false;
    const fill = () => {
      filling = true;
      dlg
        .list('IDC_STAGING_MAP_LIST', rows(), r => {
          if (!filling && campaign() && campaignOf(r.key)?.heading) {
            queueMicrotask(fill);
            return;
          }
          if (!filling && (st.mapFile !== r.key || st.save)) {
            dropSave();
            st.mapFile = r.key;
            if (campaign()) {
              const sides = sidesOf(r.key);
              slots.forEach((s, i) => {
                if (!sides.includes(s.faction)) s.faction = slotFaction(sides, i);
              });
            }
            unready();
            publish();
          }
        })
        .select(st.mapFile);
      filling = false;
      dlg.ctl('IDC_STAGING_MAP_LIST')?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    };
    fill();
    fillMaps = fill;
    const showCustom = on => {
      if (custom === on || campaign()) return;
      custom = on;
      const list = rows();
      if (!list.some(r => r.key === st.mapFile)) {
        dropSave();
        st.mapFile = list[0]?.key || null;
        unready();
        publish();
      }
      fill();
    };
    dlg.on('IDC_SELECT_OFFICIAL_MAPS', () => showCustom(false));
    dlg.on('IDC_SELECT_CUSTOM_MAPS', () => showCustom(true));
    loadAllPlayers.then(() => {
      if (dlg.el.isConnected) fill();
    });
  }
  if (!host) dlg.setText(K.start, T('TEXT_BUTTON_ACCEPT', 'Accept'));

  const extraRows = [];
  const kinds = [
    ['open', T('TEXT_OPEN_PLAYER', 'Open')],
    ['closed', T('TEXT_NO_PLAYER', 'Closed')],
    ['easy', T('TEXT_EASY_AI_PLAYER', 'Easy AI')],
    ['medium', T('TEXT_MEDIUM_AI_PLAYER', 'Medium AI')],
    ['hard', T('TEXT_HARD_AI_PLAYER', 'Hard AI')]
  ];
  const render = () => {
    const me = mine();
    autoColors(
      slots.filter(s => s.kind !== 'closed' && s.kind !== 'open' && s.team !== SPECTATOR_TEAM),
      st.teamFactions,
      PALETTE
    );
    for (let r = 0; r < win.rows; r++) {
      const i = win.off + r,
        s = slots[i];
      for (const k of ['NAME', 'FACTION', 'COLOR', 'TEAM']) dlg.show(`IDC_PLAYER_${k}_${r}`, !!s);
      if (!s) {
        const mark = dlg.ctl(`IDC_ACCEPT_PLAYER_${r}`);
        if (mark) mark.hidden = true;
        continue;
      }
      const filled = s.kind !== 'closed' && s.kind !== 'open';
      const editable = host ? s.kind !== 'human' || s.peer === 0 || true : i === me;
      if (s.kind === 'human') {
        const opts = [{ value: 'me', label: wasLabel(s, s.name) }];
        if (host && s.peer !== 0) opts.push({ value: 'kick', label: T('TEXT_KICK', 'Kick') });
        dlg.combo(`IDC_PLAYER_NAME_${r}`, opts, 'me', v => {
          if (v === 'kick') net.kick(s.peer);
        });
        dlg.enable(`IDC_PLAYER_NAME_${r}`, host && s.peer !== 0);
      } else {
        const opts = kinds
          .filter(([value]) => !(s.saved && value === 'closed'))
          .filter(([value]) => host || value === s.kind)
          .map(([value, label]) => ({ value, label: wasLabel(s, label) }));
        // a saved game's slot, or an open slot of a running hot-join battle
        const free = s.kind === 'open' && ((!!st.save && me >= 0) || (!host && !!st.hot));
        if (free) opts.push({ value: 'take', label: ownText('Take this slot') });
        dlg.combo(`IDC_PLAYER_NAME_${r}`, opts, s.kind, v => {
          if (v === 'take') {
            if (host) {
              if (take(me, i)) {
                unready();
                publish();
              }
            } else net.send(0, { k: 'take', slot: i });
            return;
          }
          if (host) {
            s.kind = v;
            unready();
            publish();
          } else render();
        });
        dlg.enable(`IDC_PLAYER_NAME_${r}`, host || free);
      }
      const change = (what, v) => {
        if (host) {
          if (what === 'faction' && campaign()) s.faction = v;
          else if (what === 'faction') st.teamFactions[s.team] = v;
          else if (what === 'team') s.team = +v;
          else {
            s.color = v;
            s.auto = false;
          }
          unready();
          publish();
        } else net.send(0, { k: 'mine', [what]: what === 'team' ? +v : v });
      };
      if (campaign())
        dlg.combo(
          `IDC_PLAYER_FACTION_${r}`,
          sideChoices().map(f => ({ value: f, label: fLabel(f) })),
          s.faction,
          v => change('faction', v)
        );
      else
        dlg.combo(
          `IDC_PLAYER_FACTION_${r}`,
          factions.map(f => ({ value: f, label: fLabel(f) })),
          st.teamFactions[s.team],
          v => change('faction', v)
        );
      const own = factionColor(campaign() ? s.faction : st.teamFactions[s.team]);
      const colours = [...new Set([own, ...PALETTE, ...(s.saved ? [s.color] : [])].filter(Boolean).map(c => c.toLowerCase()))];
      dlg.combo(
        `IDC_PLAYER_COLOR_${r}`,
        colours.map(c => ({ value: c, label: c, color: c })),
        String(s.color).toLowerCase(),
        v => change('color', v)
      );
      dlg.combo(
        `IDC_PLAYER_TEAM_${r}`,
        [
          ...(s.kind === 'human' && !campaign() ? [{ value: SPECTATOR_TEAM, label: T('TEXT_SPECTATOR', 'Spectator') }] : []),
          ...[...Array(teamCount()).keys()].map(t => ({ value: t, label: `${T('TEXT_MP_TEAM_NUMBER', 'Team')} ${t + 1}` }))
        ],
        s.team,
        v => change('team', v)
      );
      // with hot join the host sets up the open slots too: the side each joining player will take
      const seatSetup = host && s.kind === 'open' && hotjoinOn();
      for (const k of ['FACTION', 'COLOR', 'TEAM']) dlg.enable(`IDC_PLAYER_${k}_${r}`, (filled || seatSetup) && editable && !s.saved);
      // in a loaded campaign a player picks a side, and the host sets the side of a computer or open seat
      if (campaignSave()) dlg.enable(`IDC_PLAYER_FACTION_${r}`, editable && (filled || (host && s.kind === 'open')));
      for (const k of ['FACTION', 'COLOR']) dlg.show(`IDC_PLAYER_${k}_${r}`, s.team !== SPECTATOR_TEAM);
      if (menuEntry() && !st.save && s.kind === 'human' && s.peer !== 0) dlg.enable(`IDC_PLAYER_FACTION_${r}`, false);
      if (campaign()) dlg.show(`IDC_PLAYER_TEAM_${r}`, false);
      const mark = dlg.ctl(`IDC_ACCEPT_PLAYER_${r}`);
      if (mark) {
        mark.hidden = false;
        mark.style.background =
          s.kind === 'human' && (s.ready || s.peer === 0) ? 'radial-gradient(circle, #6f6 0 35%, transparent 40%)' : '';
      }
    }
    win.update();
    dlg.show('IDC_ACCEPT_PLAYER_8', false);
    for (const k of ['NAME', 'FACTION', 'COLOR', 'TEAM']) dlg.show(`IDC_PLAYER_${k}_8`, false);
    if (!host) {
      const yes = T('TEXT_ON', 'On'),
        no = T('TEXT_OFF', 'Off');
      const rows = campaign()
        ? [
            [T('TEXT_GAME_TYPE', 'Game Type'), T('TEXT_GAME_TYPE_CAMPAIGN', 'Campaign')],
            [T('TEXT_MAP', 'Map'), campaignOf(st.mapFile)?.label || st.mapFile],
            [T('TEXT_SKIRMISH_CREDITS', 'Starting Credits'), st.credits.toLocaleString()],
            [T('TEXT_SKIRMISH_STARTING_TECH_LEVEL', 'Starting Tech Level'), String(st.tech)],
            [T('TEXT_SKIRMISH_MAX_TECH_LEVEL', 'Max Tech Level'), String(st.maxTech)],
            [
              T('TEXT_ALLOW_AUTORESOLVE', 'Auto-resolve combat'),
              st.autoResolve === 0 ? T('TEXT_ALLOW_AUTORESOLVE_ALWAYS', 'Always') : T('TEXT_ALLOW_AUTORESOLVE_ASK', 'Ask')
            ],
            [T('TEXT_GROUND_AUTORESOLVE', 'Auto-resolve all ground battles'), st.groundAutoResolve === true ? yes : no],
            ...(offersRandomEvents() ? [[T('TEXT_ALLOW_RANDOM_EVENTS', 'Allow random events'), st.randomEvents !== false ? yes : no]] : []),
            [ownText('Land Pop Cap'), popCapText(st.landPopCap)],
            [ownText('Space Pop Cap'), popCapText(st.spacePopCap)]
          ]
        : [
            [
              T('TEXT_MAP', 'Map'),
              `${mapPlayers.get(st.mapFile) ? `(${mapPlayers.get(st.mapFile)}) ` : ''}${mapName(st.mapFile)} (${kindLabel(st.mapFile)})`
            ],
            [T('TEXT_CREDITS', 'Credits'), st.credits.toLocaleString()],
            [T('TEXT_POP_CAP', 'Unit Max'), String(st.popCap || ownText('Default'))],
            [ownText('Fog of War'), st.fog ? yes : no]
          ];
      if (st.spaceMap) rows[0] = [T('TEXT_MAP', 'Map'), mapName(st.mapFile) + ownText(' (Planetary)')];
      if (isLand(st.mapFile)) rows.push([T('TEXT_PRE_BUILT_BASE', 'Pre-built base'), st.preBuilt !== false ? yes : no]);
      if (planetaryType(st.type)) rows.push([ownText('Game type'), ownText(String(st.rulesName || typeLabel(st.type)).slice(0, 60))]);
      else rows.push([ownText('Battlefront mode'), st.shooter ? yes : no]);
      rows.push([ownText('Hot join'), hotjoinOn() ? yes : no]);
      rows.push([ownText('Cheats'), st.cheats ? yes : no]);
      if (campaign()) rows.push([ownText(EVERY_FACTION), st.everyFaction ? yes : no]);
      if (st.save) rows.unshift([ownText('Saved game'), st.save.name]);
      for (const e of extraRows.splice(0)) e.remove();
      ['IDC_GAME_OPTIONS_CLIENT_DISPLAY_LEFT', 'IDC_GAME_OPTIONS_CLIENT_DISPLAY_RIGHT'].forEach((cid, side) => {
        const base = dlg.ctl(cid);
        if (!base) return;
        rows.forEach((r, k) => {
          const e = k ? base.cloneNode(true) : base;
          if (k) {
            e.style.top = parseFloat(base.style.top) + 26 * k + 'px';
            base.parentNode.appendChild(e);
            extraRows.push(e);
          }
          e.textContent = (side ? ' ' : '') + r[side] + (side ? '' : ':');
        });
      });
    }
    if (!campaign() && st.mapFile) preview(st.mapFile);
    else {
      starts.clear();
      dlg.setImage('IDC_IMAGE', '');
      seeds.update();
    }
    if (host) dlg.enable('IDC_SELECT_OPTIONS', !single() && !st.save);
    const hint = !single()
      ? ''
      : menuEntry()
        ? ownText("Each player may take a side with the menu's faction buttons, else plays with the host. Each side gets the story of its own single-player version of this conquest, where the data has one, and its own run of story scripts written for a single local player.")
        : slots.some(s => s.kind === 'human' && s.faction !== lead())
          ? ownText("Each side gets the story of its own single-player version of this conquest, where the data has one, and its own run of story scripts written for a single local player. Players on the host's side play it in co-op.")
          : '';
    if (hint && hint !== told) addChat('', hint);
    told = hint;
  };

  const win = slotWindow(dlg, {
    rows: visibleRows,
    canAdd: () => !st.save || campaignSave(),
    count: () => slots.length,
    draw: () => render(),
    like: 'IDC_SELECT_OPTIONS',
    add: host
      ? () => {
          const index = slots.length;
          const seat = { kind: 'closed', peer: null, name: '', team: index % 2, color: PALETTE[index], auto: true, ready: false };
          if (campaign()) seat.faction = slotFaction(sideChoices(), campaignSave() ? 0 : index);
          slots.push(seat);
          unready();
          publish();
        }
      : null
  });

  const chatBox = dlg.edit(K.stagingEdit);
  if (chatBox) {
    chatBox.maxLength = 200;
    chatBox.onkeydown = e => {
      e.stopPropagation();
      if (e.key !== 'Enter') return;
      const text = chatBox.value.trim();
      chatBox.value = '';
      if (!text) return;
      if (host) {
        addChat(name, text);
        net.broadcast({ k: 'chat', name, text });
      } else net.send(0, { k: 'chat', text });
    };
  }

  dlg.on('IDC_SELECT_OPTIONS', async () => {
    if (!host) return;
    if (campaign()) await campaignOptions(st, campaignOf(st.mapFile)?.campaign);
    else await advancedOptions(st, { multiplayer: true });
    unready();
    publish();
  });
  dlg.show('IDC_LOAD_GAME', true);
  dlg.on('IDC_LOAD_GAME', async () => {
    if (!host || st.type === 'planetaryRTS') return;
    const id = await pickSave(st.type, text => addChat('', text));
    if (id) useSave(id);
  });
  const goBack = () => {
    net.setListing(null);
    leave(null);
  };
  dlg.on('IDC_LAN_CANCEL_BUTTON', goBack);
  let building = false;
  const press = async () => {
    if (building) return;
    if (!host) {
      const s = slots[mine()];
      net.send(0, { k: 'ready', on: !(s && s.ready) });
      return;
    }
    if (!st.mapFile) return;
    const players = slots.filter(s => s.kind !== 'closed' && s.kind !== 'open');
    if (st.save && loaded) {
      const open = !campaign() && slots.find(s => s.kind === 'open');
      if (open) {
        note.textContent = ownText("{was}'s slot needs a player or a computer.", { was: open.was });
        return;
      }
      if (players.some(s => s.kind === 'human' && s.peer !== 0 && !s.ready)) {
        note.textContent = ownText('Waiting for every player to accept.');
        return;
      }
      note.textContent = '';
      startSaved().catch(e => {
        console.error(e);
        note.textContent = ownText('The saved game could not be sent: ') + e.message;
      });
      return;
    }
    if (campaign()) {
      if (players.some(s => s.kind === 'human' && s.peer !== 0 && !s.ready)) {
        note.textContent = ownText('Waiting for every player to accept.');
        return;
      }
      const entry = campaignOf(st.mapFile);
      if (!entry) {
        note.textContent = ownText('Pick a campaign.');
        return;
      }
      // a computer slot on a side someone else already has would be dropped from the galaxy
      const sideOf = s => String((s.kind === 'human' && entry.menu) || s.faction).toUpperCase(),
        held = new Set(players.filter(s => s.kind === 'human').map(sideOf));
      let clash = null;
      for (const s of players.filter(s => s.kind !== 'human')) {
        if (held.has(sideOf(s))) {
          clash = s;
          break;
        }
        held.add(sideOf(s));
      }
      if (clash) {
        note.textContent = ownText('{faction} already has a player. Give the computer player a side of its own.', { faction: fLabel(clash.faction) });
        return;
      }
      // hot join: an open slot's faction is played by the computer until someone takes it
      const openSides = hotjoinOn() ? slots.filter(s => s.kind === 'open' && !held.has(sideOf(s)) && held.add(sideOf(s))) : [];
      const seated = [...players, ...openSides];
      note.textContent = '';
      const variant = campaignVariant(entry, players.find(s => s.peer === 0)?.faction || players[0].faction);
      const humanTypes = entry.variants
        ? Object.fromEntries(
            players
              .filter(s => s.kind === 'human')
              .map(s => [
                s.faction.toUpperCase(),
                (String(campaignVariant(entry, s.faction).str('Starting_Active_Player')).toUpperCase() === s.faction.toUpperCase() &&
                  campaignVariant(entry, s.faction)
                    .tuples('AI_Player_Control')
                    .find(t => String(t[0]).toUpperCase() === s.faction.toUpperCase())?.[1]) ||
                  'Human'
              ])
          )
        : null;
      const setup = {
        mode: 'galactic',
        type: 'campaign',
        campaign: variant.name,
        singlePlayerCampaign: !!entry.variants,
        humanTypes,
        ...(st.battleModes?.space || st.battleModes?.orbital ? { craftScale: localCraftScale() } : {}),
        ...(hotjoinOn() ? { hotjoin: true } : {}),
        ...(st.cheats ? { cheats: true } : {}),
        seed: crypto.getRandomValues(new Uint32Array(1))[0],
        options: {
          credits: st.credits,
          tech: st.tech,
          maxTech: st.maxTech,
          autoResolve: st.autoResolve,
          groundAutoResolve: st.groundAutoResolve === true,
          ...(offersRandomEvents() ? { randomEvents: st.randomEvents !== false } : {}),
          battleModes: st.battleModes,
          landPopCap: st.landPopCap || 0,
          spacePopCap: st.spacePopCap || 0,
          ...(st.everyFaction ? { everyFaction: true } : {})
        },
        players: seated.map(s =>
          s.kind === 'human'
            ? { human: true, peer: s.peer, name: s.name, faction: entry.menu || s.faction, color: s.color }
            : { human: false, faction: s.faction, difficulty: s.kind === 'open' ? 'medium' : s.kind, color: s.color }
        )
      };
      if (setup.hotjoin)
        hotSeats = seated.flatMap((s, player) =>
          s.kind === 'human' || s.kind === 'open'
            ? [{ player, peer: s.kind === 'human' ? s.peer : null, name: s.kind === 'human' ? s.name : '', was: '', team: s.team, color: s.color, faction: s.faction }]
            : []
        );
      net.setListing(null);
      net.broadcast({ k: 'start', setup });
      begin(setup);
      return;
    }
    const watchers = players.filter(s => s.kind === 'human' && s.team === SPECTATOR_TEAM);
    const fighters = players.filter(s => !watchers.includes(s));
    // hot join: a team the host gave only open slots is played by the computer until players take them
    if (hotjoinOn())
      for (const s of slots)
        if (s.kind === 'open' && s.team !== SPECTATOR_TEAM && !fighters.some(f => f.team === s.team)) fighters.push(s);
    const used = [...new Set(fighters.map(p => p.team))].sort((a, b) => a - b);
    if (used.length < 2 || (!spaceTeams() && used.some(t => t > 1))) {
      note.textContent = ownText('At least two teams need a player.');
      return;
    }
    if (players.some(s => s.kind === 'human' && s.peer !== 0 && !s.ready)) {
      note.textContent = ownText('Waiting for every player to accept.');
      return;
    }
    note.textContent = '';
    const planetary = st.type === 'planetaryRTS' || (st.type === 'planetary' && !!st.spaceMap);
    const spaceMap = st.spaceMap;
    if (planetary && (!spaceMap || !isLand(st.mapFile))) {
      note.textContent = ownText('Planetary needs both a surface and a space map.');
      return;
    }
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const setup = {
      mode: isLand(st.mapFile) ? 'land' : 'space',
      type: st.type,
      preBuilt: st.preBuilt !== false,
      mapFile: st.mapFile,
      credits: st.credits,
      popCap: st.popCap,
      fog: st.fog,
      teamFactions: used.map(t => st.teamFactions[t]),
      seed,
      spaceWorker: !new URLSearchParams(location.search).has('nospaceworker'),
      ...(st.type === 'planetaryRTS'
        ? { orbital: true, orbitalRTS: true, frontRules: st.rules, spaceMap, spaceWorker: false }
        : planetary
          ? { shooter: true, orbital: true, spaceMap, controlRules: st.rules, craftScale: localCraftScale() }
          : st.shooter ? { controlRules: st.rules, ...(isLand(st.mapFile) ? { shooter: true } : { spaceShooter: true, craftScale: localCraftScale() }) } : {}),
      // the host keeps the game open: players take the open seats while the battle runs
      ...(hotjoinOn() ? { hotjoin: true } : {}),
      // the host lets every player use the console cheats
      ...(st.cheats ? { cheats: true } : {}),
      players: fighters.map(s =>
        s.kind === 'human'
          ? { human: true, peer: s.peer, name: s.name, team: used.indexOf(s.team), color: s.color, auto: false }
          : { human: false, team: used.indexOf(s.team), difficulty: s.kind === 'open' ? 'medium' : s.kind, color: s.color, auto: false }
      ),
      ...(watchers.length ? { spectators: watchers.map(s => s.peer), spectatorNames: watchers.map(s => s.name) } : {})
    };
    if (isDynamic(setup.mapFile)) {
      building = true;
      note.textContent = ownText('Building the map...');
      try {
        await shareDynamicMap(setup);
      } catch (e) {
        note.textContent = ownText('The map could not be built: ') + e.message;
        return;
      } finally {
        building = false;
      }
      note.textContent = '';
    }
    if (setup.hotjoin) hotSeats = seatsFor(slots.map(s => ({ ...s, faction: st.teamFactions[s.team] })), setup.players, used);
    await tellPiloting(setup);
    if (setup.spaceShooter) Object.assign(setup, await decideGround(setup));
    net.setListing(null);
    net.broadcast({ k: 'start', setup });
    begin(setup);
  };
  dlg.on(K.start, press);

  let started = false,
    hotSeats = null;
  const begin = (setup, epoch = 0, galaxyGen = 0) => {
    if (started) return;
    started = true;
    const hot = host && setup.hotjoin && hotSeats;
    const stagingState = JSON.parse(JSON.stringify({ ...st, save: null }));
    const hotJoin = hot ? { hot: { seats: hotSeats, version, data, st: stagingState, meta: kind !== 'lan' ? listingMeta() : null } } : {};
    if (host && !hot) net.lock(true);
    clearInterval(beat);
    stopWatching();
    for (const off of offs) off();
    dlg.close();
    audio?.unlock?.();
    if (host && !campaign()) kept = { st: JSON.parse(JSON.stringify({ ...st, save: null })), slots: JSON.parse(JSON.stringify(slots)) };
    if ((setup.shooter && setup.mode === 'land') || (setup.spaceShooter && setup.mode !== 'land' && setup.mode !== 'galactic')) {
      const player = { role: host ? 'host' : 'client', me: net.id, name, spectator: !!setup.spectators?.includes(net.id) };
      const shooterNet = { ...player, session: net, ...hotJoin };
      const orbitalNet = setup.orbital ? { ...player, session: channel(net, 'planetary-space') } : undefined;
      launch({ ...setup, shooterNet, orbitalNet });
      return;
    }
    const link = !campaign() ? netFor() : { session: net, me: net.id, relaunch };
    if (setup.spectators) link.spectators = setup.spectators;
    if (hot) Object.assign(link, hotJoin);
    if (epoch) link.epoch = epoch;
    if (galaxyGen) link.galaxyGen = galaxyGen;
    launch({ ...setup, net: link });
  };

  // A mode with a setup screen of its own draws it over this one, on the page of everyone in the game.
  let asked = false;
  const showSetupScreen = async () => {
    if (asked || !st.rules || st.save) return;
    asked = true;
    const told = () => {
      unready();
      publish();
    };
    await openSetupScreen(st.rules, {
      dialog: dlg,
      isHost: host,
      isShared: true,
      invite: host ? inviteLink(net.gameId, kind) : undefined,
      isReady: () => !!slots[mine()]?.ready,
      isHotJoin: hotjoinOn,
      setHotJoin: on => {
        st.hotjoin = on;
        told();
      },
      problem: () => note.textContent,
      maps: () => (host ? fillMaps.rows?.() || [] : [{ file: st.mapFile, spaceMap: st.spaceMap }]),
      map: () => st.mapFile,
      chooseMap: row => fillMaps.choose?.(row),
      factions: factions.map(faction => ({ name: faction, label: fLabel(faction) })),
      seats: () =>
        slots.map(({ kind: seat, name: who, team, peer, ready }, index) => ({
          kind: seat,
          name: who,
          team,
          faction: st.teamFactions[team],
          isYou: index === mine(),
          isReady: seat === 'human' && (ready || peer === 0),
          canChange: host || index === mine()
        })),
      changeSeat: (index, what, value) => {
        const seat = slots[index];
        if (what === 'team' && (value >= teamCount() || (value < 0 && seat.kind !== 'human'))) return;
        if (!host) return what === 'kind' ? undefined : net.send(0, { k: 'mine', [what]: value });
        if (what === 'kind') {
          if (seat.kind === 'human' || !kinds.some(([word]) => word === value)) return;
          seat.kind = value;
        } else if (what === 'team') seat.team = value;
        else if (seat.team >= 0) st.teamFactions[seat.team] = value;
        told();
      },
      values: () => (host ? undefined : st.values),
      changed: async () => {
        st.values = await battleValues(st.rules);
        told();
      },
      start: press,
      leave: goBack
    });
  };

  if (host) {
    net.lock(false);
    if (planetaryType(st.type) && st.rules) st.values = await battleValues(st.rules);
    publish();
    showSetupScreen();
  } else render();
  const beat = host && kind !== 'lan' ? setInterval(listing, 30000) : 0;
  if (host && st.type === 'campaign' && !campaigns.some(c => !c.variants))
    addChat(
      '',
      ownText('This game data has no multiplayer campaign: its single-player conquests are offered. Players on the host side play in co-op; other sides get the story of their own faction where the conquest has one.')
    );
  if (host) {
    for (const line of inviteLines(net.gameId, kind)) addChat('', line.text, line.copy);
    runningMods(campaign()).then(names => {
      if (left || started) return;
      st.mods = names;
      tellMods();
      if (names.length) publish();
    });
  }
  return true;
}
