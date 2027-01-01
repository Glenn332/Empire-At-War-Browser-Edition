import { spaceTickets, ticketPosition } from './battlefronttickets.js';
import { iconUrl } from '../icons.js';
import { unitTypeOf } from './hangar.js';
import { ownLine, ownText } from '../ownlabels.js';
import { BUTTON, padKey } from '../padlayouts.js';

const FONT = 'Bahnschrift, "DIN Alternate", Rajdhani, "Segoe UI", system-ui, sans-serif';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const leadOf = e => (e && e.isSquad ? e.fighters[0] : e);
const OWN = '#7cc7ff',
  FOE = '#ff7a64',
  HUD = '#eef3f8';

// The land Battlefront menus' look: glass panels with a light top line, spaced capital headings, outlined
// buttons with a solid primary, toggle switches, filled sliders, slim stat bars and clean tables.
export const MENU_CSS = `
.ss-deploy { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; pointer-events: none; font: 600 12px ${FONT}; color: #eef3f8; background: radial-gradient(ellipse at center, rgba(2,4,8,.35), rgba(2,4,8,.7)); }
.ss-replaced { background: none; } .ss-replaced > .ss-dep { display: none; }
.ss-own { display: none; } .ss-replaced > .ss-own { display: block; position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: auto; }
.ss-frame { pointer-events: auto; position: relative; display: flex; flex-direction: column; max-height: 94vh; padding: 20px 24px; box-sizing: border-box; color: #eef3f8; font-family: ${FONT}; background: linear-gradient(180deg, rgba(14,20,28,.94), rgba(6,10,16,.92)); border-top: 2px solid #eef3f8; box-shadow: 0 24px 60px rgba(0,0,0,.55), 0 0 0 1px rgba(255,255,255,.06); scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.3) transparent; }
.ss-frame.ss-dep { width: min(1180px, 96vw); }
.ss-head { display: flex; align-items: baseline; justify-content: space-between; gap: 20px; padding-bottom: 14px; margin-bottom: 14px; border-bottom: 1px solid rgba(255,255,255,.1); }
.ss-title { font: 600 24px ${FONT}; letter-spacing: .22em; color: #eef3f8; text-transform: uppercase; }
.ss-subt { font: 600 11px ${FONT}; letter-spacing: .18em; text-transform: uppercase; color: rgba(225,234,244,.62); text-align: right; }
.ss-body { display: flex; gap: 24px; min-height: 0; }
.ss-mapbox { flex: 0 0 auto; width: min(460px, 42vw, calc(94vh - 183px)); }
.ss-map { display: block; width: 100%; height: auto; aspect-ratio: 1; background: rgba(6,10,16,.9); box-shadow: 0 0 0 1px rgba(255,255,255,.14); cursor: crosshair; }
.ss-hint { margin-top: 10px; font: 600 10px ${FONT}; letter-spacing: .16em; text-transform: uppercase; color: rgba(225,234,244,.62); }
.ss-side { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.ss-label { margin: 2px 0 10px; font: 600 11px ${FONT}; letter-spacing: .2em; color: rgba(225,234,244,.62); text-transform: uppercase; }
.ss-list { max-height: 330px; overflow-y: auto; padding-right: 2px; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.3) transparent; }
.ss-ships { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 6px; margin-bottom: 10px; }
.ss-ship { position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 10px 6px 8px; cursor: pointer; text-align: center; font: 600 10px ${FONT}; letter-spacing: .08em; text-transform: uppercase; color: rgba(225,234,244,.62); background: rgba(255,255,255,.035); border: 1px solid rgba(255,255,255,.09); transition: background .12s, border-color .12s, color .12s; }
.ss-ship:hover { color: #eef3f8; background: rgba(255,255,255,.08); border-color: rgba(255,255,255,.3); }
.ss-ship.on { color: #eef3f8; background: rgba(255,255,255,.12); border-color: rgba(255,255,255,.75); box-shadow: inset 0 -2px 0 #eef3f8; }
.ss-ship img, .ss-ship .ss-noimg { width: 54px; height: 54px; object-fit: contain; background: #000; box-shadow: 0 0 0 1px rgba(255,255,255,.14); }
.ss-ship .ss-nm { line-height: 1.25; min-height: 2.5em; overflow-wrap: anywhere; }
.ss-ship .ss-tg { font-size: 9px; letter-spacing: .14em; color: rgba(225,234,244,.62); opacity: .8; }
.ss-ship .ss-hb { align-self: stretch; height: 3px; background: rgba(255,255,255,.14); }
.ss-ship .ss-hb i { display: block; height: 100%; }
.ss-empty { padding: 22px 12px; font: 600 11px ${FONT}; letter-spacing: .12em; text-transform: uppercase; color: rgba(225,234,244,.62); text-align: center; line-height: 1.6; }
.ss-info { display: flex; gap: 16px; padding: 12px 14px; background: rgba(255,255,255,.035); border-left: 2px solid #eef3f8; }
.ss-info img, .ss-info .ss-noimg { width: 92px; height: 92px; flex: none; object-fit: contain; background: #000; box-shadow: 0 0 0 1px rgba(255,255,255,.14); }
.ss-info .ss-iname { font: 600 17px ${FONT}; letter-spacing: .12em; color: #eef3f8; text-transform: uppercase; }
.ss-info .ss-irole { margin: 3px 0 10px; font: 500 11px ${FONT}; letter-spacing: .03em; color: rgba(225,234,244,.62); }
.ss-stats { display: grid; grid-template-columns: 84px 1fr; gap: 6px 10px; align-items: center; font: 600 10px ${FONT}; letter-spacing: .16em; text-transform: uppercase; color: rgba(225,234,244,.62); }
.ss-sb { height: 4px; background: rgba(255,255,255,.14); }
.ss-sb i { display: block; height: 100%; background: #eef3f8; }
.ss-tip { font: 500 11px ${FONT}; letter-spacing: .04em; color: rgba(225,234,244,.62); }
.ss-bar2 { display: flex; align-items: center; gap: 10px; margin-top: auto; padding-top: 14px; }
.ss-keys { flex: 1; font: 600 11px ${FONT}; letter-spacing: .12em; text-transform: uppercase; color: rgba(225,234,244,.62); }
.ss-btn { appearance: none; box-sizing: border-box; flex: none; height: 36px; min-width: 120px; padding: 0 20px; cursor: pointer; white-space: nowrap; font: 600 12px ${FONT}; letter-spacing: .18em; text-transform: uppercase; color: #eef3f8; background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.28); border-radius: 0; transition: background .12s, border-color .12s, color .12s; }
.ss-btn:hover:not(:disabled) { background: rgba(255,255,255,.14); border-color: rgba(255,255,255,.8); }
.ss-btn:active:not(:disabled) { background: rgba(255,255,255,.22); }
.ss-btn.go { min-width: 150px; color: #0a0f16; background: #eef3f8; border-color: #eef3f8; }
.ss-btn.go:hover:not(:disabled) { background: #fff; border-color: #fff; }
.ss-btn:disabled { cursor: default; opacity: .38; }
.ss-btn.go:disabled { color: rgba(225,234,244,.62); background: rgba(255,255,255,.08); border-color: rgba(255,255,255,.2); opacity: 1; }
.ss-set { position: fixed; inset: 0; z-index: 66; display: flex; align-items: center; justify-content: center; background: rgba(2,4,8,.6); font: 600 12px ${FONT}; color: #eef3f8; }
.ss-set.hidden { display: none; }
.ss-frame.ss-setbox { width: min(580px, 94vw); }
.ss-setbody { overflow-y: auto; padding: 4px 6px 2px 0; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.3) transparent; }
.ss-setgrp { margin: 14px 0 4px; font: 600 11px ${FONT}; letter-spacing: .2em; color: #eef3f8; text-transform: uppercase; }
.ss-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 34px; border-bottom: 1px solid rgba(255,255,255,.06); font: 600 11px ${FONT}; letter-spacing: .14em; text-transform: uppercase; color: rgba(225,234,244,.62); }
.ss-row:hover { color: #eef3f8; }
.ss-row span { color: inherit; }
.ss-row .ss-rng { display: flex; align-items: center; gap: 12px; }
.ss-row input[type=range] { appearance: none; width: 190px; height: 18px; margin: 0; background: transparent; cursor: pointer; }
.ss-row input[type=range]::-webkit-slider-runnable-track { height: 3px; background: linear-gradient(90deg, #eef3f8 var(--fill, 50%), rgba(255,255,255,.18) var(--fill, 50%)); }
.ss-row input[type=range]::-webkit-slider-thumb { appearance: none; width: 12px; height: 12px; margin-top: -4.5px; background: #eef3f8; border-radius: 50%; box-shadow: 0 0 0 3px rgba(238,243,248,.18); }
.ss-row input[type=range]::-moz-range-track { height: 3px; background: rgba(255,255,255,.18); }
.ss-row input[type=range]::-moz-range-progress { height: 3px; background: #eef3f8; }
.ss-row input[type=range]::-moz-range-thumb { width: 12px; height: 12px; border: 0; background: #eef3f8; border-radius: 50%; }
.ss-row input[type=checkbox] { appearance: none; position: relative; margin: 0; width: 34px; height: 18px; cursor: pointer; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.25); border-radius: 9px; transition: background .15s; }
.ss-row input[type=checkbox]::after { content: ''; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: rgba(225,234,244,.62); transition: left .15s, background .15s; }
.ss-row input[type=checkbox]:checked { background: rgba(238,243,248,.85); border-color: #eef3f8; }
.ss-row input[type=checkbox]:checked::after { left: calc(100% - 14px); background: #0a0f16; }
.ss-row b { width: 62px; text-align: right; font: 600 13px ${FONT}; font-variant-numeric: tabular-nums; letter-spacing: .02em; text-transform: none; color: #eef3f8; }
.ss-note { padding-top: 10px; font: 500 11px ${FONT}; letter-spacing: .04em; color: rgba(225,234,244,.62); }
.ss-end { position: fixed; inset: 0; z-index: 64; display: flex; align-items: center; justify-content: center; background: rgba(2,4,8,.65); font: 600 12px ${FONT}; color: #eef3f8; animation: ss-in .6s ease-out; }
.ss-frame.ss-endbox { width: min(1000px, 96vw); }
.ss-endbody { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; padding: 6px 0 4px; overflow-y: auto; }
.ss-endbody canvas { width: 100%; height: auto; display: block; box-shadow: 0 0 0 1px rgba(255,255,255,.1); }
.ss-title.won { color: #7cc7ff; } .ss-title.lost { color: ${FOE}; }
.ss-you { margin-top: 12px; font: 600 12px ${FONT}; letter-spacing: .06em; line-height: 1.7; color: #eef3f8; }
.ss-you em { font-style: normal; letter-spacing: .14em; text-transform: uppercase; font-size: 10px; color: rgba(225,234,244,.62); }
.ss-tbl { width: 100%; border-collapse: collapse; font: 600 12px ${FONT}; font-variant-numeric: tabular-nums; color: #eef3f8; }
.ss-tbl th { text-align: left; padding: 4px 8px 6px; font: 600 10px ${FONT}; letter-spacing: .16em; text-transform: uppercase; color: rgba(225,234,244,.62); border-bottom: 1px solid rgba(255,255,255,.22); }
.ss-tbl td { padding: 6px 8px; border-bottom: 1px solid rgba(255,255,255,.06); }
.ss-tbl td:not(:first-child), .ss-tbl th:not(:first-child) { text-align: right; }
.ss-tbl tr.me td { background: rgba(255,255,255,.09); }
.ss-tbl tr.me td:first-child { box-shadow: inset 2px 0 0 #eef3f8; }
.ss-aw div { display: flex; justify-content: space-between; gap: 16px; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,.07); font: 600 12px ${FONT}; letter-spacing: .06em; color: #eef3f8; }
.ss-aw b { font-size: 10px; letter-spacing: .16em; text-transform: uppercase; color: rgba(225,234,244,.62); margin-right: 6px; font-weight: 600; }
`;

