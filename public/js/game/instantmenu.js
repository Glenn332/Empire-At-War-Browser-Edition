import { CarrierPreview } from './carrierpreview.js';
import { battleEra, eraSelector } from './battleera.js';
import { helloRefusal } from './mathcheck.js';
import { db, factionColor } from '../gamedata.js';
import { iconUrl } from '../icons.js';
import { contentNow } from '../content.js';
import { listingContent, listLocalPref } from './lobbycontent.js';
import { loadMap, mapTitle, mapHeader, loadMapPreview } from '../ted.js';
import { validMatchSetup } from './matchdata.js';
import { PALETTE } from './slotrows.js';
import { DYNAMIC_SIZES, isDynamic, dynamicSize, resizeDynamic, seedBar, dynamicTurn, shareDynamicMap } from './dynamicmap.js';
import {
  INSTANT_MAX_TEAMS,
  INSTANT_BUDGET,
  INSTANT_BUDGET_MIN,
  INSTANT_BUDGET_MAX,
  CLASS_GROUPS,
  shipsOf,
  instantRoster,
  armyCost,
  fleetPick,
  pickName,
  pickEra,
  canAdd,
  randomArmy,
  entryPoints
} from './instantbattle.js';
import { SPECTATOR_TEAM, listingNote } from './lobby.js';
import { cleanName, rateGate, CHAT_BURST, CHAT_RATE } from '../net.js';
import { tellPiloting } from './squadronpiloting.js';
import { paintCrest } from './spectator.js';
import { hostBattlefront } from './battlefrontsettings.js';
import { ownLine, ownText } from '../ownlabels.js';

// chat lines from each joiner, a few at once and then one every two seconds
const chatGate = rateGate(CHAT_BURST, CHAT_RATE);

const KEY = 'swr-instant-setup';
const AI_KINDS = [
  ['easy', 'Easy AI'],
  ['medium', 'Medium AI'],
  ['hard', 'Hard AI']
];
const OPEN = ['open', 'Open'];
const FILTERS = [{ key: 'all', label: 'All' }, ...CLASS_GROUPS, { key: 'hero', label: 'Heroes' }];

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const money = n => '$' + Math.round(n).toLocaleString();
const clampBudget = n => Math.max(INSTANT_BUDGET_MIN, Math.min(INSTANT_BUDGET_MAX, Math.round(+n || 0)));
const sound = name => window.game?.audio?.play(name);
const isAI = k => AI_KINDS.some(a => a[0] === k);
const watching = p => p.team === SPECTATOR_TEAM;
const SPECTATOR_COLOR = '#c3ab02';

const load = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
};
const store = v => {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {}
};

