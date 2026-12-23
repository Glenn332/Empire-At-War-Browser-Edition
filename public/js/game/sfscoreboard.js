// The scoreboard after a Starfighter battle, and the vote on the next map. Styled after the game's own dialogs.

import { activePad } from './padcursor.js';
import { DS_VARIANTS, SF_MODES, dsTargets, findRaidMaps, isRaidMap, sfModeFitsMap, sfModeFog, sfModeKey } from './sfmodes.js';
import { skirmishMaps, mapPlaySize, mapTitle, loadMapPreview } from '../ted.js';
import { stageStart, toMainMenu } from './transit.js';
import { sfNetLink } from './sfnet.js';
import { shareDynamicMap } from './dynamicmap.js';
import { seconds } from './sfnotices.js';

const STYLE_ID = 'sbf-eaw-scoreboard-styles';

const SCOREBOARD_CSS = `
#sbf-post-scoreboard, #sbf-live-scoreboard {
  /* The unit every size below is given in: 1px in a window 960px tall and 1100px wide, growing and shrinking
     with the window. */
  --sbf-u: clamp(0.7px, min(100vh / 960, 100vw / 1100), 2.25px);
  font-family: 'EmpireAtWar-Medium', 'EmpireAtWar', 'Eurostile', 'Segoe UI', Tahoma, sans-serif;
}
#sbf-post-scoreboard *, #sbf-live-scoreboard * { box-sizing: border-box; }
#sbf-post-scoreboard .eaw-frame, #sbf-live-scoreboard .eaw-frame {
  max-width: calc(860 * var(--sbf-u));
  width: 94vw;
  max-height: 92vh;
  display: flex;
  flex-direction: column;
  padding: calc(6 * var(--sbf-u));
  background: linear-gradient(180deg, rgba(132,110,32,0.95) 0%, rgba(78,64,18,0.96) 28%, rgba(52,43,13,0.97) 100%);
  border-top: 3px solid #d8ba56;
  border-left: 3px solid #d8ba56;
  border-right: 3px solid #4a3b10;
  border-bottom: 3px solid #4a3b10;
  border-radius: 2px;
  box-shadow:
    0 0 0 1px #141005,
    inset 0 1px 0 rgba(255, 240, 178, 0.38),
    inset 0 -1px 0 rgba(0, 0, 0, 0.85),
    0 26px 75px rgba(0, 0, 0, 0.92);
}
#sbf-post-scoreboard .eaw-inner, #sbf-live-scoreboard .eaw-inner {
  background: linear-gradient(180deg, #16140c 0%, #0b0b08 16%, #090906 86%, #14120b 100%);
  border-top: 2px solid #2b240d;
  border-left: 2px solid #2b240d;
  border-right: 2px solid #8f7930;
  border-bottom: 2px solid #8f7930;
  border-radius: 2px;
  padding: calc(16 * var(--sbf-u)) calc(20 * var(--sbf-u)) calc(16 * var(--sbf-u));
  display: flex;
  flex-direction: column;
  gap: calc(13 * var(--sbf-u));
  overflow-y: auto;
  box-shadow: inset 0 0 26px rgba(0, 0, 0, 0.9);
}
#sbf-post-scoreboard .eaw-banner, #sbf-live-scoreboard .eaw-banner {
  text-align: center;
  padding: calc(11 * var(--sbf-u)) calc(16 * var(--sbf-u)) calc(10 * var(--sbf-u));
  background: linear-gradient(180deg, #342b14 0%, #1a160c 55%, #100e08 100%);
  border-top: 1.5px solid #b89c42;
  border-left: 1.5px solid #b89c42;
  border-right: 1.5px solid #4a3b10;
  border-bottom: 1.5px solid #4a3b10;
  border-radius: 2px;
  box-shadow: inset 0 1px 0 rgba(255, 232, 155, 0.28), inset 0 -1px 0 rgba(0, 0, 0, 0.85);
}
#sbf-post-scoreboard .eaw-pip, #sbf-live-scoreboard .eaw-pip {
  display: inline-block;
  width: calc(8 * var(--sbf-u));
  height: calc(8 * var(--sbf-u));
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.35);
  vertical-align: middle;
}
#sbf-post-scoreboard .eaw-pip-blue, #sbf-live-scoreboard .eaw-pip-blue {
  background: radial-gradient(circle at 35% 35%, #b8f2ff, #2ea8e6 65%, #0c4d73);
  box-shadow: 0 0 7px rgba(78, 203, 255, 0.85);
}
#sbf-post-scoreboard .eaw-pip-amber, #sbf-live-scoreboard .eaw-pip-amber {
  background: radial-gradient(circle at 35% 35%, #fff0b8, #f2b749 65%, #7a4e0c);
  box-shadow: 0 0 7px rgba(242, 201, 107, 0.85);
}
#sbf-post-scoreboard .eaw-pip-green, #sbf-live-scoreboard .eaw-pip-green {
  background: radial-gradient(circle at 35% 35%, #d6ffe0, #48d67a 65%, #11592b);
  box-shadow: 0 0 7px rgba(96, 240, 145, 0.85);
}
#sbf-post-scoreboard .eaw-pip-red, #sbf-live-scoreboard .eaw-pip-red {
  background: radial-gradient(circle at 35% 35%, #ffd0c4, #e8563a 65%, #6e1a0c);
  box-shadow: 0 0 7px rgba(255, 102, 72, 0.85);
}
#sbf-post-scoreboard .eaw-well, #sbf-live-scoreboard .eaw-well {
  background: #0a0a07;
  border-top: 2px solid #2b240d;
  border-left: 2px solid #2b240d;
  border-right: 2px solid #8f7930;
  border-bottom: 2px solid #8f7930;
  border-radius: 2px;
  overflow: hidden;
  box-shadow: inset 0 2px 14px rgba(0, 0, 0, 0.92);
}
#sbf-post-scoreboard .eaw-table, #sbf-live-scoreboard .eaw-table {
  width: 100%;
  border-collapse: collapse;
  font-size: calc(13 * var(--sbf-u));
}
#sbf-post-scoreboard .eaw-table thead tr, #sbf-live-scoreboard .eaw-table thead tr {
  background: linear-gradient(180deg, #2d2612 0%, #17140b 100%);
  border-bottom: 1.5px solid #8f7930;
}
#sbf-post-scoreboard .eaw-table th, #sbf-live-scoreboard .eaw-table th {
  padding: calc(8 * var(--sbf-u)) calc(12 * var(--sbf-u));
  font-size: calc(11 * var(--sbf-u));
  font-weight: 800;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: #ffe285;
  text-shadow: -1px 0 #000, 1px 0 #000, 0 -1px #000, 0 1px #000;
}
#sbf-post-scoreboard .eaw-table tbody tr, #sbf-live-scoreboard .eaw-table tbody tr {
  border-bottom: 1px solid rgba(201, 166, 70, 0.14);
}
#sbf-post-scoreboard .eaw-table tbody tr:last-child, #sbf-live-scoreboard .eaw-table tbody tr:last-child {
  border-bottom: none;
}
#sbf-post-scoreboard .eaw-table tbody tr.is-human, #sbf-live-scoreboard .eaw-table tbody tr.is-human {
  background: linear-gradient(90deg, rgba(201, 166, 70, 0.16) 0%, rgba(56, 46, 16, 0.35) 60%, rgba(201, 166, 70, 0.1) 100%);
}
#sbf-post-scoreboard .eaw-table tbody tr.is-me, #sbf-live-scoreboard .eaw-table tbody tr.is-me {
  position: sticky;
  top: 0;
  bottom: 0;
  background: linear-gradient(90deg, #40381a 0%, #242010 60%, #322b14 100%);
}
#sbf-post-scoreboard .eaw-well { scrollbar-color: #8f7930 #17140b; scrollbar-width: thin; }
#sbf-post-scoreboard .eaw-table td, #sbf-live-scoreboard .eaw-table td {
  padding: calc(8 * var(--sbf-u)) calc(12 * var(--sbf-u));
}
/* One table per side, side by side; a side of more than a handful of pilots (up to 16 in a Fleet Battle) packs its
   rows tighter so both sides fit without scrolling. */
#sbf-post-scoreboard .eaw-sides, #sbf-live-scoreboard .eaw-sides {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0;
}
#sbf-post-scoreboard .eaw-side + .eaw-side, #sbf-live-scoreboard .eaw-side + .eaw-side {
  border-left: 1px solid rgba(201, 166, 70, 0.3);
}
#sbf-post-scoreboard .eaw-side-head, #sbf-live-scoreboard .eaw-side-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: calc(8 * var(--sbf-u));
  padding: calc(6 * var(--sbf-u)) calc(10 * var(--sbf-u));
  font-size: calc(11 * var(--sbf-u));
  font-weight: 800;
  letter-spacing: 0.1em;
  color: #ffe285;
  text-transform: uppercase;
}
#sbf-post-scoreboard .eaw-table.is-compact th, #sbf-live-scoreboard .eaw-table.is-compact th {
  padding: calc(4 * var(--sbf-u)) calc(8 * var(--sbf-u));
}
#sbf-post-scoreboard .eaw-table.is-compact td, #sbf-live-scoreboard .eaw-table.is-compact td {
  padding: calc(2 * var(--sbf-u)) calc(8 * var(--sbf-u));
  font-size: calc(12 * var(--sbf-u));
  white-space: nowrap;
}
#sbf-post-scoreboard .eaw-table td.eaw-name, #sbf-live-scoreboard .eaw-table td.eaw-name {
  max-width: 0;
  width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (max-width: 640px) {
  #sbf-post-scoreboard .eaw-sides, #sbf-live-scoreboard .eaw-sides { grid-template-columns: minmax(0, 1fr); }
  #sbf-post-scoreboard .eaw-side + .eaw-side, #sbf-live-scoreboard .eaw-side + .eaw-side { border-left: none; border-top: 1px solid rgba(201, 166, 70, 0.3); }
}
#sbf-post-scoreboard .eaw-map-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: calc(10 * var(--sbf-u));
}
#sbf-post-scoreboard .eaw-map-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: calc(5 * var(--sbf-u));
  padding: calc(9 * var(--sbf-u)) calc(11 * var(--sbf-u));
  text-align: left;
  border-radius: 2px;
  border-top: 2px solid #9c8236;
  border-left: 2px solid #9c8236;
  border-right: 2px solid #382e10;
  border-bottom: 2px solid #382e10;
  background: linear-gradient(180deg, #332c19 0%, #14120a 52%, #241f12 100%);
  color: #efe2be;
  cursor: pointer;
  box-shadow: inset 0 1px 0 rgba(255, 232, 155, 0.25), 0 2px 8px rgba(0, 0, 0, 0.72);
  transition: border-color 0.12s ease, box-shadow 0.12s ease, background 0.12s ease, color 0.12s ease;
}
#sbf-post-scoreboard .eaw-map-card:hover,
#sbf-post-scoreboard .eaw-map-card.is-focused {
  border: 2px solid #ffe07a;
  background: linear-gradient(180deg, #4f4320 0%, #211c0d 52%, #382f15 100%);
  color: #fff6d6;
  box-shadow: inset 0 1px 0 rgba(255, 240, 185, 0.5), 0 0 14px rgba(242, 201, 107, 0.5);
  outline: none;
}
#sbf-post-scoreboard .eaw-map-card.is-voted {
  border: 2px solid #5ee06e;
  box-shadow: inset 0 0 14px rgba(94, 224, 110, 0.25), 0 0 14px rgba(94, 224, 110, 0.35);
}
#sbf-post-scoreboard .eaw-vote-badge {
  position: absolute;
  top: calc(6 * var(--sbf-u));
  right: calc(6 * var(--sbf-u));
  padding: calc(2 * var(--sbf-u)) calc(7 * var(--sbf-u));
  font-size: calc(10 * var(--sbf-u));
  font-weight: 800;
  letter-spacing: 0.08em;
  background: rgba(10, 10, 7, 0.92);
  border: 1px solid #d8ba56;
  color: #ffe285;
  text-shadow: 0 1px 1px #000;
}
#sbf-post-scoreboard .eaw-map-thumb {
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 2px;
  border: 1px solid #59491b;
  background: radial-gradient(circle at center, #1b180e 0%, #070705 100%);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: calc(3 * var(--sbf-u));
}
#sbf-post-scoreboard .eaw-map-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
#sbf-post-scoreboard .eaw-btn {
  padding: calc(9 * var(--sbf-u)) calc(18 * var(--sbf-u));
  font-family: inherit;
  font-size: calc(12 * var(--sbf-u));
  font-weight: 800;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  border-radius: 2px;
  border: 2px solid #a88c38;
  background: linear-gradient(180deg, #4b4328 0%, #14130d 48%, #090906 52%, #2c2614 100%);
  color: #efe1b4;
  text-shadow: -1px 0 #000, 1px 0 #000, 0 -1px #000, 0 1px #000;
  box-shadow: inset 0 1px 0 rgba(255, 232, 155, 0.3), 0 2px 8px rgba(0, 0, 0, 0.75);
  cursor: pointer;
  transition: border-color 0.12s ease, box-shadow 0.12s ease, background 0.12s ease, color 0.12s ease;
}
#sbf-post-scoreboard .eaw-btn:hover,
#sbf-post-scoreboard .eaw-btn.is-focused {
  border-color: #ffe07a;
  background: linear-gradient(180deg, #6b5e35 0%, #211e12 48%, #100f09 52%, #42381c 100%);
  color: #fff8de;
  box-shadow: inset 0 1px 0 rgba(255, 242, 190, 0.55), 0 0 14px rgba(242, 201, 107, 0.55);
  outline: none;
}
#sbf-post-scoreboard .eaw-btn-primary {
  border-color: #d8ba56;
  background: linear-gradient(180deg, #5e4d20 0%, #211b0c 48%, #120f07 52%, #423514 100%);
  color: #ffe285;
  box-shadow: inset 0 1px 0 rgba(255, 236, 170, 0.48), 0 3px 10px rgba(0, 0, 0, 0.8);
}
#sbf-post-scoreboard .eaw-btn-primary:hover,
#sbf-post-scoreboard .eaw-btn-primary.is-focused {
  border-color: #ffe58a;
  background: linear-gradient(180deg, #7a6429 0%, #2f2611 48%, #1a1509 52%, #59481d 100%);
  color: #ffffff;
}
#sbf-post-scoreboard .eaw-btn:active,
#sbf-post-scoreboard .eaw-map-card:active {
  transform: translateY(1px);
}
`;