const tag = (cls, html = '') => {
  const d = document.createElement('div');
  d.className = cls;
  if (html) d.innerHTML = html;
  return d;
};

export function buildDeploy(ss) {
  const d = (ss.deploy = tag('ss-deploy hidden'));
  d.innerHTML = `<div class="ss-frame ss-dep"><div class="ss-head"><div class="ss-title">${ownText('Deploy')}</div><div class="ss-subt"></div></div>
    <div class="ss-body"><div class="ss-mapbox"><canvas class="ss-map" width="440" height="440"></canvas><div class="ss-hint"></div></div>
    <div class="ss-side"><div class="ss-list"></div><div class="ss-info"></div><div class="ss-tip"></div></div></div>
    <div class="ss-bar2"><div class="ss-keys"></div><button class="ss-btn ss-retb hidden">${ownText('Retreat')}</button><button class="ss-btn ss-setb">${ownText('Settings')}</button><button class="ss-btn go ss-launch" disabled>${ownText('Launch')}</button></div></div>`;
  document.body.appendChild(d);
  // Galactic conquest: the fleet can withdraw from the deploy screen, as from the battle's own command bar.
  const ret = d.querySelector('.ss-retb'),
    g = ss.game;
  if (g.setup && g.setup.campaign) {
    ret.classList.remove('hidden');
    ret.onclick = () => g.retreatClicked && g.retreatClicked();
  }
  ss.titleEl = d.querySelector('.ss-title');
  ss.hintEl = d.querySelector('.ss-hint');
  ss.listEl = d.querySelector('.ss-list');
  ss.subEl = d.querySelector('.ss-subt');
  ss.scoreEl = d.querySelector('.ss-keys');
  ss.infoEl = d.querySelector('.ss-info');
  ss.tipEl = d.querySelector('.ss-tip');
  ss.mapEl = d.querySelector('.ss-map');
  ss.launchBtn = d.querySelector('.ss-launch');
  ss.launchBtn.onclick = () => ss.launch();
  d.querySelector('.ss-setb').onclick = () => openSettings(ss);
  ss.tipNumber = Math.floor(Math.random() * 1000);
  ss.listEl.addEventListener('click', e => {
    const it = e.target.closest('.ss-ship');
    const c = it && ss.cands[+it.dataset.i];
    if (c) ss.choose(c);
  });
  ss.listEl.addEventListener('dblclick', e => {
    const it = e.target.closest('.ss-ship');
    const c = it && ss.cands[+it.dataset.i];
    if (c) {
      ss.choose(c);
      ss.launch();
    }
  });
  ss.mapEl.addEventListener('mousedown', e => {
    e.stopPropagation();
    const R = ss.mapEl.getBoundingClientRect(),
      k = ss.mapEl.width / R.width,
      x = (e.clientX - R.left) * k,
      y = (e.clientY - R.top) * k,
      M = (ss.mapView ||= {});
    let best = null,
      bd = 16 * 16;
    for (const c of ss.cands) {
      const L = leadOf(c);
      if (!L || !M.to) continue;
      const p = M.to(L.x, L.y),
        dd = (p[0] - x) ** 2 + (p[1] - y) ** 2;
      if (dd < bd) {
        bd = dd;
        best = c;
      }
    }
    if (best) {
      if (best === ss.pick && performance.now() - (ss.mapClick || 0) < 400) ss.launch();
      else ss.choose(best, false);
      ss.mapClick = performance.now();
    }
  });
  d.addEventListener('mousedown', e => {
    if (e.target.closest('.ss-frame')) e.stopPropagation();
  });
}

