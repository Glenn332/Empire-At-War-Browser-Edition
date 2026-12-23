// The end of a Flight Academy part: the screen the other modes vote for their next map on (sfscoreboard.js), with the
// next part, this one again and the way out in place of the maps. It waits for the pilot: nothing starts by itself.

import { activePad } from './padcursor.js';
import { sfSource, rosterForFaction, fleetForFaction } from './sffactions.js';
import { academyHas, academyAccuracy, academyCraftKey, academyHeroKey, academyRoleKey, academyPlan } from './sfacademy.js';
import { ACADEMY_DRONES, finishPart, nextAcademyPart } from './sfacademyparts.js';
import { clockText } from './sftopbar.js';
import { ensureScoreboardStyles, esc } from './sfscoreboard.js';
import { craftPicture } from './sfhangar.js';
import { stageStart, toMainMenu } from './transit.js';

// The battle of part `id`, from the set-up of the one just flown: the same sides and map.
export function academyNextSetup(setup, id) {
  const next = { ...setup, mode: 'space', sfOptions: { academy: id }, seed: (Math.random() * 0x7fffffff) | 0 };
  delete next.restore;
  return next;
}

// The end screen's cards for `part`: the next part this game has (first, so it is the one picked), this one again, and
// out. `id`: the part a card starts, none for the way out.
export function academyCards(part, has = academyHas) {
  const next = nextAcademyPart(part.id, has);
  return [
    ...(next ? [{ id: next.id, head: 'Next part', name: next.label }] : []),
    { id: part.id, head: 'Fly again', name: part.label },
    { id: null, head: 'Leave', name: 'Starfighter Command' }
  ];
}

// A card's picture: a craft of its part, from the game's own icons.
function cardPicture(id) {
  const { side, enemy } = academyPlan(),
    key =
      id === 'heroes'
        ? academyHeroKey(side)
        : id === 'types'
          ? academyRoleKey(side, 'bomber')
          : id === 'practice'
            ? fleetForFaction(enemy).aiFighters?.[0]
            : id
              ? academyCraftKey(side)
              : null;
  return key ? craftPicture(rosterForFaction(id === 'practice' ? enemy : side).find(r => r.key === key) || { key, name: '' }) : '';
}