export async function openInstantBattle({ maps, factions, audio, cancel, start, mp = null }) {
  if (!maps.length || !factions.length) return false;
  const net = mp?.session || null,
    host = !mp || mp.host,
    myId = () => (net ? net.id : null);
  const fLabel = f => db.t(db.faction(f)?.str('Text_ID')) || f;
  const saved = load() || {};
  const st = {
    mapFile: maps.includes(saved.mapFile) || isDynamic(saved.mapFile) ? saved.mapFile : maps.find(m => /KUAT/i.test(m)) || maps[0],
    battleEra: battleEra(saved.battleEra) || null,
    carrierFighters: true,
    fog: typeof saved.fog === 'boolean' ? saved.fog : false,
    budget: Number.isFinite(saved.budget) ? clampBudget(saved.budget) : INSTANT_BUDGET,
    turn: Number.isFinite(saved.turn) ? saved.turn : Math.random() * Math.PI * 2
  };
  const carrierPreview = new CarrierPreview();
  const view = { filter: 'all', sel: 0, unitEra: null };
  const fresh = (kind, team, faction, extra = {}) => ({
    kind,
    team,
    faction,
    budget: st.budget,
    army: [],
    color: null,
    ...extra
  });
  const rosterOf = p => instantRoster(p.faction);
  const mine = p => (net ? p.kind === 'human' && p.peer === myId() : p.kind === 'you');
  const canEdit = p => (!net ? true : host ? mine(p) || p.kind !== 'human' : mine(p));
  const prune = p => {
    const roster = rosterOf(p),
      names = new Set(roster.map(r => r.name)),
      seen = new Set();
    p.army = p.army.flatMap(pick => {
      const name = pickName(pick);
      if (!names.has(name) || seen.has(name)) return [];
      if (roster.find(entry => entry.name === name)?.hero) seen.add(name);
      return [fleetPick(name, pickEra(pick) || null)];
    });
    while (armyCost(roster, p.army) > p.budget) p.army.pop();
  };

  let players = [];
  const foes = () => {
    const me = factions.find(f => /^EMPIRE$/i.test(f)) || factions[0];
    return [me, factions.find(f => /^REBEL$/i.test(f) && f !== me) || factions.find(f => f !== me) || me];
  };
  if (mp && !host) {
    st.mapFile = mp.initial.st.mapFile;
    Object.assign(st, mp.initial.st);
    players = mp.initial.players;
  } else if (mp?.resume) {
    Object.assign(st, mp.resume.st);
    players = mp.resume.players.map(p =>
      p.kind === 'human' && p.peer !== 0 ? { ...p, kind: 'open', peer: undefined, was: p.name, name: '', ready: false } : p
    );
  } else if (mp) {
    const [me, foe] = foes();
    players = [fresh('human', 0, me, { peer: 0, name: mp.name, ready: true }), fresh('open', 1, foe, { ready: false })];
    players[0].army = randomArmy(instantRoster(me), st.budget);
  } else {
    if (Array.isArray(saved.players) && saved.players.length && saved.players[0]?.kind === 'you')
      players = saved.players.map((p, i) => ({
        kind: i === 0 ? 'you' : isAI(p.kind) ? p.kind : 'medium',
        team: i === 0 && p.team === SPECTATOR_TEAM ? SPECTATOR_TEAM : Math.max(0, Math.min(INSTANT_MAX_TEAMS - 1, p.team | 0)),
        faction: factions.includes(p.faction) ? p.faction : factions[0],
        budget: clampBudget(p.budget ?? st.budget),
        army: Array.isArray(p.army) ? p.army : [],
        color: typeof p.color === 'string' ? p.color : null
      }));
    if (players.length < 2) {
      const [me, foe] = foes();
      players = [fresh('you', 0, me), fresh('medium', 1, foe)];
      for (const p of players) p.army = randomArmy(instantRoster(p.faction), p.budget);
    }
  }
  const setTeam = (p, team) => {
    p.team = team;
    if (watching(p)) return;
    const mate = players.find(q => q !== p && q.team === p.team);
    if (mate && mate.faction !== p.faction) {
      p.faction = mate.faction;
      prune(p);
    }
  };
  const unify = (from, faction) => {
    for (const p of players)
      if (!watching(from) && p.team === from.team && p.faction !== faction) {
        p.faction = faction;
        prune(p);
      }
    from.faction = faction;
    prune(from);
  };
  if (host)
    for (const p of players) {
      const mate = players.find(q => q.team === p.team);
      if (mate !== p && !watching(p)) p.faction = mate.faction;
      prune(p);
    }
  view.sel = Math.max(0, players.findIndex(mine));

  const rgb = c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16));
  const near = (a, b) => {
    const x = rgb(a),
      y = rgb(b);
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 90;
  };
  const colors = () => {
    const used = players.filter(q => q.color).map(q => q.color.toLowerCase());
    const free = c => !used.some(u => near(u, c));
    return players.map(p => {
      if (watching(p)) return SPECTATOR_COLOR;
      if (p.color) return p.color;
      const own = factionColor(p.faction);
      const c = (own && free(own) ? own : PALETTE.find(free) || PALETTE.find(x => !used.includes(x)) || PALETTE[0]).toLowerCase();
      used.push(c);
      return c;
    });
  };
  const colorOf = (p, i) => colors()[i];
  const remember = () => {
    if (mp) return;
    store({
      mapFile: st.mapFile,
      fog: st.fog,
      battleEra: st.battleEra,
      budget: st.budget,
      turn: st.turn,
      players: players.map(({ kind, team, faction, budget, army, color }) => ({ kind, team, faction, budget, army, color }))
    });
  };

  const humans = () => players.filter(p => p.kind === 'human');
  const listingMeta = () => ({
    name: mp.gameName,
    host: mp.name,
    map: st.mapFile,
    mode: 'instant',
    locked: mp.session.locked,
    players: humans().length,
    slots: players.filter(p => p.kind === 'human' || p.kind === 'open').length,
    version: mp.version,
    mod: mp.data,
    content: listingContent(contentNow(), { listLocal: listLocalPref() })
  });
  const listing = () => {
    if (!net || !host || mp.kind === 'lan') return;
    net.setListing(listingMeta());
  };
  const publish = () => {
    if (!net || !host) return;
    net.broadcast({ k: 'state', ib: { st: { ...st }, players } });
    listing();
  };
  const unreadyAll = () => {
    for (const p of players) if (p.kind === 'human' && p.peer !== 0) p.ready = false;
  };
  const changed = (p = null, shared = false) => {
    if (net && host) {
      if (shared) unreadyAll();
      else if (p && p.kind === 'human' && p.peer !== 0) p.ready = false;
      publish();
    } else if (net && p && mine(p)) {
      p.ready = false;
      net.send(0, { k: 'fleet', fleet: { faction: p.faction, team: p.team, color: p.color, army: p.army } });
    }
    draw();
  };

  const root = el('div');
  root.id = 'instantBattle';
  const panel = el('div', 'ib-panel');
  root.appendChild(panel);

  const button = (label, fn, cls = '') => {
    const b = el('button', 'ib-btn ' + cls, label);
    b.type = 'button';
    b.addEventListener('mouseenter', () => sound('GUI_Highlight_Mouse_Over'));
    b.onclick = e => {
      e.stopPropagation();
      if (b.disabled) return;
      sound('GUI_Button_Press_2_SFX');
      fn(e);
    };
    return b;
  };
  const select = (options, value, fn, cls = '') => {
    const s = el('select', 'ib-select ' + cls);
    for (const [v, text] of options) {
      const o = el('option', '', text);
      o.value = v;
      s.appendChild(o);
    }
    s.value = value;
    s.onclick = e => e.stopPropagation();
    s.onchange = () => {
      sound('GUI_Button_Press_2_SFX');
      fn(s.value);
    };
    return s;
  };

  const head = el('div', 'ib-head');
  const titleBox = el('div', 'ib-title');
  titleBox.append(
    el('h1', '', net ? ownText('Instant Battle · Multiplayer') : ownText('Instant Battle')),
    el(
      'p',
      '',
      net
        ? mp.gameName || ownText('Pick your fleet and wait for the host to start.')
        : ownText('Pick your fleets, choose the field and fight to the last ship.')
    )
  );
  const budgetBox = el('label', 'ib-budget');
  budgetBox.append(el('span', '', ownText('Starting budget')));
  const budgetIn = el('input', 'ib-num');
  budgetIn.type = 'number';
  budgetIn.min = INSTANT_BUDGET_MIN;
  budgetIn.max = INSTANT_BUDGET_MAX;
  budgetIn.step = 500;
  budgetIn.value = st.budget;
  const applyAll = button(ownText('Apply to all'), () => {
    st.budget = clampBudget(budgetIn.value);
    budgetIn.value = st.budget;
    for (const p of players) {
      p.budget = st.budget;
      prune(p);
    }
    changed(null, true);
  });
  budgetIn.onchange = () => {
    st.budget = clampBudget(budgetIn.value);
    budgetIn.value = st.budget;
  };
  budgetBox.append(budgetIn, applyAll);
  head.append(titleBox, budgetBox);

  const body = el('div', 'ib-body');
  const fleetsCol = el('section', 'ib-col ib-fleets');
  const armyCol = el('section', 'ib-col ib-army');
  const mapCol = el('section', 'ib-col ib-map');
  body.append(fleetsCol, armyCol, mapCol);

  const foot = el('div', 'ib-foot');
  const error = el('div', 'ib-error');
  const back = button(ownText('Back'), () => close(false), 'ib-wide');
  const go = button(host ? ownText('Start Battle') : ownText('Ready'), () => (host ? launch() : toggleReady()), 'ib-wide ib-go');
  foot.append(back, error, go);
  panel.append(head, body, foot);

  const fleetsHead = el('div', 'ib-colhead');
  fleetsHead.append(el('h2', '', ownText('Fleets')));
  const fleetTools = el('div', 'ib-tools');
  const addBtn = button(ownText('Add AI'), () => {
    const taken = new Set(players.map(p => p.team));
    let team = 0;
    while (taken.has(team) && team < INSTANT_MAX_TEAMS - 1) team++;
    const others = factions.filter(f => !players.some(p => p.faction === f));
    const mate = players.find(p => p.team === team);
    const p = fresh('medium', team, mate ? mate.faction : others[0] || factions[players.length % factions.length]);
    p.army = randomArmy(rosterOf(p), p.budget);
    players.push(p);
    view.sel = players.length - 1;
    changed(null, true);
  });
  const rollAll = button(ownText('Randomize All'), () => {
    for (const p of players) if (canEdit(p) && p.kind !== 'open' && !watching(p)) p.army = randomArmy(rosterOf(p), p.budget);
    changed(null, false);
  });
  fleetTools.append(addBtn, rollAll);
  fleetsHead.append(fleetTools);
  const fleetList = el('div', 'ib-list ib-fleetlist');
  const teamNote = el('div', 'ib-note');
  fleetsCol.append(fleetsHead, fleetList, teamNote);

  const chat = el('div', 'ib-chat');
  const chatLog = el('div', 'ib-chatlog');
  const chatIn = el('input', 'ib-num ib-chatin');
  chatIn.placeholder = ownText('Say something…');
  chatIn.maxLength = 200;
  chat.append(chatLog, chatIn);
  if (net) fleetsCol.append(chat);
  const say = (who, text, link = null) => {
    const line = el('div', 'ib-chatline' + (link ? ' link' : ''));
    if (who) line.append(el('b', '', who + ': '));
    line.append(document.createTextNode(who ? text : ownLine(text)));
    if (link)
      line.onclick = () => {
        const done = ok => say('', ok ? ownText('Copied: ') + link : ownText('Copy it by hand: ') + link);
        if (navigator.clipboard?.writeText)
          navigator.clipboard.writeText(link).then(
            () => done(true),
            () => done(false)
          );
        else done(false);
      };
    chatLog.appendChild(line);
    while (chatLog.childElementCount > 100) chatLog.firstChild.remove();
    chatLog.scrollTop = chatLog.scrollHeight;
  };
  chatIn.onkeydown = e => {
    e.stopPropagation();
    if (e.key !== 'Enter') return;
    const text = chatIn.value.trim();
    chatIn.value = '';
    if (!text) return;
    if (host) {
      say(mp.name, text);
      net.broadcast({ k: 'chat', name: mp.name, text });
    } else net.send(0, { k: 'chat', text });
  };

  const armyHead = el('div', 'ib-colhead');
  const armyTitle = el('h2');
  const armyTools = el('div', 'ib-tools');
  const rollOne = button(ownText('Random'), () => {
    const p = players[view.sel];
    p.army = randomArmy(rosterOf(p), p.budget);
    changed(p);
  });
  const clearOne = button(ownText('Clear'), () => {
    const p = players[view.sel];
    p.army = [];
    changed(p);
  });
  armyTools.append(rollOne, clearOne);
  armyHead.append(armyTitle, armyTools);
  const meter = el('div', 'ib-meter');
  const meterFill = el('div', 'ib-meter-fill');
  const meterText = el('div', 'ib-meter-text');
  meter.append(meterFill, meterText);
  const chips = el('div', 'ib-chips');
  const catalog = el('div', 'ib-list ib-catalog');
  const nextEra = eraSelector('ib-select', view.unitEra, value => {
    view.unitEra = value;
    carrierPreview.refresh?.();
  }, 'instant');
  armyCol.append(armyHead, meter, nextEra, chips, catalog);

  const mapHead = el('div', 'ib-colhead');
  mapHead.append(el('h2', '', ownText('Battlefield')));
  const preview = el('div', 'ib-preview');
  const previewImg = el('div', 'ib-preview-img');
  const previewMarks = el('div', 'ib-preview-marks');
  preview.append(previewImg, previewMarks);
  const mapName = el('div', 'ib-mapname');
  const era = eraSelector('ib-select', st.battleEra, value => {
    st.battleEra = value;
    changed(null, true);
  });
  era.disabled = !host;
  const launches = button('', () => {
    st.carrierFighters = !st.carrierFighters;
    changed(null, true);
  });
  launches.disabled = !host;
  launches.title = ownText('Turn off automatic fighter and bomber launches for all teams. You can still add squadrons to fleets.');
  const mapOpts = el('div', 'ib-tools ib-mapopts');
  const fogBtn = button('', () => {
    st.fog = !st.fog;
    drawOpts();
    changed(null, true);
  });
  const spinBtn = button(ownText('Shuffle Entry'), () => {
    if (isDynamic(st.mapFile)) {
      const k = Math.max(2, teamsUsed().length);
      st.turn = entryTurn() + ((1 + Math.floor(Math.random() * (k - 1))) * Math.PI * 2) / k;
    } else st.turn = Math.random() * Math.PI * 2;
    changed(null, true);
  });
  // multiplayer: the host may keep the game listed and open while the battle runs; open seats fight as computer fleets
  const hotBtn = button('', () => {
    st.hotjoin = !st.hotjoin;
    drawOpts();
    changed(null, true);
  });
  mapOpts.append(fogBtn, spinBtn);
  if (net) mapOpts.append(hotBtn);
  const dynOpts = el('div', 'ib-tools ib-mapopts ib-dynopts');
  const sizeBtns = DYNAMIC_SIZES.map(s =>
    button(ownText(s.label), () => {
      if (!isDynamic(st.mapFile) || dynamicSize(st.mapFile).key === s.key) return;
      st.mapFile = resizeDynamic(s.key);
      changed(null, true);
    })
  );
  const seeds = seedBar({
    get: () => st.mapFile,
    set: next => {
      st.mapFile = next;
      changed(null, true);
    },
    readonly: () => !host,
    sound: () => sound('GUI_Button_Press_2_SFX')
  });
  dynOpts.append(...sizeBtns);
  const mapList = el('div', 'ib-list ib-maplist');
  mapCol.append(mapHead, preview, mapName, mapOpts, era, launches, dynOpts, seeds.el, mapList);
  const drawOpts = () => {
    era.value = st.battleEra ?? '';
    launches.textContent = st.carrierFighters ? ownText('Carrier fighters: On') : ownText('Carrier fighters: Off');
    launches.classList.toggle('on', st.carrierFighters);
    fogBtn.textContent = st.fog ? ownText('Fog of War: On') : ownText('Fog of War: Off');
    fogBtn.classList.toggle('on', st.fog);
    hotBtn.textContent = st.hotjoin ? ownText('Hot Join: On') : ownText('Hot Join: Off');
    hotBtn.classList.toggle('on', !!st.hotjoin);
    const dyn = isDynamic(st.mapFile);
    dynOpts.classList.toggle('hidden', !dyn);
    seeds.update();
    sizeBtns.forEach((b, i) => b.classList.toggle('on', dyn && dynamicSize(st.mapFile).key === DYNAMIC_SIZES[i].key));
  };

  const filled = () => players.filter(p => p.kind !== 'open' && !watching(p));
  const entryTurn = () => (isDynamic(st.mapFile) ? dynamicTurn(st.mapFile, teamsUsed().length, st.turn) : st.turn);
  const teamsUsed = () => [...new Set(filled().map(p => p.team))].sort((a, b) => a - b);
  const nameOf = (p, i) =>
    watching(p)
      ? p.kind === 'you' || mine(p)
        ? ownText('You')
        : p.name || 'Player'
      : p.kind === 'you'
      ? ownText('Your fleet')
      : p.kind === 'human'
        ? mine(p)
          ? ownText('Your fleet')
          : ownText("{name}'s fleet", { name: p.name })
        : p.kind === 'open'
          ? ownText('Open slot')
          : `${ownText(AI_KINDS.find(k => k[0] === p.kind)[1])} ${i}`;

  const fleetRows = [];
  const typing = e => document.activeElement === e;
  const fleetRow = i => {
    const P = () => players[i];
    const p = P(),
      edit = canEdit(p);
    const row = el(
      'div',
      'ib-fleet' + (i === view.sel ? ' sel' : '') + (p.kind === 'open' ? ' open' : '') + (mine(p) ? ' mine' : '') + (watching(p) ? ' watch' : '')
    );
    row.style.setProperty('--pc', colorOf(p, i));
    row.onclick = () => {
      if (view.sel !== i) {
        view.sel = i;
        sound('GUI_Button_Press_2_SFX');
        draw();
      }
    };
    const top = el('div', 'ib-fleet-top');
    const crest = el('div', 'ib-crest');
    if (!watching(p)) paintCrest(crest, p.faction);
    let who;
    if (p.kind === 'you') who = el('div', 'ib-who', ownText('You'));
    else if (p.kind === 'human') {
      who = el('div', 'ib-who' + (mine(p) ? '' : ' other'), p.name || 'Player');
      if (p.peer === 0) who.title = ownText('Host');
    } else if (host)
      who = select((net ? [OPEN, ...AI_KINDS] : AI_KINDS).map(([kind, name]) => [kind, ownText(name)]), p.kind, v => {
        const q = P();
        q.kind = v;
        if (v === 'open') q.army = [];
        else if (!q.army.length) q.army = randomArmy(rosterOf(q), q.budget);
        changed(null, true);
      });
    else who = el('div', 'ib-who other', p.kind === 'open' ? ownText('Open') : ownText(AI_KINDS.find(k => k[0] === p.kind)[1]));
    const fac = select(
      factions.map(f => [f, fLabel(f)]),
      p.faction,
      v => {
        const q = P();
        unify(q, v);
        changed(
          q,
          players.some(o => o !== q && o.team === q.team)
        );
      }
    );
    const team = select(
      [
        ...(p.kind === 'you' || p.kind === 'human' ? [[SPECTATOR_TEAM, ownText('Spectator')]] : []),
        ...Array.from({ length: INSTANT_MAX_TEAMS }, (_, t) => [t, ownText('Team {t}', { t: t + 1 })])
      ],
      p.team,
      v => {
        const q = P();
        const was = watching(q);
        setTeam(q, +v);
        changed(q, was !== watching(q));
      },
      'ib-team'
    );
    fac.disabled = team.disabled = !edit;
    const color = el('input', 'ib-color');
    color.type = 'color';
    color.value = colorOf(p, i);
    color.title = ownText('Fleet colour');
    color.disabled = !edit;
    color.onclick = e => e.stopPropagation();
    color.oninput = () => {
      P().color = color.value;
      row.style.setProperty('--pc', color.value);
    };
    color.onchange = () => changed(P());
    if (watching(p)) top.append(crest, who, team);
    else top.append(crest, who, fac, team, color);
    const bottom = el('div', 'ib-fleet-bottom');
    const refs = { row };
    if (p.kind === 'open') {
      bottom.append(el('div', 'ib-sum', ownText('Waiting for a player to join')));
    } else if (watching(p)) {
      bottom.append(el('div', 'ib-sum', ownText('Spectating · no fleet of their own')));
      if (net) {
        refs.ready = el('div', 'ib-ready');
        bottom.append(refs.ready);
      }
    } else {
      const bar = el('div', 'ib-bar');
      refs.fill = el('div', 'ib-bar-fill');
      bar.append(refs.fill);
      refs.sum = el('div', 'ib-sum');
      bottom.append(bar, refs.sum);
      if (net && p.kind === 'human') {
        refs.ready = el('div', 'ib-ready');
        bottom.append(refs.ready);
      }
    }
    const bud = el('input', 'ib-num ib-small');
    refs.bud = bud;
    bud.type = 'number';
    bud.min = INSTANT_BUDGET_MIN;
    bud.max = INSTANT_BUDGET_MAX;
    bud.step = 500;
    bud.value = p.budget;
    bud.title = ownText('Budget for this fleet');
    bud.disabled = !host;
    bud.onclick = e => e.stopPropagation();
    bud.onchange = () => {
      const q = P();
      q.budget = clampBudget(bud.value);
      bud.value = q.budget;
      prune(q);
      changed(q, q.kind === 'human' && !mine(q));
    };
    const dice = button(
      '🎲',
      () => {
        const q = P();
        q.army = randomArmy(rosterOf(q), q.budget);
        changed(q);
      },
      'ib-icon'
    );
    dice.title = ownText('Random fleet within the budget');
    dice.disabled = !edit || p.kind === 'open' || watching(p);
    const del = button(
      '✕',
      () => {
        const q = P();
        if (net && q.kind === 'human') net.kick(q.peer);
        else {
          players.splice(i, 1);
          view.sel = Math.max(0, Math.min(view.sel, players.length - 1));
          changed(null, true);
        }
      },
      'ib-icon'
    );
    del.title = p.kind === 'human' ? ownText('Remove this player from the game') : ownText('Remove');
    if (p.kind === 'you' || !host || mine(p)) del.style.visibility = 'hidden';
    if (watching(p)) bottom.append(del);
    else if (p.kind !== 'open') bottom.append(bud, dice, del);
    else bottom.append(del);
    row.append(top, bottom);
    return refs;
  };
  const fillRow = (refs, p) => {
    if (watching(p)) {
      if (refs.ready) {
        const ok = p.peer === 0 || p.ready;
        refs.ready.className = 'ib-ready' + (ok ? ' on' : '');
        refs.ready.textContent = p.peer === 0 ? ownText('Host') : ok ? ownText('Ready') : ownText('Not ready');
      }
      return;
    }
    if (p.kind !== 'open') {
      const spent = armyCost(rosterOf(p), p.army);
      refs.fill.style.width = Math.min(100, (100 * spent) / Math.max(1, p.budget)) + '%';
      refs.sum.textContent = `${ownText('Units: {count}', { count: p.army.length })} · ${money(spent)} / ${money(p.budget)}`;
      if (refs.ready) {
        const ok = p.peer === 0 || p.ready;
        refs.ready.className = 'ib-ready' + (ok ? ' on' : '');
        refs.ready.textContent = p.peer === 0 ? ownText('Host') : ok ? ownText('Ready') : ownText('Not ready');
      }
    }
    if (!typing(refs.bud)) refs.bud.value = p.budget;
  };
  const drawFleets = () => {
    players.forEach((p, i) => {
      const key = JSON.stringify([p.kind, p.peer, p.name, i === view.sel, mine(p), canEdit(p), host, p.faction, p.team, colorOf(p, i)]);
      let f = fleetRows[i];
      if (!f || f.key !== key) {
        const refs = fleetRow(i);
        refs.key = key;
        if (f) f.row.replaceWith(refs.row);
        else fleetList.appendChild(refs.row);
        fleetRows[i] = f = refs;
      }
      fillRow(f, p);
    });
    while (fleetRows.length > players.length) fleetRows.pop().row.remove();
    addBtn.disabled = !host;
    rollAll.disabled = !players.some(p => canEdit(p) && p.kind !== 'open' && !watching(p));
    const used = teamsUsed(),
      watchers = players.filter(watching).length;
    teamNote.textContent =
      (used.length < 2
        ? ownText('Put at least two teams on the field.')
        : ownText('Fleets: {count} · Teams: {count2} · players on one team share a faction', { count: filled().length, count2: used.length })) +
      (watchers ? ` · ${ownText('Spectators: {count}', { count: watchers })}` : '');
    teamNote.classList.toggle('bad', used.length < 2);
  };

  let armyKey = null;
  const drawArmy = () => {
    carrierPreview.hide();
    view.sel = Math.max(0, Math.min(view.sel, players.length - 1));
    const p = players[view.sel],
      i = view.sel,
      roster = rosterOf(p),
      spent = armyCost(roster, p.army),
      edit = canEdit(p) && p.kind !== 'open';
    const key = JSON.stringify([i, view.filter, p.kind, p.peer, p.team, p.faction, p.army, p.budget, edit, colorOf(p, i), nameOf(p, i)]);
    if (key === armyKey) return;
    armyKey = key;
    armyCol.style.setProperty('--pc', colorOf(p, i));
    armyCol.classList.toggle('watch', watching(p));
    nextEra.hidden = watching(p) || !edit;
    if (watching(p)) {
      armyTitle.textContent = ownText('{name} — Spectator', { name: nameOf(p, i) });
      rollOne.disabled = clearOne.disabled = true;
      meterFill.style.width = '0%';
      meterText.textContent = ownText('No fleet · no budget');
      chips.replaceChildren();
      const info = el('div', 'ib-watch');
      info.append(
        el('div', 'ib-watch-head', ownText('Spectator seat')),
        el(
          'p',
          '',
          ownText('This seat brings no ships. It watches the whole battle with the spectator overlay: follow any team, see its credits and combat power, read the battle log, and turn the fog of war on or off.')
        ),
        el('p', '', ownText('Pick a team number instead to fight with a fleet of your own.'))
      );
      catalog.replaceChildren(info);
      return;
    }
    armyTitle.textContent = `${nameOf(p, i)} — ${fLabel(p.faction)}`;
    rollOne.disabled = clearOne.disabled = !edit;
    meterFill.style.width = Math.min(100, (100 * spent) / Math.max(1, p.budget)) + '%';
    meterText.textContent = ownText('{spent} of {budget} · {budget2} left', { spent: money(spent), budget: money(p.budget), budget2: money(p.budget - spent) });
    chips.replaceChildren();
    for (const f of FILTERS) {
      const has = f.key === 'all' || roster.some(r => (f.key === 'hero' ? r.hero : !r.hero && f.of?.(r.cls)));
      if (!has) continue;
      const c = button(
        ownText(f.label),
        () => {
          view.filter = f.key;
          drawArmy();
        },
        'ib-chip' + (view.filter === f.key ? ' on' : '')
      );
      chips.appendChild(c);
    }
    const shown = roster.filter(r =>
      view.filter === 'all' ? true : view.filter === 'hero' ? r.hero : !r.hero && FILTERS.find(f => f.key === view.filter)?.of?.(r.cls)
    );
    const scroll = catalog.scrollTop;
    catalog.replaceChildren();
    if (!roster.length) catalog.appendChild(el('div', 'ib-empty', ownText('This faction has no space units to choose from.')));
    let group = null;
    for (const r of shown) {
      const g = r.hero ? ownText('Heroes') : ownText(CLASS_GROUPS.find(c => c.of(r.cls))?.label) || ownText('Other');
      if (view.filter === 'all' && g !== group) {
        group = g;
        catalog.appendChild(el('div', 'ib-group', g));
      }
      const picks = p.army.filter(pick => pickName(pick) === r.name);
      const n = picks.length;
      const row = el('div', 'ib-unit' + (n ? ' has' : ''));
      const ic = el('div', 'ib-unit-icon');
      const url = iconUrl(r.icon);
      if (url) ic.style.backgroundImage = `url(${url})`;
      const info = el('div', 'ib-unit-info');
      info.append(
        el('div', 'ib-unit-name', r.label),
        el('div', 'ib-unit-meta', `${money(r.cost)}${r.pop ? ownText(' · pop {pop}', { pop: r.pop }) : ''}${r.hero ? ownText(' · unique') : ''}`)
      );
      if (picks.some(pick => pickEra(pick) !== null)) {
        const counts = new Map();
        for (const pick of picks) {
          const selected = pickEra(pick);
          counts.set(selected, (counts.get(selected) || 0) + 1);
        }
        const summary = [...counts].map(([selected, count]) => (selected === null ? ownText('Default') : ownText('Era ') + selected) + ' × ' + count);
        info.appendChild(el('div', 'ib-unit-meta', summary.join(' · ')));
      }
      const count = el('div', 'ib-count', n ? String(n) : '');
      const remove = (e = null) => {
        let gone = 0;
        for (let k = e?.shiftKey ? 5 : 1; k > 0; k--) {
          let at = p.army.findLastIndex(pick => pickName(pick) === r.name && pickEra(pick) === view.unitEra);
          if (at < 0) at = p.army.findLastIndex(pick => pickName(pick) === r.name);
          if (at < 0) break;
          p.army.splice(at, 1);
          gone++;
        }
        if (gone) changed(p);
        return gone > 0;
      };
      const minus = button('−', remove, 'ib-icon');
      minus.disabled = !edit || !n;
      const plus = button('+', e => add(r, e?.shiftKey ? 5 : 1), 'ib-icon');
      plus.disabled = !edit || !canAdd(roster, p.army, p.budget, r);
      row.title = !edit
        ? ownText('Only this fleet’s owner can change it')
        : plus.disabled
          ? r.hero && n
            ? ownText('Heroes are unique')
            : ownText('Not enough budget left')
          : ownText('Click to add · right-click to remove · hold Shift for 5 at a time');
      carrierPreview.bind(row, () => ({
        label: r.label,
        ships: shipsOf(r.type),
        player: { factionName: p.faction, techLevel: 1 },
        era: view.unitEra ?? st.battleEra,
        enabled: st.carrierFighters
      }));
      row.onclick = e => {
        if (!plus.disabled) {
          sound('GUI_Button_Press_2_SFX');
          add(r, e.shiftKey ? 5 : 1);
        }
      };
      row.oncontextmenu = e => {
        e.preventDefault();
        if (edit && remove(e)) sound('GUI_Button_Press_2_SFX');
      };
      row.append(ic, info, minus, count, plus);
      catalog.appendChild(row);
    }
    catalog.scrollTop = scroll;
    function add(r, times = 1) {
      let put = 0;
      for (; put < times && canAdd(roster, p.army, p.budget, r); put++) p.army.push(fleetPick(r.name, view.unitEra));
      if (!put) return;
      const order = new Map(roster.map((x, k) => [x.name, k]));
      p.army.sort((left, right) => order.get(pickName(left)) - order.get(pickName(right)));
      changed(p);
    }
  };

  const bounds = new Map();
  const previews = new Map();
  const boundsOf = m => {
    if (!bounds.has(m))
      bounds.set(
        m,
        loadMap(m)
          .then(map => ({ min: { x: map.min[0], y: map.min[1] }, max: { x: map.max[0], y: map.max[1] } }))
          .catch(() => null)
      );
    return bounds.get(m);
  };
  const drawMarks = async () => {
    const m = st.mapFile,
      b = await boundsOf(m);
    if (m !== st.mapFile) return;
    previewMarks.replaceChildren();
    if (!b) return;
    const used = teamsUsed(),
      pts = entryPoints(b.min, b.max, used.length, entryTurn());
    const W = b.max.x - b.min.x,
      H = b.max.y - b.min.y;
    used.forEach((team, k) => {
      const at = pts[k],
        i = players.findIndex(p => p.team === team && p.kind !== 'open'),
        p = players[i];
      const mk = el('div', 'ib-mark');
      mk.style.left = `clamp(15px, ${((at.x - b.min.x) / W) * 100}%, calc(100% - 15px))`;
      mk.style.top = `clamp(15px, ${(1 - (at.y - b.min.y) / H) * 100}%, calc(100% - 15px))`;
      mk.style.setProperty('--pc', colorOf(p, i));
      mk.style.setProperty('--rot', -at.facing + 'rad');
      const arrow = el('div', 'ib-mark-arrow');
      const label = el('div', 'ib-mark-label', String(team + 1));
      mk.title = ownText('Team {team} — {faction}', { team: team + 1, faction: fLabel(p.faction) });
      mk.append(arrow, label);
      previewMarks.appendChild(mk);
    });
  };
  let shownMap = null;
  const viewKey = () => (isDynamic(st.mapFile) ? `${st.mapFile}|${teamsUsed().length}` : st.mapFile);
  const drawPreview = async () => {
    const m = st.mapFile,
      key = viewKey();
    shownMap = key;
    mapName.textContent = mapTitle(m);
    const n = mapHeader(m)?.players;
    if (isDynamic(m)) mapName.appendChild(el('span', '', ownText(' · generated for every fleet')));
    else if (n) mapName.appendChild(el('span', '', ownText(' · {n} player map', { n })));
    if (!previews.has(key))
      previews.set(
        key,
        loadMapPreview(m, { teams: Math.max(2, teamsUsed().length), instant: true })
          .then(cv => (cv ? cv.toDataURL() : ''))
          .catch(e => (console.warn('map preview', e), ''))
      );
    const url = await previews.get(key);
    if (key !== viewKey()) return;
    previewImg.style.backgroundImage = url ? `url(${url})` : '';
    previewImg.classList.toggle('none', !url);
    drawMarks();
  };
  const drawMaps = () => {
    mapList.replaceChildren();
    const rows = maps
      .filter(m => !isDynamic(m))
      .map(m => ({ m, name: mapTitle(m) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (maps.some(isDynamic)) rows.unshift({ m: null, name: ownText('Dynamic Map') });
    for (const { m, name } of rows) {
      const on = m ? m === st.mapFile : isDynamic(st.mapFile);
      const r = el('div', 'ib-maprow' + (m ? '' : ' ib-dynamic') + (on ? ' sel' : ''), name);
      if (!m) r.appendChild(el('span', 'ib-maptag', ownText('Generated')));
      if (!host) r.classList.add('locked');
      r.onclick = () => {
        const next = m || (isDynamic(st.mapFile) ? st.mapFile : resizeDynamic('medium'));
        if (!host || st.mapFile === next) return;
        st.mapFile = next;
        sound('GUI_Button_Press_2_SFX');
        for (const x of mapList.children) x.classList.toggle('sel', x === r);
        drawOpts();
        drawPreview();
        changed(null, true);
      };
      mapList.appendChild(r);
    }
    requestAnimationFrame(() => {
      const sel = mapList.querySelector('.sel');
      if (sel) mapList.scrollTop = sel.offsetTop - mapList.clientHeight / 2;
    });
  };

  const drawHost = () => {
    for (const b of [applyAll, fogBtn, spinBtn, hotBtn, ...sizeBtns]) b.disabled = !host;
    seeds.update();
    budgetIn.disabled = !host;
    if (!typing(budgetIn)) budgetIn.value = st.budget;
    if (!host) {
      const me = players.find(mine);
      go.textContent = me?.ready ? ownText('Not Ready') : ownText('Ready');
      go.classList.toggle('on', !!me?.ready);
    }
  };
  const draw = () => {
    error.textContent = '';
    drawOpts();
    drawHost();
    drawFleets();
    drawArmy();
    if (shownMap !== viewKey()) {
      if (!shownMap || shownMap.split('|')[0] !== st.mapFile) drawMaps();
      drawPreview();
    } else drawMarks();
    remember();
  };

  let done,
    ended = false,
    beat = 0;
  const offs = [];
  const finished = new Promise(r => (done = r));
  const onKey = e => {
    if (e.code === 'Escape' && document.activeElement !== chatIn && !document.activeElement?.classList.contains('dyn-seed-input')) {
      e.stopPropagation();
      close(false);
    }
  };
  function close(started, why = null) {
    carrierPreview.dispose();
    if (ended) return;
    ended = true;
    removeEventListener('keydown', onKey, true);
    clearInterval(beat);
    for (const off of offs) off();
    remember();
    root.remove();
    if (net && !started) {
      if (host) net.setListing(null);
      net.close();
      if (why) alert(why);
      mp.back?.();
    } else if (!started && cancel) cancel();
    done(started);
  }
  function toggleReady() {
    const me = players.find(mine);
    if (!me) return;
    if (!me.ready && !me.army.length && !watching(me)) {
      error.textContent = ownText('Add some ships to your fleet first.');
      return;
    }
    me.ready = !me.ready;
    net.send(0, { k: 'ready', on: me.ready });
    draw();
  }
  let building = false;
  async function launch() {
    if (building) return;
    // hot join: every open seat goes into the battle as a computer fleet that a joining player takes over
    const hot = !!(net && host && st.hotjoin);
    if (hot) for (const p of players) if (p.kind === 'open' && !watching(p) && !p.army.length) p.army = randomArmy(rosterOf(p), p.budget);
    const inBattle = p => (p.kind !== 'open' || hot) && !watching(p);
    const used = [...new Set(players.filter(inBattle).map(p => p.team))].sort((a, b) => a - b);
    if (used.length < 2) {
      error.textContent = ownText('At least two teams are needed for a battle.');
      return;
    }
    const empty = players.findIndex(p => p.kind !== 'open' && !watching(p) && !p.army.length);
    if (empty >= 0) {
      view.sel = empty;
      draw();
      error.textContent = ownText('{name} has no ships yet — add some or press Random.', { name: nameOf(players[empty], empty) });
      return;
    }
    if (net && players.some(p => p.kind === 'human' && p.peer !== 0 && !p.ready)) {
      error.textContent = ownText('Waiting for every player to press Ready.');
      return;
    }
    const index = new Map(used.map((t, k) => [t, k]));
    const teamFactions = used.map(t => players.find(p => p.team === t && inBattle(p)).faction);
    const all = colors();
    const fleets = players.map((p, i) => ({ p, color: all[i] })).filter(({ p }) => inBattle(p));
    const watchers = players.filter(p => p.kind === 'human' && watching(p));
    const setup = {
      mode: 'space',
      type: 'instant',
      mapFile: st.mapFile,
      credits: 0,
      popCap: 0,
      fog: st.fog,
      battleEra: st.battleEra,
      carrierFighters: st.carrierFighters,
      teamFactions,
      players: fleets.map(({ p, color }) =>
        p.kind === 'you'
          ? { human: true, team: index.get(p.team), color, auto: false }
          : p.kind === 'human'
            ? { human: true, peer: p.peer, name: p.name, team: index.get(p.team), color, auto: false }
            : { human: false, team: index.get(p.team), difficulty: p.kind === 'open' ? 'medium' : p.kind, color, auto: false }
      ),
      ...(hot ? { hotjoin: true } : {}),
      instant: { turn: entryTurn(), armies: fleets.map(({ p }) => p.army.slice()) },
      ...(players.some(p => p.kind === 'you' && watching(p)) ? { spectate: true } : {}),
      ...(watchers.length ? { spectators: watchers.map(p => p.peer), spectatorNames: watchers.map(p => p.name) } : {})
    };
    if (net) {
      setup.seed = crypto.getRandomValues(new Uint32Array(1))[0];
      setup.spaceWorker = !new URLSearchParams(location.search).has('nospaceworker');
      setup.battlefront = hostBattlefront();
      if (isDynamic(setup.mapFile)) {
        building = true;
        error.textContent = ownText('Building the map...');
        try {
          await shareDynamicMap(setup);
        } catch (e) {
          error.textContent = ownText('The map could not be built: ') + e.message;
          return;
        } finally {
          building = false;
        }
        error.textContent = '';
      }
      await tellPiloting(setup);
      net.setListing(null);
      if (!hot) net.lock(true);
      net.broadcast({ k: 'start', setup });
      mp.started?.({ st: { ...st }, players: JSON.parse(JSON.stringify(players)) });
    }
    const hotJoin = hot ? hotJoinFor(fleets, teamFactions, used) : null;
    close(true);
    audio?.unlock?.();
    start(setup, hotJoin);
  }

  // The seats a joining player can take (every player's and open seat's fleet) and how the staging screen shows them.
  function hotJoinFor(fleets, teamFactions, used) {
    const seats = [];
    fleets.forEach(({ p, color }, player) => {
      if (p.kind !== 'human' && p.kind !== 'open') return;
      const human = p.kind === 'human';
      seats.push({ player, peer: human ? p.peer : null, name: human ? p.name : '', was: '', team: p.team, color, faction: p.faction });
    });
    const byTeam = [];
    used.forEach((team, k) => (byTeam[team] = teamFactions[k]));
    for (let t = 0; t < byTeam.length; t++) byTeam[t] ||= teamFactions[0];
    const stagingState = { type: 'space', name: mp.gameName, mapFile: st.mapFile, teamFactions: byTeam, credits: 0, popCap: 0, fog: st.fog, preBuilt: true, hotjoin: true };
    return { seats, version: mp.version, data: mp.data, st: stagingState, meta: mp.kind !== 'lan' ? listingMeta() : null };
  }

  if (net && host) {
    offs.push(
      net.on('message', (from, m) => {
        const i = players.findIndex(p => p.kind === 'human' && p.peer === from),
          s = players[i];
        if (m.k === 'hello') {
          const refusal = helloRefusal(m, mp.data, mp.version);
          if (refusal) {
            net.send(from, { k: 'refuse', why: refusal });
            setTimeout(() => net.kick(from), 300);
            return;
          }
          if (!net.passwordAccepted(from, m)) return;
          if (s) return;
          const who = cleanName(m.name);
          const slot = players.find(p => p.kind === 'open' && p.was === who) || players.find(p => p.kind === 'open');
          if (!slot) {
            net.send(from, { k: 'refuse', why: 'The game is full.' });
            setTimeout(() => net.kick(from), 300);
            return;
          }
          const back = slot.was === who && slot.army.length;
          Object.assign(slot, { kind: 'human', peer: from, name: who, ready: false });
          net.admit(from);
          if (!back) slot.army = randomArmy(rosterOf(slot), slot.budget);
          const text = `${slot.name} joined the game.`;
          say('', text);
          net.broadcast({ k: 'chat', name: '', text });
          publish();
          draw();
        } else if (!s) return;
        else if (m.k === 'fleet' && m.fleet) {
          const f = m.fleet;
          if (Number.isInteger(f.team) && f.team >= SPECTATOR_TEAM && f.team < INSTANT_MAX_TEAMS && f.team !== s.team) setTeam(s, f.team);
          if (typeof f.faction === 'string' && factions.includes(f.faction) && f.faction !== s.faction) unify(s, f.faction);
          if (f.color === null || (typeof f.color === 'string' && /^#[0-9a-f]{6}$/i.test(f.color))) s.color = f.color;
          if (Array.isArray(f.army)) {
            s.army = f.army.slice(0, 4000);
            prune(s);
          }
          s.ready = false;
          publish();
          draw();
        } else if (m.k === 'ready') {
          s.ready = !!m.on && (s.army.length > 0 || watching(s));
          publish();
          draw();
        } else if (m.k === 'chat' && chatGate(from)) {
          const text = String(m.text || '').slice(0, 200);
          if (text) {
            say(s.name, text);
            net.broadcast({ k: 'chat', name: s.name, text });
          }
        }
      }),
      net.on('listing', (ok, why) => say('', listingNote(ok, why))),
      net.on('leave', peer => {
        const s = players.find(p => p.kind === 'human' && p.peer === peer);
        if (!s) return;
        const text = `${s.name} left the game.`;
        say('', text);
        net.broadcast({ k: 'chat', name: '', text });
        Object.assign(s, { kind: 'open', peer: undefined, name: '', ready: false, army: [] });
        publish();
        draw();
      }),
      net.on('closed', why => close(false, ownText('The connection to the game was lost (') + why + ').'))
    );
    if (mp.kind !== 'lan') beat = setInterval(listing, 30000);
  } else if (net) {
    offs.push(
      net.on('message', (from, m) => {
        if (from !== 0) return;
        if (m.k === 'state' && m.ib) {
          Object.assign(st, m.ib.st);
          players = Array.isArray(m.ib.players) ? m.ib.players : [];
          for (const p of players) if (p && typeof p === 'object') for (const k of ['name', 'was']) if (p[k]) p[k] = cleanName(p[k], '');
          draw();
        } else if (m.k === 'chat') say(cleanName(m.name, ''), m.text);
        else if (m.k === 'refuse') close(false, ownLine(m.why));
        else if (m.k === 'start' && m.setup && players.find(mine)?.ready) {
          if (!validMatchSetup(m.setup, false, null, net.id) || m.setup.type !== 'instant') return close(false, ownText('Invalid instant battle settings.'));
          close(true);
          audio?.unlock?.();
          start(m.setup);
        }
      }),
      net.on('closed', why =>
        close(false, why === 'host left' ? ownText('The host closed the game.') : ownText('The connection to the game was lost (') + why + ').')
      )
    );
  }

  addEventListener('keydown', onKey, true);
  document.body.appendChild(root);
  draw();
  if (net && host) {
    net.lock(false);
    publish();
    for (const line of mp.invites || []) say('', line.text, line.copy);
  }
  if (net && !host) say('', 'You joined the game. Build your fleet and press Ready.');
  return true;
}