const statsOf = e => {
  const L = leadOf(e);
  let guns = 0;
  for (const h of L.hardpoints || []) if (h.isWeapon) guns++;
  if (L.weapon) guns += 2;
  return { hull: L.maxHealth || 0, shield: L.maxShield || 0, guns, speed: L.maxSpeed || 0 };
};

// A craft that can be bought (craftoffers.js): why it cannot be had now, else its price.
const craftOf = offer => unitTypeOf(offer.type) || offer.type;
const offerNote = (ss, offer) => ownLine(ss.offers.refusal(offer)) || (offer.price ? ownText('{price} points', { price: offer.price }) : ss.screens.label('Free'));

export function refreshDeploy(ss, all) {
  const tk = ss.tickets(),
    sd = ss.sides();
  const { screens } = ss;
  if (ss.screensDrawn !== screens.version) {
    ss.screensDrawn = screens.version;
    ss.listSig = '';
    ss.titleEl.textContent = screens.label('Title');
    ss.hintEl.textContent = screens.label('Map_Hint');
    ss.tipEl.textContent = screens.tip(ss.tipNumber, 0);
  }
  ss.subEl.textContent = `${sd.ours.join(' + ')}${tk ? `  ·  ${screens.label('Amount', { amount: tk.ours })}` : ''}`;
  const ww = ss.waitWave && ss.director.waveIn(ss.game.human.team);
  ss.launchBtn.textContent = ss.waitWave ? ownText('Next wave {ww}s', { ww: Math.ceil(ww || 0) }) : ownText('Launch');
  const S = ss.score;
  ss.scoreEl.textContent = ownText('{value}  ·  score {points}{value2}, {kills} kills, {assists} assists', { value: screens.label('Ready'), points: S.points, value2: ss.offers.mine ? ` (${ss.offers.points} to spend)` : '', kills: S.kills, assists: S.assists });
  drawMap(ss);
  const sig = all.map(e => e.id + ':' + Math.round(ss.healthOf(e) * 20) + ':' + (ss.typeCount.get(e.type) || 0) + (e.isOffer ? ':' + ss.offers.refusal(e) : '')).join(',') + '|' + (ss.pick ? ss.pick.id : '');
  if (sig === ss.listSig) return;
  ss.listSig = sig;
  if (!all.length) {
    ss.listEl.innerHTML = `<div class="ss-empty">${screens.label('Empty').split('\n').map(esc).join('<br>')}</div>`;
    ss.infoEl.innerHTML = '';
    ss.launchBtn.disabled = true;
    return;
  }
  let html = '';
  for (const [key, label] of ss.groups()) {
    const list = all.map((e, i) => [e, i]).filter(([e]) => ss.groupOf(e) === key);
    if (!list.length) continue;
    html += `<div class="ss-label">${esc(label)}</div><div class="ss-ships">`;
    for (const [e, i] of list) {
      const L = leadOf(e),
        icon = iconUrl(e.type.str('Icon_Name')) || iconUrl((e.isOffer ? craftOf(e) : L.type).str('Icon_Name')),
        hp = ss.healthOf(e),
        n = e.isOffer ? offerNote(ss, e) : e.isSeat ? ownText('{count} guns', { count: e.hardpoints.length }) : e.isHangar ? ownText('{ready} craft ready', { ready: e.ready }) : e.isSquad ? (e.fighters.length > 1 ? ownText('{count} craft', { count: e.fighters.length }) : ownText('{type} ready', { type: ss.typeCount.get(e.type) || 1 })) : ownText('Captain');
      html += `<div class="ss-ship${e === ss.pick ? ' on' : ''}" data-i="${i}">${icon ? `<img src="${icon}">` : '<div class="ss-noimg"></div>'}<div class="ss-nm">${esc(e.name)}</div><div class="ss-tg">${esc(n)}</div><div class="ss-hb"><i style="width:${Math.round(hp * 100)}%;background:${hp < 0.3 ? FOE : '#eef3f8'}"></i></div></div>`;
    }
    html += '</div>';
  }
  ss.listEl.innerHTML = html;
  ss.launchBtn.disabled = !ss.pick;
  const e = ss.pick;
  if (!e) {
    ss.infoEl.innerHTML = '';
    return;
  }
  if (e.isOffer) {
    const icon = iconUrl(e.type.str('Icon_Name')) || iconUrl(craftOf(e).str('Icon_Name'));
    ss.infoEl.innerHTML = `${icon ? `<img src="${icon}">` : '<div class="ss-noimg"></div>'}<div style="flex:1;min-width:0"><div class="ss-iname">${esc(e.name)}</div><div class="ss-irole">${[e.kind, offerNote(ss, e), ...(e.notes || [])].map(esc).join(' · ')}</div><div class="ss-tip">${esc(e.text)}</div></div>`;
    ss.launchBtn.disabled = !!ss.offers.refusal(e);
    return;
  }
  if (e.isHangar) {
    const types = [...new Set(e.H.slots.filter(x => x.type).map(x => x.type))],
      icon = e.type && iconUrl(e.type.str('Icon_Name'));
    ss.infoEl.innerHTML = `${icon ? `<img src="${icon}">` : '<div class="ss-noimg"></div>'}<div style="flex:1;min-width:0"><div class="ss-iname">${ownText('Hangar')}</div><div class="ss-irole">${ownText('Pilot · {ready} of {count} pads ready', { ready: e.ready, count: e.H.slots.length })}</div><div class="ss-tip">${ownText('You start on foot at the crew door. Walk to any parked fighter or bomber and press {key} to take off.', { key: ss.pad.active ? padKey('foot', BUTTON.A) : 'E' })}<br>${ownText('Parked here:')} ${esc(types.map(t => t.name.replace(/_/g, ' ')).join(', ') || '-')}</div></div>`;
    return;
  }
  if (e.isSeat) {
    const icon = iconUrl(e.type.str('Icon_Name')),
      captain = ss.net ? ss.net.pilotName(e.ship) : null;
    ss.infoEl.innerHTML = `${icon ? `<img src="${icon}">` : '<div class="ss-noimg"></div>'}<div style="flex:1;min-width:0"><div class="ss-iname">${esc(e.name)}</div><div class="ss-irole">${ownText('Gunner · {count} guns', { count: e.hardpoints.length })} · ${esc(captain ? ownText('captain {captain}', { captain }) : ownText('flown by the computer'))}</div><div class="ss-tip">${ownText('Man this battery while the ship flies. Aim with the mouse and hold the left button: every gun of the seat that can bear fires where you aim. Enter leaves the seat.')}</div></div>`;
    return;
  }
  const L = leadOf(e),
    icon = iconUrl(e.type.str('Icon_Name')) || iconUrl(L.type.str('Icon_Name')),
    mine = statsOf(e),
    top = { hull: 1, shield: 1, guns: 1, speed: 1 };
  for (const c of all) {
    const s = statsOf(c);
    for (const k in top) top[k] = Math.max(top[k], s[k]);
  }
  const bar = (label, v) => `<span>${label}</span><div class="ss-sb"><i style="width:${Math.round(clamp(v, 0.04, 1) * 100)}%"></i></div>`;
  const cls = ss.groupOf(e).toLowerCase();
  ss.infoEl.innerHTML = `${icon ? `<img src="${icon}">` : '<div class="ss-noimg"></div>'}<div style="flex:1;min-width:0"><div class="ss-iname">${esc(e.name)}</div><div class="ss-irole">${L.isFighter ? ownText('Pilot') : ownText('Captain')} · ${esc(ownText(cls))}</div><div class="ss-stats">${bar(ownText('Hull'), mine.hull / top.hull)}${bar(ownText('Shields'), mine.shield / top.shield)}${bar(ownText('Firepower'), mine.guns / top.guns)}${bar(ownText('Speed'), mine.speed / top.speed)}</div></div>`;
}