export function ensureScoreboardStyles() {
  if (typeof document === 'undefined') return;
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = SCOREBOARD_CSS;
    document.head.appendChild(style);
  }
}

// A side's badge: blue and "YOUR TEAM" for the side this page flies for, red and "ENEMY" for the other, whatever the
// factions are (a Rebel-against-Rebel battle reads the same as any other).
function factionBadge(factionName, mine) {
  const raw = (mine ? 'YOUR TEAM · ' : 'ENEMY · ') + esc(factionName || 'UNKNOWN');
  let color = '#ff8566';
  let bg = 'rgba(120, 38, 26, 0.42)';
  let border = '#b8503a';
  if (mine) {
    color = '#7ac8ff';
    bg = 'rgba(24, 66, 108, 0.45)';
    border = '#4b8ec4';
  }
  return `<span style="display:inline-flex;align-items:center;gap:calc(5 * var(--sbf-u));padding:calc(2 * var(--sbf-u)) calc(8 * var(--sbf-u));border-radius:2px;font-size:calc(10.5 * var(--sbf-u));font-weight:800;letter-spacing:0.07em;text-transform:uppercase;background:${bg};border:1px solid ${border};color:${color};">
    <span style="width:calc(5 * var(--sbf-u));height:calc(5 * var(--sbf-u));border-radius:50%;background:${color};box-shadow:0 0 5px ${color};"></span>
    ${raw}
  </span>`;
}