// Target Practice's tally.
function tallyTable(T) {
  const cell = 'style="text-align:center;font-size:calc(20 * var(--sbf-u));font-family:Consolas,monospace;font-weight:800;';
  const cols = [
    ...ACADEMY_DRONES.map(d => [`${d.name} kills`, T.kills[d.skill], d.color]),
    ['Accuracy', `${academyAccuracy(T)}%`, '#e6dec8'],
    ['Time on target', clockText(Math.round(T.onTarget)), '#e6dec8']
  ];
  return `<div class="eaw-well"><table class="eaw-table">
    <thead><tr>${cols.map(([name]) => `<th style="text-align:center;text-transform:none;">${name}</th>`).join('')}</tr></thead>
    <tbody><tr>${cols.map(([, v, color]) => `<td ${cell}color:${color};">${v}</td>`).join('')}</tr></tbody>
  </table></div>`;
}

const EDGE = 'text-shadow:-1px 0 #000,1px 0 #000,0 -1px #000,0 1px #000;';

export function showAcademyEnd(game) {
  const mode = game.world?.starfighterMode,
    part = mode?.academyPart;
  if (!part || typeof document === 'undefined') return false;
  // (an endless part has no end to have reached)
  if (!part.endless) finishPart(part.id);
  if (document.pointerLockElement) document.exitPointerLock?.();
  ensureScoreboardStyles();
  const cards = academyCards(part);
  const el = document.createElement('div');
  el.id = 'sbf-post-scoreboard';
  el.style.cssText =
    'position:fixed;inset:0;z-index:320;display:flex;align-items:center;justify-content:center;color:#e8dfc8;user-select:none;' +
    'background:radial-gradient(ellipse at center, rgba(6,9,14,0.42) 0%, rgba(2,4,8,0.78) 100%)';
  el.innerHTML = `<div class="eaw-frame"><div class="eaw-inner">
    <div class="eaw-banner">
      <div style="font-size:calc(26 * var(--sbf-u));font-weight:900;letter-spacing:0.08em;color:#f2cf68;${EDGE}">${esc(part.label)}${part.endless ? '' : ' complete'}</div>
      <div style="font-size:calc(12 * var(--sbf-u));color:#d6c79c;letter-spacing:0.1em;margin-top:calc(5 * var(--sbf-u));${EDGE}">Flight Academy</div>
    </div>
    ${mode.academyScore ? tallyTable(mode.academyScore) : ''}
    <div class="eaw-map-grid" style="grid-template-columns:repeat(${cards.length}, minmax(0, 1fr));${cards.length < 3 ? 'width:67%;margin:0 auto;' : ''}">
      ${cards
        .map((c, i) => {
          const pic = c.id ? cardPicture(c.id) : '';
          return `<button class="eaw-map-card" data-sf-nav="${i}" data-academy="${c.id || 'leave'}">
            <div class="eaw-map-thumb">${pic ? `<img src="${pic}" alt="" draggable="false" style="object-fit:contain" />` : `<span style="font-size:calc(12 * var(--sbf-u));color:#a5966a;letter-spacing:0.12em;">Menu</span>`}</div>
            <span style="display:flex;align-items:center;gap:calc(6 * var(--sbf-u));font-size:calc(10 * var(--sbf-u));font-weight:800;letter-spacing:0.1em;color:#f2cf68;${EDGE}">
              <span class="eaw-pip eaw-pip-amber" style="width:calc(6 * var(--sbf-u));height:calc(6 * var(--sbf-u));"></span>${c.head}</span>
            <span style="font-size:calc(13 * var(--sbf-u));font-weight:800;letter-spacing:0.04em;color:#f6e7c1;${EDGE}">${esc(c.name)}</span>
          </button>`;
        })
        .join('')}
    </div>
    <span style="font-size:calc(10 * var(--sbf-u));color:#cbb87d;letter-spacing:0.08em;text-shadow:0 1px 1px #000;">Select with the arrows or D-pad. Confirm with Enter or A.</span>
  </div></div>`;
  document.body.appendChild(el);

  const btns = [...el.querySelectorAll('[data-sf-nav]')];
  let at = 0,
    raf = 0,
    closed = false;
  const focus = i => {
    at = (i + btns.length) % btns.length;
    btns.forEach((b, k) => b.classList.toggle('is-focused', k === at));
  };
  const pick = i => {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    removeEventListener('keydown', onKey, true);
    el.remove();
    const { id } = cards[i];
    if (id) stageStart(academyNextSetup(game.setup, id));
    else {
      sessionStorage.setItem('swr-menu-at', 'starfighter');
      toMainMenu();
    }
  };
  const onKey = e => {
    if (e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
    if (['ArrowRight', 'KeyD', 'ArrowDown', 'KeyS'].includes(e.code)) focus(at + 1);
    else if (['ArrowLeft', 'KeyA', 'ArrowUp', 'KeyW'].includes(e.code)) focus(at - 1);
    else if (e.code === 'Enter' || e.code === 'Space') {
      // (a key held from the flight does not pick a card)
      if (!e.repeat) pick(at);
    } else if (e.code === 'Escape') focus(btns.length - 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  addEventListener('keydown', onKey, true);
  btns.forEach((b, i) => {
    b.onmousemove = () => i !== at && focus(i);
    b.onclick = () => pick(i);
  });
  focus(0);
  // (the mouse does nothing till it moves: left still from the flight it sits on a card as the screen opens, its button
  // perhaps still firing)
  const grid = el.querySelector('.eaw-map-grid');
  grid.style.pointerEvents = 'none';
  el.onmousemove = e => (e.movementX || e.movementY) && (grid.style.pointerEvents = '');
  // The controller: D-pad or left stick, A or Start to pick, B to the way out. (Buttons held as it opens do nothing.)
  const held = { 0: true, 1: true, 9: true };
  let stickAt = 0;
  const poll = () => {
    if (closed) return;
    raf = requestAnimationFrame(poll);
    const pad = activePad();
    if (!pad) return;
    const down = i => !!pad.buttons?.[i]?.pressed,
      just = i => down(i) && !held[i],
      x = pad.axes?.[0] || 0,
      now = performance.now();
    if (just(15) || just(13)) focus(at + 1);
    if (just(14) || just(12)) focus(at - 1);
    if (Math.abs(x) <= 0.55) stickAt = 0;
    else if (now >= stickAt) {
      focus(at + (x > 0 ? 1 : -1));
      stickAt = now + 240;
    }
    if (just(1)) focus(btns.length - 1);
    const go = just(0) || just(9);
    for (const i of [0, 1, 9, 12, 13, 14, 15]) held[i] = down(i);
    if (go) pick(at);
  };
  raf = requestAnimationFrame(poll);
  return true;
}