export function drawMap(ss, cv = ss.mapEl, controls) {
  if (!cv) return;
  const x = cv.getContext('2d'),
    w = ss.world,
    W = cv.width,
    pad = 10,
    sx = w.max.x - w.min.x,
    sy = w.max.y - w.min.y,
    s = (W - pad * 2) / Math.max(sx, sy),
    team = ss.game.human.team,
    left = ss.toggleOrbitMap ? (W - sx * s) / 2 : pad,
    top = ss.toggleOrbitMap ? (W - sy * s) / 2 : W - pad - sy * s,
    to = (px, py) => [left + (px - w.min.x) * s, top + (w.max.y - py) * s];
  controls?.begin(left, top, s, w.min.x, w.max.y, w.max.x, w.min.y);
  if (cv === ss.mapEl) (ss.mapView ||= {}).to = to;
  x.clearRect(0, 0, W, W);
  x.fillStyle = 'rgba(6,10,16,0.92)';
  x.fillRect(0, 0, W, W);
  const background = ss.orbitBackground;
  if (background) {
    x.globalAlpha = 0.7;
    const scale = (W - pad * 2) / Math.max(background.width, background.height),
      width = background.width * scale,
      height = background.height * scale;
    x.drawImage(background, (W - width) / 2, (W - height) / 2, width, height);
    x.globalAlpha = 1;
  }
  x.strokeStyle = 'rgba(255,255,255,0.06)';
  x.lineWidth = 1;
  for (let i = 1; i < 8; i++) {
    const v = pad + ((W - pad * 2) * i) / 8;
    x.beginPath();
    x.moveTo(v, pad);
    x.lineTo(v, W - pad);
    x.moveTo(pad, v);
    x.lineTo(W - pad, v);
    x.stroke();
  }
  x.strokeStyle = 'rgba(255,255,255,0.35)';
  x.setLineDash([4, 4]);
  const e0 = to(w.min.x + 700, w.max.y - 700),
    e1 = to(w.max.x - 700, w.min.y + 700);
  x.strokeRect(e0[0], e0[1], e1[0] - e0[0], e1[1] - e0[1]);
  x.setLineDash([]);
  const cands = new Set(ss.cands.map(leadOf));
  if (ss.director && ss.director.hangars)
    for (const Hg of ss.director.hangars.values()) {
      if (Hg.gone) continue;
      const pts = [
        [-Hg.D / 2, -Hg.W / 2],
        [Hg.D / 2, -Hg.W / 2],
        [Hg.D / 2, Hg.W / 2],
        [-Hg.D / 2, Hg.W / 2]
      ].map(([a, b]) => Hg.toWorld(a, b, 0));
      x.strokeStyle = Hg.team === team ? OWN : FOE;
      x.lineWidth = Hg.team === team && ss.pick && ss.pick.isHangar ? 2.5 : 1.2;
      x.beginPath();
      pts.forEach((p, i) => {
        const [qx, qy] = to(p.x, p.y);
        if (i) x.lineTo(qx, qy);
        else x.moveTo(qx, qy);
      });
      x.closePath();
      x.stroke();
    }
  for (const u of w.units) {
    if (u.dead || u.hyper || u.player.id < 0 || !u.targetableUnit) continue;
    const [px, py] = to(u.x, u.y),
      mine = u.player.team === team;
    controls?.mark(u, px, py);
    x.fillStyle = mine ? OWN : FOE;
    if (u.isStation) {
      x.fillRect(px - 6, py - 6, 12, 12);
      x.strokeStyle = 'rgba(0,0,0,0.7)';
      x.strokeRect(px - 6, py - 6, 12, 12);
    } else if (u.isFighter) {
      x.globalAlpha = cands.has(u) ? 1 : 0.55;
      x.fillRect(px - 1.5, py - 1.5, 3, 3);
      x.globalAlpha = 1;
    } else if (u.isMobile) {
      x.beginPath();
      x.arc(px, py, cands.has(u) ? 5 : 4, 0, Math.PI * 2);
      x.fill();
    } else {
      x.globalAlpha = 0.7;
      x.fillRect(px - 2.5, py - 2.5, 5, 5);
      x.globalAlpha = 1;
    }
  }
  const P = leadOf(ss.pick);
  if (P && !P.dead) {
    const [px, py] = to(P.x, P.y),
      t = (performance.now() / 600) % 1;
    x.strokeStyle = '#ffffff';
    x.lineWidth = 2;
    x.beginPath();
    x.arc(px, py, 9, 0, Math.PI * 2);
    x.stroke();
    x.globalAlpha = 1 - t;
    x.beginPath();
    x.arc(px, py, 9 + t * 14, 0, Math.PI * 2);
    x.stroke();
    x.globalAlpha = 1;
  }
}