// Pilot names come from other players in a multiplayer game: they are text, never markup.
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Each side's pilots in their own table, side by side, ranked within the side: a Fleet Battle has 16 a side.
const SIDE_HEAD = `<thead><tr>
  <th style="text-align:left;">Pilot</th>
  <th style="text-align:right;" title="Kills">K</th>
  <th style="text-align:right;" title="Assists">A</th>
  <th style="text-align:right;" title="Deaths">D</th>
  <th style="text-align:right;" title="Hardpoints">HP</th>
  <th style="text-align:right;" title="Every BP earned in the battle, spent or not">Score</th>
</tr></thead>`;

function sideRows(rows, me) {
  return rows
    .map(
      (r, rank) => `<tr class="${r.human ? 'is-human' : ''}${r.id === me ? ' is-me' : ''}">
        <td class="eaw-name" style="font-weight:${r.human ? 800 : 500};color:${r.human ? '#fff6d6' : '#d2cab6'};">
          <span style="display:inline-block;width:calc(24 * var(--sbf-u));color:#8e8260;font-family:Consolas,monospace;font-size:calc(11 * var(--sbf-u));">#${rank + 1}</span>${r.human ? '<span class="eaw-pip eaw-pip-amber" style="width:calc(6 * var(--sbf-u));height:calc(6 * var(--sbf-u));margin-right:calc(7 * var(--sbf-u));"></span>' : ''}${esc(r.name)}
        </td>
        <td style="text-align:right;font-family:Consolas,monospace;color:#e6dec8;">${r.kills}</td>
        <td style="text-align:right;font-family:Consolas,monospace;color:#a9c3cf;">${r.assists}</td>
        <td style="text-align:right;font-family:Consolas,monospace;color:#b8b09c;">${r.deaths}</td>
        <td style="text-align:right;font-family:Consolas,monospace;color:#8ad4f5;">${r.hardpoints}</td>
        <td style="text-align:right;font-family:Consolas,monospace;color:#f2c96b;font-weight:800;">${r.score ?? r.bp}</td>
      </tr>`
    )
    .join('');
}