const syncPage = (id, value) => {
  const el = document.getElementById(id);
  if (!el) return;
  if (el.type === 'checkbox') el.checked = !!value;
  else el.value = el.dataset.kept = value;
};

export function openSettings(ss) {
  if (!ss.setEl) buildSettings(ss);
  ss.setEl.classList.remove('hidden');
  ss.unlockPointer();
}

function buildSettings(ss) {
  const E = (ss.setEl = tag('ss-set hidden'));
  E.innerHTML = `<div class="ss-frame ss-setbox"><div class="ss-head"><div class="ss-title">${ownText('Space Battlefront Settings')}</div></div><div class="ss-setbody"></div><div class="ss-bar2"><div class="ss-keys"></div><button class="ss-btn go">${ownText('Done')}</button></div></div>`;
  document.body.appendChild(E);
  const body = E.querySelector('.ss-setbody'),
    C = ss.cfg;
  const group = t => body.appendChild(tag('ss-setgrp')).append(t);
  const row = (label, input) => {
    const r = document.createElement('label');
    r.className = 'ss-row';
    const t = document.createElement('span');
    t.textContent = label;
    r.append(t, input);
    body.appendChild(r);
  };
  const range = (label, min, max, step, get, set, fmt) => {
    const box = document.createElement('div'),
      i = document.createElement('input'),
      v = document.createElement('b');
    box.className = 'ss-rng';
    i.type = 'range';
    i.min = min;
    i.max = max;
    i.step = step;
    i.value = get();
    v.textContent = fmt(+i.value);
    const fill = () => i.style.setProperty('--fill', `${((i.value - i.min) / (i.max - i.min || 1)) * 100}%`);
    fill();
    i.oninput = () => {
      set(+i.value);
      v.textContent = fmt(+i.value);
      fill();
    };
    box.append(i, v);
    row(label, box);
  };
  const check = (label, get, set) => {
    const i = document.createElement('input');
    i.type = 'checkbox';
    i.checked = !!get();
    i.onchange = () => set(i.checked);
    row(label, i);
  };
  const cfg = (key, page, scale = 1) => v => {
    C[key] = typeof v === 'boolean' ? v : v / scale;
    ss.saveCfg();
    syncPage(page, typeof v === 'boolean' ? v : v);
  };
  const global = (name, store, page) => v => {
    globalThis[name] = v;
    try {
      localStorage.setItem(store, String(v));
    } catch {}
    syncPage(page, v);
  };
  group(ownText('Flight'));
  range(ownText('Mouse sensitivity'), 30, 250, 5, () => Math.round(C.sens * 100), cfg('sens', 'optSpaceSens', 100), v => `${(v / 100).toFixed(2)}x`);
  check(ownText('Invert mouse'), () => C.invert, cfg('invert', 'optSpaceInvert'));
  check(ownText('Mouse left and right rolls'), () => C.mouseRoll, cfg('mouseRoll', 'optSpaceRoll'));
  range(ownText('Stick centring'), 0, 30, 1, () => Math.round(C.ret * 10), cfg('ret', 'optSpaceCentre', 10), v => (v ? `${(v / 10).toFixed(1)}` : ownText('Off')));
  range(ownText('Fighter speed'), 50, 200, 5, () => Math.round((C.speed ?? 1) * 100), cfg('speed', 'optSpaceSpeed', 100), v => `${v}%`);
  range(ownText('Fighter size (next battle)'), 100, 400, 25, () => Math.round((C.size ?? 1) * 100), cfg('size', 'optSpaceSize', 100), v => `${(v / 100).toFixed(2)}x`);
  range(ownText('Camera distance'), 60, 200, 5, () => Math.round(C.cam * 100), cfg('cam', 'optSpaceCam', 100), v => `${(v / 100).toFixed(2)}x`);
  check(ownText('Overlord mode: scroll far out (or L) for the tactical view'), () => C.overlord, cfg('overlord', 'optSpaceOverlord'));
  group(ownText('Aim'));
  check(ownText('Aim assist'), () => C.assist, cfg('assist', 'optSpaceAssist'));
  range(ownText('Sticky aim strength'), 0, 200, 10, () => Math.round((C.sticky ?? 0.25) * 100), cfg('sticky', 'optSpaceSticky', 100), v => (v ? `${v}%` : ownText('Off')));
  group(ownText('Battle'));
  range(ownText('Enemy pilot skill'), 0, 100, 10, () => Math.round((C.skill ?? 0.5) * 100), cfg('skill', 'optSpaceSkill', 100), v => (v <= 20 ? ownText('Rookies {v}%', { v }) : v >= 80 ? ownText('Aces {v}%', { v }) : `${v}%`));
  range(ownText('Fighters per side'), 10, 150, 5, () => Math.round(+globalThis.spaceShooterCap || 50), global('spaceShooterCap', 'swr-space-cap', 'optSpaceCap'), v => String(v));
  if (ss.game.setup?.campaign) {
    body.appendChild(tag('ss-note')).append(ownText('Fighters and bombers share this limit, including carrier launches. Larger ships use your fleet and tactical population cap.'));
  } else {
    range(ownText('Frigates per side'), 0, 20, 1, () => Math.round(globalThis.spaceShooterShips ?? 4), global('spaceShooterShips', 'swr-space-ships', 'optSpaceShips'), v => (v ? String(v) : ownText('Off')));
    range(ownText('Capital ships per side'), 0, 10, 1, () => Math.round(globalThis.spaceShooterCapitals ?? 2), global('spaceShooterCapitals', 'swr-space-capitals', 'optSpaceCapitals'), v => (v ? String(v) : ownText('Off')));
    const setTickets = global('spaceShooterTickets', 'swr-space-tickets', 'optSpaceTickets');
    range(ownText('Space tickets'), 0, spaceTickets.length - 1, 1,
      () => ticketPosition(spaceTickets, +globalThis.spaceShooterTickets || 1200),
      index => setTickets(spaceTickets[index]), index => String(spaceTickets[index]));
    body.appendChild(tag('ss-note')).append(ownText('Fighters and warships per side change the battle at once; tickets apply from the next battle. The same settings are in Options, Tweaks.'));
  }
  E.querySelector('.ss-btn').onclick = () => E.classList.add('hidden');
  for (const ev of ['mousedown', 'keydown', 'wheel']) E.addEventListener(ev, e => e.stopPropagation());
}