// The scoreboard's tables: one per side (rows arrive ranked, and keep that order within a side). `empty` is shown
// when no pilot has a row yet. This page's pilot keeps in sight while the rest scroll.
function scoreTables(sb, empty, human) {
  const myTeam = human?.team?.id ?? null;
  const rows = sb.rows || [];
  if (!rows.length) return `<table class="eaw-table"><tbody><tr><td style="padding:calc(14 * var(--sbf-u));text-align:center;color:#8c836c;">${empty}</td></tr></tbody></table>`;
  // this page's side first
  const ids = [...new Set(rows.map(r => r.teamId))].sort((a, b) => (b === myTeam) - (a === myTeam) || a - b);
  const most = Math.max(...ids.map(id => rows.filter(r => r.teamId === id).length));
  const compact = most > 6 ? ' is-compact' : '';
  return `<div class="eaw-sides">${ids
    .map(id => {
      const side = rows.filter(r => r.teamId === id);
      return `<div class="eaw-side">
        <div class="eaw-side-head">${factionBadge(side[0].faction, id === myTeam)}<span style="color:#cbb87d;font-family:Consolas,monospace;">${side.length} PILOTS</span></div>
        <table class="eaw-table${compact}">${SIDE_HEAD}<tbody>${sideRows(side, human?.id)}</tbody></table>
      </div>`;
    })
    .join('')}</div>`;
}

// The live scoreboard shown while the pause key or Menu button is held in a multiplayer battle (which cannot pause):
// the same table as the one after the battle, refreshed while it is up, and it takes no input.
let live = null;

export function showLiveScoreboard(game) {
  const sf = game.world?.starfighterMode;
  if (!sf || typeof document === 'undefined') return;
  if (live) return;
  ensureScoreboardStyles();
  const el = document.createElement('div');
  el.id = 'sbf-live-scoreboard';
  el.style.cssText =
    'position:fixed;inset:0;z-index:310;display:flex;align-items:center;justify-content:center;pointer-events:none;' +
    'background:rgba(2,4,8,0.35);font-family:"Segoe UI",Tahoma,Geneva,Verdana,sans-serif;color:#e8dfc8;user-select:none';
  document.body.appendChild(el);
  live = { el, timer: 0 };
  const draw = () => {
    const sb = sf.getScoreboard();
    const mins = Math.floor((sb.time || 0) / 60),
      secs = String(Math.floor((sb.time || 0) % 60)).padStart(2, '0');
    const head =
      sb.kind === 'deep_strike' && sb.deepStrike
        ? `ATTACKERS ${sb.deepStrike.tickets} TICKETS  ·  ${esc(sb.deepStrike.targetText)}`
        : sb.kind === 'bf2_fleet_battle' && sb.team0 && sb.team1
        ? `${esc(String(sb.team0.name).toUpperCase())} ${sb.team0.tickets ?? 0}  :  ${sb.team1.tickets ?? 0} ${esc(String(sb.team1.name).toUpperCase())}  TICKETS`
        : esc(SF_MODES[sb.kind]?.title || 'STARFIGHTER BATTLE');
    live.el.innerHTML = `<div class="eaw-frame"><div class="eaw-inner">
      <div class="eaw-banner">
        <div style="font-size:calc(20 * var(--sbf-u));font-weight:900;letter-spacing:0.16em;color:#f2c96b;">SCOREBOARD</div>
        <div style="font-size:calc(12 * var(--sbf-u));color:#d6c79c;letter-spacing:0.1em;margin-top:calc(5 * var(--sbf-u));font-family:Consolas,monospace;">${head}  ·  TIME ${mins}:${secs}</div>
      </div>
      <div class="eaw-well" style="max-height:74vh;overflow:hidden;">
        ${scoreTables(sb, 'No combat statistics yet', game.human)}
      </div>
    </div></div>`;
  };
  draw();
  live.timer = setInterval(draw, 500);
}

export function hideLiveScoreboard() {
  if (!live) return;
  clearInterval(live.timer);
  live.el.remove();
  live = null;
}


// What a ballot card is called: its mode, and a Deep Strike's target.
export const cardLabel = c => (SF_MODES[c.mode]?.title || 'STARFIGHTER') + (c.mode === 'deep_strike' && DS_VARIANTS[c.variant] ? ` · ${DS_VARIANTS[c.variant].toUpperCase()}` : '');

// The cards to vote on for the next battle. In Deep Strike each has its own target, the one just fought last of all.
export async function pickNextBallot(currentMap, currentMode, currentVariant = null) {
  let list = [];
  try {
    const found = await skirmishMaps();
    list = Array.isArray(found?.space) ? found.space : [];
  } catch {}
  const others = list.filter(m => m.toUpperCase() !== String(currentMap || '').toUpperCase());
  const pool = others.length ? [...others] : [...list];
  if (!pool.length) return [];

  // Map sizes, for the mode's map limits (sfModeFitsMap)
  const dims = new Map();
  await Promise.all(
    pool.map(async m => {
      try {
        const h = await mapPlaySize(m);
        if (h) dims.set(m, h);
      } catch {}
    })
  );
  const mode = sfModeKey(currentMode) || 'flash_action';
  const fits = m => {
    const h = dims.get(m);
    return !h || sfModeFitsMap(mode, h.width, h.height);
  };

  // Every card is the battle's own mode: the modes seat different numbers a side, so changing mode could leave a pilot
  // without a seat. Three maps the mode can be fought on, the one just played only when there are too few others.
  const maps = pool.filter(fits);
  const cards = [];
  while (cards.length < 3 && maps.length) cards.push({ mode, mapFile: maps.splice(Math.floor(Math.random() * maps.length), 1)[0] });
  if (cards.length < 3 && currentMap && !isRaidMap(currentMap) && !cards.some(c => c.mapFile === currentMap)) cards.push({ mode, mapFile: currentMap });
  // A Deep Strike card names its target: a different one on each card where it can, and not the one just fought first.
  const used = new Set(currentVariant ? [currentVariant] : []);
  const raids = mode === 'deep_strike' ? await findRaidMaps() : [],
    ground = raids.length > 1 ? raids.filter(m => m !== String(currentMap || '').toUpperCase()) : raids;
  for (const card of mode === 'deep_strike' ? cards : []) {
    const keys = ground.length ? Object.keys(DS_VARIANTS) : dsTargets(),
      fresh = keys.filter(k => !used.has(k)),
      from = fresh.length ? fresh : keys;
    card.variant = from[Math.floor(Math.random() * from.length)];
    // (a ground base has maps of its own: not the one just played, where there is another)
    if (card.variant === 'ground') card.mapFile = ground[Math.floor(Math.random() * ground.length)];
    used.add(card.variant);
  }
  return cards;
}

export function buildNextSetup(baseSetup, card, swapSides, gonePeers) {
  const next = {
    ...baseSetup,
    mapFile: card.mapFile || baseSetup.mapFile,
    starfighterMode: card.mode || baseSetup.starfighterMode || 'flash_action',
    seed: (Math.random() * 0x7fffffff) | 0
  };
  delete next.net;
  // (a packed dynamic map is for its own map only)
  if (next.dynamicMap && next.dynamicMap.file !== next.mapFile) delete next.dynamicMap;
  // a battle joined while it was fought (sfnet.js): its link and its pilots are the running battle's, not the next one's
  delete next.sfNet;
  delete next.sfNetPlayers;
  next.fog = sfModeFog(next.starfighterMode); // only Deep Strike is fought under fog
  // Deep Strike keeps who attacks, and takes the card's target (rolled when it has none).
  const { variant: _last, landMap: _ground, landSeed: _place, ...options } = baseSetup.sfOptions || {};
  if (next.starfighterMode === 'deep_strike' && DS_VARIANTS[card.variant]) options.variant = card.variant;
  next.sfOptions = options;
  // A side swap moves the players, not the factions: each plays the other faction next (and in Deep Strike the
  // other role, as the same team attacks again).
  if (Array.isArray(baseSetup.teamFactions)) next.teamFactions = [...baseSetup.teamFactions];
  if (Array.isArray(baseSetup.players)) {
    const gone = gonePeers instanceof Set ? gonePeers : new Set(gonePeers || []);
    next.players = baseSetup.players
      .filter(p => !(p.human && p.peer != null && gone.has(p.peer)))
      .map(p => ({
        ...p,
        team: swapSides && (p.team === 0 || p.team === 1) ? 1 - p.team : p.team
      }));
  }
  return next;
}