export function showEnd(ss, won, next) {
  const g = ss.game,
    w = ss.world,
    S = ss.score,
    st = ss.stats,
    el = (ss.endEl = tag('ss-end')),
    mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`,
    sd = ss.sides(),
    counted = ss.screens.shows('Reinforcements'),
    tk = counted ? ss.tickets() : null,
    acc = st.shots ? Math.min(100, Math.round((st.hits / st.shots) * 100)) : null,
    aw = [];
  if (S.kills >= 5) aw.push([ownText('Ace'), ownText('{kills} kills in one battle', { kills: S.kills })]);
  if (st.capital) aw.push([ownText('Capital killer'), ownText('final blow on {capital}', { capital: st.capital })]);
  if (st.stations) aw.push([ownText('Station breaker'), ownText('final blow on a space station')]);
  if (!S.deaths && S.kills >= 3) aw.push([ownText('Untouchable'), ownText('never shot down')]);
  if (st.shots >= 60 && acc >= 35) aw.push([ownText('Marksman'), ownText('{acc}% of shots on target', { acc })]);
  if (S.assists >= 5) aw.push([ownText('Wingman'), ownText('{assists} assists', { assists: S.assists })]);
  if (st.bestStreak >= 8) aw.push([ownText('Unstoppable'), ownText('{bestStreak} kills in one life', { bestStreak: st.bestStreak })]);
  if (st.fighters >= 10) aw.push([ownText('Fighter screen'), ownText('{fighters} fighters and bombers downed', { fighters: st.fighters })]);
  el.innerHTML = `<div class="ss-frame ss-endbox"><div class="ss-head"><div class="ss-title"></div><div class="ss-subt"></div></div>
    <div class="ss-endbody"><div><div class="ss-label"${counted ? '' : ' hidden'}>${esc(ss.screens.label('Reinforcements'))}</div><canvas width="440" height="200"${counted ? '' : ' style="display:none"'}></canvas><div class="ss-you"></div></div>
    <div><div class="ss-label">${ownText('Top pilots and captains')}</div><table class="ss-tbl"></table><div class="ss-label" style="margin-top:12px">${ownText('Awards')}</div><div class="ss-aw"></div></div></div>
    <div class="ss-bar2"><div class="ss-keys">${ownText('Press A on a controller or Continue')}</div><button class="ss-btn go">${ownText('Continue')}</button></div></div>`;
  const T = el.querySelector('.ss-title');
  T.textContent = won ? ownText('Victory') : ownText('Defeat');
  T.classList.add(won ? 'won' : 'lost');
  el.querySelector('.ss-subt').textContent = `${ss.mapName()}  ·  ${sd.ours.join(' + ')}${tk ? ` ${tk.ours}` : ''}  vs  ${sd.theirs.join(' + ')}${tk ? ` ${tk.theirs}` : ''}  ·  ${mmss(w.time)}`;
  const you = el.querySelector('.ss-you'),
    line = (label, text) => {
      const d = document.createElement('div'),
        e = document.createElement('em');
      e.textContent = label + '  ';
      d.append(e, text);
      you.appendChild(d);
    };
  line(ownText('You'), ownText('{kills} kills, {assists} assists, {deaths} times shot down, score {points}', { kills: S.kills, assists: S.assists, deaths: S.deaths, points: S.points }));
  const accuracy = acc === null ? '-' : acc + '%',
    damage = st.dealt >= 10000 ? (st.dealt / 1000).toFixed(1) + 'k' : Math.round(st.dealt);
  line(ownText('Gunnery'), ownText('{accuracy} accuracy, {damage} damage, best streak {bestStreak}', { accuracy, damage, bestStreak: st.bestStreak }));
  line(ownText('Flown'), ownText('{flown}  ({flyT} at the controls)', { flown: st.flown.join(', ') || '-', flyT: mmss(st.flyT) }));
  if (st.best) line(ownText('Biggest kill'), `${st.best} (+${st.bestPts})`);
  const t = el.querySelector('.ss-tbl'),
    rows = [...ss.ledger.values()].sort((a, b) => b.kills + b.ships * 3 - (a.kills + a.ships * 3)).slice(0, 8),
    team = g.human.team;
  t.innerHTML = `<tr><th>${ownText('Name')}</th><th>${ownText('Kills')}</th><th>${ownText('Ships')}</th></tr>`;
  for (const r of rows) {
    const tr = document.createElement('tr');
    if (r.me) tr.className = 'me';
    for (const v of [r.name, r.kills, r.ships]) {
      const td = document.createElement('td');
      td.textContent = String(v);
      tr.appendChild(td);
    }
    tr.firstChild.style.color = r.team === team ? OWN : FOE;
    t.appendChild(tr);
  }
  if (!rows.length) t.insertAdjacentHTML('beforeend', `<tr><td colspan="3">${ownText('No kills recorded')}</td></tr>`);
  const box = el.querySelector('.ss-aw');
  if (!aw.length) box.textContent = ownText('No awards this battle');
  for (const [title, d] of aw) {
    const a = document.createElement('div'),
      b = document.createElement('b');
    b.textContent = title;
    a.append(b, d);
    box.appendChild(a);
  }
  const cv = el.querySelector('canvas'),
    x = cv.getContext('2d'),
    H = ss.tkHist.concat(tk ? [[w.time, tk.ours, tk.theirs]] : []);
  x.fillStyle = 'rgba(6,10,16,0.92)';
  x.fillRect(0, 0, cv.width, cv.height);
  if (H.length > 1) {
    const t0 = H[0][0],
      t1 = H[H.length - 1][0],
      top = Math.max(1, ...H.flatMap(r => [r[1], r[2]]));
    for (const [i, col] of [
      [1, OWN],
      [2, FOE]
    ]) {
      x.strokeStyle = col;
      x.lineWidth = 2.5;
      x.beginPath();
      H.forEach((r, k) => {
        const px = 10 + ((r[0] - t0) / Math.max(1e-3, t1 - t0)) * (cv.width - 20),
          py = cv.height - 10 - (r[i] / top) * (cv.height - 20);
        if (k) x.lineTo(px, py);
        else x.moveTo(px, py);
      });
      x.stroke();
    }
  }
  el.querySelector('.ss-btn').onclick = () => {
    el.remove();
    next && next();
  };
  document.body.appendChild(el);
  ss.unlockPointer();
}