export async function showStarfighterScoreboard(game, won) {
  const sf = game.world?.starfighterMode;
  if (!sf || typeof document === 'undefined') return false;
  const sb = sf.getScoreboard();
  // (a host-run starfighter battle, sfnet.js, has a link of its own that votes and moves on the same way)
  const net = game.setup?.net || sfNetLink(game) || null;
  const isMp = !!net;
  const isHost = !isMp || net.me === 0;
  const currentMode = game.setup?.starfighterMode || sb.kind || 'flash_action';

  let ballot = isHost ? await pickNextBallot(game.setup?.mapFile, currentMode, sf.variant) : [];
  let swapSides = isMp; // Default ON in MP so teams trade factions & Attacker/Defender roles

  const loadThumbs = async cards =>
    Promise.all(
      cards.map(c =>
        loadMapPreview(c.mapFile)
          .then(cv => (cv && cv.toDataURL ? cv.toDataURL() : ''))
          .catch(() => '')
      )
    );
  let mapThumbs = ballot.length ? await loadThumbs(ballot) : [];
  // (the battle was left while the maps were looked up: main.js endGame)
  if (game.ended) return true;

  if (document.pointerLockElement) {
    try {
      document.exitPointerLock?.();
    } catch {}
  }

  ensureScoreboardStyles();

  return new Promise(resolve => {
    const el = document.createElement('div');
    el.id = 'sbf-post-scoreboard';
    el.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:320',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'background:radial-gradient(ellipse at center, rgba(6,9,14,0.42) 0%, rgba(2,4,8,0.78) 100%)',
      'color:#e8dfc8',
      'user-select:none'
    ].join(';');

    const mins = Math.floor((sb.time || 0) / 60);
    const secs = String(Math.floor((sb.time || 0) % 60)).padStart(2, '0');
    const modeTitle = SF_MODES[sb.kind]?.title || 'STARFIGHTER BATTLE';
    const subLine =
      sb.kind === 'deep_strike' && sb.deepStrike
        ? `ATTACKERS ${sb.deepStrike.tickets} TICKETS  ·  ${esc(sb.deepStrike.targetText)}  ·  TIME ${mins}:${secs}`
        : sb.kind === 'bf2_fleet_battle' && sb.team0 && sb.team1
        ? `${esc(String(sb.team0.name).toUpperCase())} ${sb.team0.tickets ?? 0}  :  ${sb.team1.tickets ?? 0} ${esc(String(sb.team1.name).toUpperCase())} TICKETS  ·  TIME ${mins}:${secs}`
        : `${esc(modeTitle)} COMPLETE  ·  TIME ${mins}:${secs}`;

    const tablesHtml = scoreTables(sb, 'No pilots recorded', game.human);
    const outcomePip = won ? 'eaw-pip-green' : 'eaw-pip-red';
    const outcomeGrad = won
      ? 'linear-gradient(180deg, #e2ffe9 0%, #74e39c 55%, #3aa862 100%)'
      : 'linear-gradient(180deg, #ffe0d6 0%, #ff7856 55%, #c43d22 100%)';

    let countdownSec = 20;
    let myVote = -1;
    const votesByPeer = new Map(); // host-only: peerId -> cardIdx
    const voteAt = new Map(); // host-only: peerId -> when its vote last went out
    let voteSoon = null; // host-only: votes held back by the wait, to go out when it is over
    let voteCounts = [0, 0, 0];
    let navEls = [];
    let focusIdx = 0;

    const syncFocus = () => {
      navEls.forEach((b, i) => b.classList.toggle('is-focused', i === focusIdx));
    };

    const renderCards = () => {
      const grid = el.querySelector('[data-sf-grid]');
      if (!grid) return;
      if (!ballot.length) {
        grid.innerHTML = `<div style="grid-column:1/-1;padding:calc(18 * var(--sbf-u));text-align:center;color:#cbb87d;font-size:calc(12 * var(--sbf-u));letter-spacing:0.1em;">${!isMp || isHost ? 'NEXT: THE SAME BATTLE AGAIN' : 'WAITING FOR HOST BALLOT...'}</div>`;
        return;
      }
      grid.innerHTML = ballot
        .map((c, idx) => {
          const thumb = mapThumbs[idx] || '';
          const mLabel = cardLabel(c);
          const cnt = voteCounts[idx] || 0;
          const votedCls = isMp && myVote === idx ? ' is-voted' : '';
          const badge = isMp ? `<span class="eaw-vote-badge">${cnt} ${cnt === 1 ? 'VOTE' : 'VOTES'}</span>` : '';
          return `<button class="eaw-map-card${votedCls}" data-sf-nav="${idx}" data-sf-card="${idx}">
            ${badge}
            <div class="eaw-map-thumb">${thumb ? `<img src="${thumb}" alt="${esc(mapTitle(c.mapFile))}" draggable="false" />` : '<span style="font-size:calc(10 * var(--sbf-u));color:#7a7054;letter-spacing:0.12em;">SPACE SECTOR</span>'}</div>
            <span style="display:flex;align-items:center;gap:calc(6 * var(--sbf-u));font-size:calc(10 * var(--sbf-u));font-weight:800;letter-spacing:0.1em;color:#f2cf68;text-transform:uppercase;text-shadow:-1px 0 #000,1px 0 #000,0 -1px #000,0 1px #000;">
              <span class="eaw-pip eaw-pip-amber" style="width:calc(6 * var(--sbf-u));height:calc(6 * var(--sbf-u));"></span>
              ${esc(mLabel)}
            </span>
            <span style="font-size:calc(12 * var(--sbf-u));font-weight:800;letter-spacing:0.04em;color:#f6e7c1;text-shadow:-1px 0 #000,1px 0 #000,0 -1px #000,0 1px #000;">${esc(mapTitle(c.mapFile))}</span>
          </button>`;
        })
        .join('');
      bindNav();
    };

    const syncSwapLabel = () => {
      const btn = el.querySelector('[data-sf-swap]');
      if (btn) btn.textContent = `SWAP SIDES: ${swapSides ? 'ON' : 'OFF'}`;
      const badge = el.querySelector('[data-sf-swap-note]');
      if (badge) badge.textContent = swapSides ? 'SIDES WILL SWAP' : 'KEEPING SIDES';
    };

    el.innerHTML = `<div class="eaw-frame">
      <div class="eaw-inner">
        <div class="eaw-banner">
          <div style="display:flex;align-items:center;justify-content:center;gap:calc(12 * var(--sbf-u));">
            <span class="eaw-pip ${outcomePip}"></span>
            <span style="font-size:calc(28 * var(--sbf-u));font-weight:900;letter-spacing:0.16em;text-transform:uppercase;background:${outcomeGrad};-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 1px 0 #000) drop-shadow(0 2px 3px rgba(0,0,0,0.95));">${game.observer ? 'BATTLE OVER' : won ? 'VICTORY' : 'DEFEAT'}</span>
            <span class="eaw-pip ${outcomePip}"></span>
          </div>
          <div style="font-size:calc(12 * var(--sbf-u));color:#d6c79c;letter-spacing:0.1em;margin-top:calc(5 * var(--sbf-u));text-transform:uppercase;text-shadow:-1px 0 #000,1px 0 #000,0 -1px #000,0 1px #000;">${subLine}</div>
        </div>

        <div class="eaw-well" style="max-height:min(48vh, calc(440 * var(--sbf-u)));overflow-y:auto;">
          ${tablesHtml}
        </div>

        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:calc(8 * var(--sbf-u));flex-wrap:wrap;font-size:calc(11 * var(--sbf-u));font-weight:800;color:#ffe285;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:calc(8 * var(--sbf-u));text-shadow:-1px 0 #000,1px 0 #000,0 -1px #000,0 1px #000;">
            <span style="display:flex;align-items:center;gap:calc(7 * var(--sbf-u));">
              <span class="eaw-pip eaw-pip-amber" style="width:calc(6 * var(--sbf-u));height:calc(6 * var(--sbf-u));"></span>
              <span>${isMp ? 'VOTE NEXT BATTLE' : 'NEXT BATTLE'}</span>
              ${isMp ? `<span data-sf-swap-note="1" style="margin-left:calc(8 * var(--sbf-u));padding:calc(1 * var(--sbf-u)) calc(7 * var(--sbf-u));background:#0a0a07;border:1px solid #7d6827;color:#9ef5aa;font-size:calc(10 * var(--sbf-u));">SIDES WILL SWAP</span>` : ''}
            </span>
            <span data-sf-countdown="1" style="color:#8ef0ff;">NEXT BATTLE IN ${seconds(countdownSec)}</span>
          </div>
          <div class="eaw-map-grid" data-sf-grid="1"></div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;gap:calc(10 * var(--sbf-u));flex-wrap:wrap;padding-top:calc(6 * var(--sbf-u));border-top:1px solid rgba(216,186,86,0.32);">
          <span style="font-size:calc(10 * var(--sbf-u));color:#cbb87d;letter-spacing:0.08em;text-shadow:0 1px 1px #000;">D-PAD / ARROWS: SELECT · A / ENTER: ${isMp ? 'VOTE / CONFIRM' : 'CONFIRM'}${isMp && isHost ? ' · Y: SWAP SIDES' : ''}</span>
          <div style="display:flex;gap:calc(8 * var(--sbf-u));flex-wrap:wrap;">
            ${isMp && isHost ? '<button class="eaw-btn" data-sf-nav="swap" data-sf-swap="1">SWAP SIDES: ON</button>' : ''}
            ${isMp && isHost ? '<button class="eaw-btn eaw-btn-primary" data-sf-nav="launch" data-sf-launch="1">LAUNCH NOW</button>' : ''}
            ${isMp && isHost && net.rehost ? '<button class="eaw-btn" data-sf-nav="lobby" data-sf-lobby="1">BACK TO LOBBY</button>' : ''}
            ${!isMp ? '<button class="eaw-btn eaw-btn-primary" data-sf-nav="again" data-sf-again="1">PLAY AGAIN</button>' : ''}
            <button class="eaw-btn" data-sf-nav="menu" data-sf-menu="1">${isMp ? 'LEAVE BATTLE' : 'RETURN TO MENU'}</button>
          </div>
        </div>
      </div>
    </div>`;

    document.body.appendChild(el);

    let closed = false;
    let rafId = 0;
    let timerId = 0;
    const offs = [];
    // A, B, Y and Start count as already pressed, so one held as the match ends does nothing on the first frame
    const padPrev = { 0: true, 1: true, 3: true, 9: true };
    let stickNext = 0;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (timerId) clearInterval(timerId);
      for (const off of offs) try { off(); } catch {}
      window.removeEventListener('keydown', onKey, true);
      if (el.parentNode) el.parentNode.removeChild(el);
    };

    const launchSinglePlayer = card => {
      cleanup();
      resolve(true);
      const nextSetup = buildNextSetup(game.setup, card, false, null);
      stageStart(nextSetup);
    };

    const hostBroadcastVotes = () => {
      if (!isMp || !isHost || !net.session) return;
      const counts = [0, 0, 0];
      for (const idx of votesByPeer.values()) if (idx >= 0 && idx < ballot.length) counts[idx]++;
      voteCounts = counts;
      // The cards go with every tally, so a player whose scoreboard opened after the ballot went out still gets it.
      net.session.broadcast({ k: 'sfVotes', counts, swapSides, left: countdownSec, cards: ballot });
      renderCards();
      syncSwapLabel();
    };

    let advancing = false;
    const hostAdvanceMatch = async () => {
      if (closed || advancing || !isMp || !isHost) return;
      let winIdx = 0;
      let best = -1;
      for (let i = 0; i < ballot.length; i++) {
        const c = voteCounts[i] || 0;
        if (c > best) {
          best = c;
          winIdx = i;
        }
      }
      // (with no cards on the ballot, the same battle again)
      const picked = ballot[winIdx] || ballot[0] || {};
      // Players who left during the battle are known to the running lockstep, not to the setup it started from.
      const gone = new Set([...(net.gone || []), ...(game.lock?.gone || [])]);
      const built = buildNextSetup(game.setup, picked, swapSides, gone);
      const nextSetup = net.sf ? net.seat(built, swapSides) : built;
      // (every pilot builds a dynamic map from the host's copy of it)
      if (net.sf) {
        advancing = true;
        await shareDynamicMap(nextSetup).catch(() => {});
        if (closed) return;
      }
      const nextEpoch = Math.max(net.epoch || 0, game.lock?.epoch || 0) + 1;
      net.session?.broadcast?.({ k: 'sfNextMatch', setup: nextSetup, epoch: nextEpoch, swap: !!swapSides });
      cleanup();
      resolve(true);
      if (net.sf) net.next(nextSetup);
      else if (net.relaunch) net.relaunch({ ...nextSetup, net: { ...net, epoch: nextEpoch, gone: [] } });
      else stageStart(nextSetup);
    };

    // The host has moved on to the next battle.
    const followHost = m => {
      if (closed || !m.setup) return;
      cleanup();
      resolve(true);
      const nextEpoch = Number.isFinite(m.epoch) ? m.epoch : (net.epoch || 0) + 1;
      if (net.sf) net.follow(!!m.swap, m.setup);
      else if (net.relaunch) net.relaunch({ ...m.setup, net: { ...net, epoch: nextEpoch, gone: [] } });
      else stageStart(m.setup);
    };

    const castVote = idx => {
      if (idx < 0 || idx >= ballot.length) return;
      if (!isMp) {
        launchSinglePlayer(ballot[idx]);
        return;
      }
      myVote = idx;
      if (isHost) {
        votesByPeer.set(0, idx);
        hostBroadcastVotes();
      } else {
        net.session?.send?.(0, { k: 'sfVote', idx });
        renderCards();
      }
    };

    const activate = idx => {
      const target = navEls[idx];
      if (!target) return;
      if (target.hasAttribute('data-sf-card')) {
        castVote(parseInt(target.getAttribute('data-sf-card'), 10));
      } else if (target.hasAttribute('data-sf-swap') && isHost) {
        swapSides = !swapSides;
        syncSwapLabel();
        hostBroadcastVotes();
      } else if (target.hasAttribute('data-sf-launch') && isHost) {
        hostAdvanceMatch();
      } else if (target.hasAttribute('data-sf-lobby') && isHost && net?.rehost) {
        cleanup();
        resolve(true);
        net.rehost();
      } else if (target.hasAttribute('data-sf-again')) {
        launchSinglePlayer({ mode: currentMode, mapFile: game.setup?.mapFile, variant: sf.variant });
      } else if (target.hasAttribute('data-sf-menu')) {
        cleanup();
        resolve(true);
        toMainMenu();
      }
    };

    const bindNav = () => {
      navEls = [...el.querySelectorAll('[data-sf-nav]')];
      if (focusIdx >= navEls.length) focusIdx = Math.max(0, navEls.length - 1);
      syncFocus();
      navEls.forEach((btn, i) => {
        btn.onmouseenter = () => {
          focusIdx = i;
          syncFocus();
        };
        // (on press: a vote rebuilds the cards, which would lose a click between press and release)
        btn.onpointerdown = e => {
          if (e.button === 0) activate(i);
        };
      });
    };

    renderCards();
    syncSwapLabel();

    // Multiplayer ballot & next-match synchronization
    if (isMp && net.session) {
      if (isHost && ballot.length) {
        net.session.broadcast({ k: 'sfBallot', cards: ballot, duration: countdownSec, swapSides });
      }
      offs.push(
        net.session.on('message', async (from, m) => {
          if (closed || !m) return;
          if (m.k === 'sfBallot' && !isHost && Array.isArray(m.cards)) {
            ballot = m.cards;
            countdownSec = Number.isFinite(m.duration) ? m.duration : 20;
            if (typeof m.swapSides === 'boolean') swapSides = m.swapSides;
            mapThumbs = await loadThumbs(ballot);
            if (!closed) {
              renderCards();
              syncSwapLabel();
            }
          } else if (m.k === 'sfVote' && isHost && Number.isInteger(m.idx)) {
            // (a page's votes go out to every page at most a few times a second: a vote changed sooner is counted, and
            // sent when the wait is over)
            const t = performance.now();
            if (votesByPeer.get(from) === m.idx) return;
            votesByPeer.set(from, m.idx);
            const wait = (voteAt.get(from) ?? -Infinity) + 250 - t;
            if (wait > 0) {
              voteSoon ||= setTimeout(() => {
                voteSoon = null;
                if (!closed) hostBroadcastVotes();
              }, wait);
              return;
            }
            voteAt.set(from, t);
            hostBroadcastVotes();
          } else if (m.k === 'sfVotes' && !isHost) {
            if (Array.isArray(m.cards) && m.cards.length && JSON.stringify(m.cards) !== JSON.stringify(ballot)) {
              ballot = m.cards;
              mapThumbs = await loadThumbs(ballot);
              if (closed) return;
            }
            if (Array.isArray(m.counts)) voteCounts = m.counts.slice(0, 3).map(n => Math.max(0, n | 0));
            if (typeof m.swapSides === 'boolean') swapSides = m.swapSides;
            if (Number.isFinite(m.left)) {
              countdownSec = m.left;
              const cdEl = el.querySelector('[data-sf-countdown]');
              if (cdEl) cdEl.textContent = `NEXT BATTLE IN ${seconds(countdownSec)}`;
            }
            renderCards();
            syncSwapLabel();
          } else if (m.k === 'sfNextMatch' && !isHost) {
            followHost(m);
          } else if (m.k === 'rehost' && !isHost) {
            cleanup();
            resolve(true);
          }
        })
      );
      const hostGone = () => {
        if (closed) return;
        const cdEl = el.querySelector('[data-sf-countdown]');
        if (cdEl) cdEl.textContent = 'HOST DISCONNECTED';
        if (timerId) {
          clearInterval(timerId);
          timerId = 0;
        }
      };
      offs.push(net.session.on('closed', hostGone));
      // (the host may have gone during the ending, before this scoreboard opened)
      if (!isHost && net.session.closing) hostGone();
    }

    const cardCount = () => el.querySelectorAll('[data-sf-card]').length;
    const moveFocus = delta => {
      if (!navEls.length) return;
      focusIdx = (focusIdx + delta + navEls.length) % navEls.length;
      syncFocus();
    };
    const jumpRow = downDir => {
      const nCards = cardCount();
      if (!nCards) {
        moveFocus(downDir ? 1 : -1);
        return;
      }
      if (downDir) focusIdx = focusIdx < nCards ? Math.min(navEls.length - 1, nCards) : 0;
      else focusIdx = focusIdx >= nCards ? 0 : Math.max(0, navEls.length - 1);
      syncFocus();
    };

    const onKey = e => {
      if (closed) return;
      // (keys typed into a text field are the field's: the multiplayer chat)
      if (e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') moveFocus(1);
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') moveFocus(-1);
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') jumpRow(true);
      else if (e.code === 'ArrowUp' || e.code === 'KeyW') jumpRow(false);
      else if (e.code === 'Enter' || e.code === 'Space') activate(focusIdx);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);

    // Controller focus lock (D-Pad / Left Stick + A / Start + B to Leave + Y to Swap Sides)
    const pollPad = () => {
      if (closed) return;
      // (the page was cleared under it, by the Escape menu's way out: its keys and countdown go with it)
      if (!el.isConnected) return cleanup();
      const pad = typeof navigator !== 'undefined' ? activePad() : null;
      if (pad) {
        const btns = pad.buttons || [];
        const down = i => !!(btns[i] && (btns[i].pressed || btns[i].value > 0.4));
        const just = i => down(i) && !padPrev[i];
        if (just(15)) moveFocus(1);
        if (just(14)) moveFocus(-1);
        if (just(13)) jumpRow(true);
        if (just(12)) jumpRow(false);
        const axes = pad.axes || [];
        const ax = axes[0] || 0;
        const ay = axes[1] || 0;
        const now = performance.now() / 1000;
        if (Math.abs(ax) > 0.55 || Math.abs(ay) > 0.55) {
          if (now >= stickNext) {
            if (Math.abs(ax) >= Math.abs(ay)) moveFocus(ax > 0 ? 1 : -1);
            else jumpRow(ay > 0);
            stickNext = now + 0.24;
          }
        } else {
          stickNext = 0;
        }
        // (the right stick scrolls the pilots)
        if (Math.abs(axes[3] || 0) > 0.25) el.querySelector('.eaw-well').scrollTop += axes[3] * 14;
        if (just(0) || just(9)) activate(focusIdx);
        if (just(1)) {
          const menuIdx = navEls.findIndex(b => b.hasAttribute('data-sf-menu'));
          if (menuIdx >= 0) {
            focusIdx = menuIdx;
            syncFocus();
          }
        }
        if (just(3) && isMp && isHost) {
          swapSides = !swapSides;
          syncSwapLabel();
          hostBroadcastVotes();
        }
        for (const i of [0, 1, 3, 9, 12, 13, 14, 15]) padPrev[i] = down(i);
      }
      rafId = requestAnimationFrame(pollPad);
    };
    rafId = requestAnimationFrame(pollPad);

    // 20-second end-of-match auto-advance (SP or MP Host)
    const cdEl = el.querySelector('[data-sf-countdown]');
    if (!isMp || isHost) {
      timerId = setInterval(() => {
        if (closed) return;
        countdownSec = Math.max(0, countdownSec - 1);
        if (cdEl) cdEl.textContent = `NEXT BATTLE IN ${seconds(countdownSec)}`;
        if (isMp && isHost && countdownSec > 0 && countdownSec % 2 === 0) {
          net.session?.broadcast?.({ k: 'sfVotes', counts: voteCounts, swapSides, left: countdownSec, cards: ballot });
        }
        if (countdownSec <= 0) {
          if (isMp) {
            hostAdvanceMatch();
          } else {
            // (with no cards on the ballot, the same battle again)
            const focusedCard = navEls[focusIdx]?.getAttribute('data-sf-card');
            const picked = focusedCard != null ? ballot[parseInt(focusedCard, 10)] : ballot[0];
            launchSinglePlayer(picked || ballot[0] || {});
          }
        }
      }, 1000);
    }
    // (the host moved on before this scoreboard was up)
    if (!isHost && game.sfNet?.nextMatch) followHost(game.sfNet.nextMatch);
  });
}
