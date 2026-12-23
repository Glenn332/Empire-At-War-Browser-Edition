// The Hangar: where a pilot picks the squadron to launch in, at the start and after being shot down. Styled after the
// game's own dialogs and command bar. Mouse, keyboard (arrows, WASD, 1-9, Enter) and controller (D-pad or left stick,
// A or Start).

import { ALT_FIRE, altFireOf } from './sfaltfire.js';
import { padMenuOpen } from './menupad.js';
import { activePad } from './padcursor.js';
import { fleetForFaction, rosterForFaction } from './sfmode.js';
import { starfighterProfileForType } from './sfdefs.js';
import { db } from '../gamedata.js';
import { SF_SOURCES, sfSource } from './sffactions.js';
import { iconUrlLarge } from '../icons.js';
import { seconds } from './sfnotices.js';
import { heroAbilityNames } from './sfheroabilities.js';

// A name or line from the game's data (or a mod's) as text.
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const STYLE_ID = 'sbf-eaw-hangar-styles';
const STICK_DEADZONE = 0.45;
const STICK_REPEAT_SEC = 0.22;

const HANGAR_CSS = `
#sbf-hangar-picker {
  /* The unit every size below is given in: 1px in a window 960px tall and 1100px wide, growing and shrinking
     with the window. */
  --sbf-u: clamp(0.7px, min(100vh / 960, 100vw / 1100), 2.25px);
  font-family: 'EmpireAtWar-Medium', 'EmpireAtWar', 'Eurostile', 'Segoe UI', Tahoma, sans-serif;
}
#sbf-hangar-picker * { box-sizing: border-box; }
#sbf-hangar-picker .eaw-dialog {
  max-width: calc(880 * var(--sbf-u));
  width: 92vw;
  max-height: 92vh;
  display: flex;
  flex-direction: column;
  gap: calc(10 * var(--sbf-u));
  padding: calc(12 * var(--sbf-u)) calc(16 * var(--sbf-u)) calc(12 * var(--sbf-u));
  background: linear-gradient(180deg, rgba(132,110,32,0.94) 0%, rgba(78,64,18,0.96) 28%, rgba(52,43,13,0.97) 100%);
  border-top: 3px solid #d8ba56;
  border-left: 3px solid #d8ba56;
  border-right: 3px solid #4a3b10;
  border-bottom: 3px solid #4a3b10;
  border-radius: 2px;
  box-shadow:
    0 0 0 1px #141005,
    inset 0 1px 0 rgba(255, 240, 178, 0.38),
    inset 0 -1px 0 rgba(0, 0, 0, 0.8),
    0 22px 64px rgba(0, 0, 0, 0.92);
}
#sbf-hangar-picker .eaw-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: calc(14 * var(--sbf-u));
  padding-bottom: calc(8 * var(--sbf-u));
  border-bottom: 1px solid rgba(216, 186, 86, 0.5);
  box-shadow: 0 1px 0 rgba(0, 0, 0, 0.65);
}
#sbf-hangar-picker .eaw-title {
  font-size: calc(20 * var(--sbf-u));
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  background: linear-gradient(180deg, #fff5c8 0%, #f2cf68 55%, #c4962c 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 1px 0 #000) drop-shadow(0 2px 2px rgba(0, 0, 0, 0.92));
  line-height: 1.15;
}
#sbf-hangar-picker .eaw-faction {
  margin-top: calc(3 * var(--sbf-u));
  font-size: calc(11 * var(--sbf-u));
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #e6d39c;
  text-shadow: -1px 0 #000, 1px 0 #000, 0 -1px #000, 0 1px #000;
}
#sbf-hangar-picker .eaw-bp-bar {
  background: #0a0a07;
  border-top: 2px solid #2b240d;
  border-left: 2px solid #2b240d;
  border-right: 2px solid #8f7930;
  border-bottom: 2px solid #8f7930;
  padding: calc(5 * var(--sbf-u)) calc(12 * var(--sbf-u));
  font-family: 'EmpireAtWar-Medium', 'EmpireAtWar', Consolas, monospace;
  text-align: right;
  white-space: nowrap;
}
#sbf-hangar-picker .eaw-bp-value {
  font-size: calc(13.5 * var(--sbf-u));
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #ffe285;
  text-shadow: -1px 0 #000, 1px 0 #000, 0 -1px #000, 0 1px #000;
}
#sbf-hangar-picker .eaw-bp-status {
  margin-top: calc(2 * var(--sbf-u));
  font-size: calc(10.5 * var(--sbf-u));
  font-weight: 700;
  letter-spacing: 0.08em;
}
#sbf-hangar-picker .eaw-well {
  background: #0a0a07;
  border-top: 2px solid #2b240d;
  border-left: 2px solid #2b240d;
  border-right: 2px solid #8f7930;
  border-bottom: 2px solid #8f7930;
  padding: calc(12 * var(--sbf-u));
  overflow-y: auto;
  max-height: 50vh;
  box-shadow: inset 0 2px 14px rgba(0, 0, 0, 0.92);
}
#sbf-hangar-picker .eaw-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: calc(10 * var(--sbf-u));
}
#sbf-hangar-picker .eaw-tile {
  position: relative;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: calc(7 * var(--sbf-u));
  padding: calc(10 * var(--sbf-u)) calc(8 * var(--sbf-u)) calc(8 * var(--sbf-u));
  background: linear-gradient(180deg, #1c190f 0%, #0d0c08 58%, #15120a 100%);
  border-top: 2px solid #8f7930;
  border-left: 2px solid #8f7930;
  border-right: 2px solid #2b240d;
  border-bottom: 2px solid #2b240d;
  box-shadow: inset 0 1px 0 rgba(255, 232, 150, 0.14), 0 2px 5px rgba(0, 0, 0, 0.8);
  transition: border-color 0.08s ease, background 0.08s ease, box-shadow 0.08s ease;
}
#sbf-hangar-picker .eaw-tile:hover {
  border-color: #d8ba56;
  background: linear-gradient(180deg, #2e2713 0%, #14120a 60%, #1f1a0c 100%);
}
#sbf-hangar-picker .eaw-tile.is-selected {
  border: 2px solid #ffe07a;
  background: linear-gradient(180deg, #423615 0%, #1c170a 58%, #2c230d 100%);
  box-shadow:
    inset 0 0 18px rgba(255, 224, 122, 0.28),
    0 0 10px rgba(255, 224, 122, 0.34);
}
#sbf-hangar-picker .eaw-tile.is-locked {
  opacity: 0.55;
  filter: saturate(0.65);
}
#sbf-hangar-picker .eaw-tile-key {
  position: absolute;
  top: calc(4 * var(--sbf-u));
  left: calc(6 * var(--sbf-u));
  font-size: calc(10 * var(--sbf-u));
  font-weight: 700;
  font-family: Consolas, "Courier New", monospace;
  color: #9e8a4c;
  pointer-events: none;
}
/* (before the battle goes live: the squadron picked, which may not be the one highlighted) */
#sbf-hangar-picker .eaw-tile-key.is-ready {
  color: #9fbf7a;
  letter-spacing: 0.06em;
}
#sbf-hangar-picker .eaw-tile-bp {
  position: absolute;
  top: calc(4 * var(--sbf-u));
  right: calc(4 * var(--sbf-u));
  padding: calc(1 * var(--sbf-u)) calc(5 * var(--sbf-u));
  font-size: calc(10 * var(--sbf-u));
  font-weight: 800;
  letter-spacing: 0.04em;
  font-family: Consolas, "Courier New", monospace;
  background: rgba(10, 9, 6, 0.88);
  border: 1px solid #7d6827;
  pointer-events: none;
}
#sbf-hangar-picker .eaw-portrait-well {
  width: calc(96 * var(--sbf-u));
  height: calc(96 * var(--sbf-u));
  max-width: 100%;
  background: radial-gradient(circle at center, #18160e 0%, #070705 100%);
  border-top: 1px solid #2b240d;
  border-left: 1px solid #2b240d;
  border-right: 1px solid #6e5b22;
  border-bottom: 1px solid #6e5b22;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
#sbf-hangar-picker .eaw-portrait-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}
#sbf-hangar-picker .eaw-tile-name {
  width: 100%;
  text-align: center;
  font-size: calc(12 * var(--sbf-u));
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: #efe1b4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-shadow: 0 1px 2px #000;
}
/* (a long name, such as MASTER CHIEF'S BROADSWORD, whole instead of cut off) */
#sbf-hangar-picker .eaw-tile-name.is-long {
  font-size: calc(10.5 * var(--sbf-u));
  letter-spacing: 0;
}
#sbf-hangar-picker .eaw-tile.is-selected .eaw-tile-name {
  color: #fff7d6;
}
#sbf-hangar-picker .eaw-bottom {
  display: flex;
  align-items: stretch;
  gap: calc(12 * var(--sbf-u));
}
#sbf-hangar-picker .eaw-briefing {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: calc(16 * var(--sbf-u));
  padding: calc(10 * var(--sbf-u)) calc(14 * var(--sbf-u));
  background: #0a0a07;
  border-top: 2px solid #2b240d;
  border-left: 2px solid #2b240d;
  border-right: 2px solid #8f7930;
  border-bottom: 2px solid #8f7930;
  box-shadow: inset 0 2px 10px rgba(0, 0, 0, 0.88);
}
#sbf-hangar-picker .eaw-brief-info {
  flex: 1;
  min-width: 0;
}
#sbf-hangar-picker .eaw-brief-head {
  display: flex;
  align-items: baseline;
  gap: calc(10 * var(--sbf-u));
  flex-wrap: wrap;
}
#sbf-hangar-picker .eaw-brief-name {
  font-size: calc(14.5 * var(--sbf-u));
  font-weight: 800;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  color: #f6d872;
  text-shadow: 0 1px 2px #000;
}
#sbf-hangar-picker .eaw-brief-role {
  font-size: calc(10.5 * var(--sbf-u));
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #baa66d;
}
#sbf-hangar-picker .eaw-brief-desc {
  margin-top: calc(4 * var(--sbf-u));
  font-size: calc(12 * var(--sbf-u));
  line-height: 1.35;
  color: #d8ceb2;
}
#sbf-hangar-picker .eaw-brief-meta {
  margin-top: calc(4 * var(--sbf-u));
  font-size: calc(10.5 * var(--sbf-u));
  font-family: Consolas, "Courier New", monospace;
  letter-spacing: 0.06em;
  color: #9e916b;
}
#sbf-hangar-picker .eaw-brief-stats {
  flex: 0 0 calc(176 * var(--sbf-u));
  display: flex;
  flex-direction: column;
  gap: calc(6 * var(--sbf-u));
  padding-left: calc(14 * var(--sbf-u));
  border-left: 1px solid #302810;
}
#sbf-hangar-picker .eaw-stat-row {
  display: flex;
  align-items: center;
  gap: calc(8 * var(--sbf-u));
}
#sbf-hangar-picker .eaw-stat-label {
  width: calc(66 * var(--sbf-u));
  font-size: calc(10 * var(--sbf-u));
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  font-family: Consolas, "Courier New", monospace;
  color: #cbb87d;
}
#sbf-hangar-picker .eaw-stat-track {
  flex: 1;
  height: calc(8 * var(--sbf-u));
  background: #17150d;
  border: 1px solid #4d4018;
}
#sbf-hangar-picker .eaw-stat-fill {
  height: 100%;
}
#sbf-hangar-picker .eaw-launch-col {
  display: flex;
  align-items: stretch;
}
#sbf-hangar-picker .eaw-btn {
  min-width: calc(196 * var(--sbf-u));
  padding: calc(12 * var(--sbf-u)) calc(22 * var(--sbf-u));
  font-size: calc(13 * var(--sbf-u));
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  border: 2px solid #cbb055;
  border-radius: 2px;
  background: linear-gradient(180deg, #4b4328 0%, #14130d 48%, #090906 52%, #2c2614 100%);
  color: #fff3cc;
  text-shadow: 0 1px 2px #000;
  box-shadow: inset 0 1px 0 rgba(255, 240, 180, 0.35), 0 2px 8px rgba(0, 0, 0, 0.85);
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.08s ease, background 0.08s ease, color 0.08s ease;
}
#sbf-hangar-picker .eaw-btn:hover:not(:disabled) {
  border-color: #ffe07a;
  background: linear-gradient(180deg, #6b5e35 0%, #211e12 48%, #100f09 52%, #42381c 100%);
  color: #ffffff;
}
#sbf-hangar-picker .eaw-btn:active:not(:disabled) {
  transform: translateY(1px);
  background: linear-gradient(180deg, #211e12 0%, #3a3118 100%);
}
#sbf-hangar-picker .eaw-btn:disabled {
  border-color: #544926;
  background: linear-gradient(180deg, #262318 0%, #11100c 48%, #090907 52%, #1a1810 100%);
  color: #7c7254;
  box-shadow: none;
  cursor: not-allowed;
}
#sbf-hangar-picker .eaw-footer-hint {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: calc(10 * var(--sbf-u));
  flex-wrap: wrap;
  font-size: calc(10 * var(--sbf-u));
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: #d6c387;
  text-shadow: 0 1px 1px rgba(0, 0, 0, 0.85);
}
#sbf-hangar-picker .eaw-well::-webkit-scrollbar { width: 8px; }
#sbf-hangar-picker .eaw-well::-webkit-scrollbar-track { background: #0a0a07; }
#sbf-hangar-picker .eaw-well::-webkit-scrollbar-thumb { background: #6b5922; border: 1px solid #a88f3a; }

@media (max-width: 640px) {
  #sbf-hangar-picker .eaw-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  #sbf-hangar-picker .eaw-bottom {
    flex-direction: column;
  }
  #sbf-hangar-picker .eaw-briefing {
    flex-direction: column;
    align-items: stretch;
  }
  #sbf-hangar-picker .eaw-brief-stats {
    flex: none;
    padding-left: 0;
    padding-top: calc(8 * var(--sbf-u));
    border-left: none;
    border-top: 1px solid #302810;
  }
  #sbf-hangar-picker .eaw-btn {
    width: 100%;
    min-width: 0;
  }
}
`;

function ensureStyles() {
  if (typeof document === 'undefined') return;
  let style = document.getElementById(STYLE_ID);
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    document.head.appendChild(style);
  }
  style.textContent = HANGAR_CSS;
}

function factionTheme(factionName) {
  const k = String(factionName || '').toUpperCase();
  if (k.includes('EMPIRE')) {
    return { label: 'GALACTIC EMPIRE', accent: '#7bc6f7', monogram: 'IMP' };
  }
  if (k.includes('UNDERWORLD') || k.includes('CONSORTIUM') || k.includes('ZANN') || k.includes('PIRATE')) {
    return { label: 'ZANN CONSORTIUM', accent: '#f6d872', monogram: 'ZAN' };
  }
  return { label: 'REBEL ALLIANCE', accent: '#e88b72', monogram: 'REB' };
}

// The short name on a craft's stand-in picture, by faction table row.
const MONOGRAM = {
  REBELLION: 'REB', EMPIRE: 'IMP', ZANN: 'ZAN', REPUBLIC: 'REP', CIS: 'CIS', HUTTS: 'HUT', NEWREPUBLIC: 'NR',
  ERIADU: 'ERI', MALDROOD: 'MAL', UNSC: 'UNSC', COVENANT: 'COV', PENTASTAR: 'PEN', ZSINJ: 'ZSJ', CSA: 'CSA', EOTH: 'EOTH', MANDALORIANS: 'MND', BLACK_SUN: 'BS'
};
// A faction's own colour (its Color in the game's data), lightened to read on the Hangar's dark tiles. Null if none.
function factionAccent(factionName) {
  const c = String(db.faction?.(factionName)?.str('Color') || '')
    .split(',')
    .slice(0, 3)
    .map(Number);
  if (c.length < 3 || c.some(v => !Number.isFinite(v))) return null;
  return '#' + c.map(v => Math.round(v + (255 - v) * 0.45).toString(16).padStart(2, '0')).join('');
}

function roleLabel(entry) {
  const r = String(entry.role || '').toUpperCase();
  if (entry.hero || r.includes('HERO')) return 'HERO SQUADRON';
  const elite = entry.elite ? 'ELITE ' : '';
  if (r.includes('BOMBER')) return elite + 'BOMBER';
  if (r.includes('INTERCEPTOR')) return elite + 'INTERCEPTOR';
  if (r.includes('HEAVY')) return elite + 'HEAVY FIGHTER';
  return elite + 'STARFIGHTER';
}

// The colour the Hangar shows a side in: the base game's three their own, a mod's sides their faction's.
export function hangarAccent(factionName) {
  const identity = fleetForFaction(factionName)?.identity,
    own = identity && !['REBELLION', 'EMPIRE', 'ZANN'].includes(identity) ? factionAccent(factionName) : null;
  return own || factionTheme(factionName).accent;
}

function resolveShipMeta(entry) {
  let t = null;
  let memberType = null;
  let url = '';
  try {
    t = db.type(entry.key);
    const sqMembers = t?.list?.('Squadron_Units');
    if (sqMembers && sqMembers.length) {
      memberType = db.type(sqMembers[0]) || null;
    }
    const iconName = t?.str?.('Icon_Name') || memberType?.str?.('Icon_Name') || '';
    url = iconName ? iconUrlLarge(iconName) : '';
    // (a mod can name an icon it has not got: the source's table gives the one it has)
    const stand = !url && iconName && SF_SOURCES[sfSource()]?.icons?.[iconName.trim().toUpperCase()];
    if (stand) url = iconUrlLarge(stand);
  } catch {}

  let prof = null;
  try {
    prof = starfighterProfileForType(t || memberType || entry.key);
  } catch {
    prof = { speedScale: 1.2, damp: 0.25, canTorp: true, torpMax: 6, hasAutoTurret: false };
  }

  const speedScale = prof?.speedScale ?? 1.2;
  const speedPips = Math.max(1, Math.min(5, Math.round((speedScale - 0.9) / 0.11) + 1));

  let hullRaw = 0;
  try {
    const src = memberType || t;
    if (src) {
      hullRaw = (src.num?.('Tactical_Health', 0) || 0) + (src.num?.('Shield_Points', 0) || 0);
    }
  } catch {}
  let hullPips;
  if (hullRaw > 0) {
    hullPips = hullRaw >= 260 ? 5 : hullRaw >= 170 ? 4 : hullRaw >= 110 ? 3 : hullRaw >= 65 ? 2 : 1;
  } else {
    hullPips = entry.hero ? 5 : (prof?.damp ?? 0.25) >= 0.34 ? 4 : (prof?.damp ?? 0.25) >= 0.24 ? 3 : 2;
  }

  // (what its alternate fire is: its torpedoes or missiles, or its guns: sfaltfire.js)
  const alt = altFireOf(memberType || t),
    torpMax = alt ? 0 : prof?.torpMax || 6;
  const torpPips = torpMax <= 0 ? 0 : torpMax <= 4 ? 2 : torpMax <= 8 ? 3 : torpMax <= 14 ? 4 : 5;

  return { t, url, prof, speedPips, hullPips, torpPips, torpMax, alt };
}

// A roster craft's own picture ('' for none).
export const craftPicture = entry => resolveShipMeta(entry).url;

function renderFlatBar(label, pips, fillColor) {
  const pct = Math.max(0, Math.min(100, pips * 20));
  return `<div class="eaw-stat-row">
    <span class="eaw-stat-label">${label}</span>
    <div class="eaw-stat-track">
      <div class="eaw-stat-fill" style="width:${pct}%;background:${fillColor};"></div>
    </div>
  </div>`;
}

function renderPortrait(url, entry, theme) {
  if (url) {
    return `<div class="eaw-portrait-well">
      <img class="eaw-portrait-img" src="${url}" alt="${esc(entry.name)}" draggable="false" />
    </div>`;
  }
  const initials = entry.name
    .replace(/[^A-Za-z0-9 ]/g, '')
    .split(/\s+/)
    .slice(0, 2)
    .map(w => w[0] || '')
    .join('')
    .toUpperCase() || theme.monogram;
  return `<div class="eaw-portrait-well" style="flex-direction:column;">
    <span style="font-size:calc(20 * var(--sbf-u));font-weight:900;letter-spacing:0.08em;color:${theme.accent};text-shadow:0 1px 2px #000;">${initials}</span>
    <span style="font-size:calc(9 * var(--sbf-u));font-weight:700;letter-spacing:0.14em;color:#b89c42;margin-top:calc(3 * var(--sbf-u));">${theme.monogram}</span>
  </div>`;
}

// What shows behind the Hangar: the battle, dimmed; or (the first time a pilot goes in) nothing of it.
const HANGAR_DIM = 'radial-gradient(ellipse at center, rgba(10,9,5,0.62) 0%, rgba(3,3,2,0.86) 100%)',
  HANGAR_COVER = 'radial-gradient(ellipse at center, rgb(16,14,9) 0%, rgb(3,3,2) 100%)';

export class HangarPicker {
  constructor(onLaunch) {
    this.onLaunch = onLaunch;
    this.visible = false;
    this.selectedIdx = 0;
    this.roster = [];
    this.factionName = '';
    this.lastState = null;
    this.padPrev = {};
    this._stickDir = '0,0';
    this._stickNextTime = 0;
    this._lastRenderKey = '';

    if (typeof document !== 'undefined') {
      ensureStyles();
      this.el = document.createElement('div');
      this.el.id = 'sbf-hangar-picker';
      this.el.style.cssText = [
        'position:fixed',
        'inset:0',
        'z-index:260',
        'display:none',
        'align-items:center',
        'justify-content:center',
        'background:' + HANGAR_DIM,
        'font-family:"Segoe UI",Tahoma,Geneva,Verdana,sans-serif',
        'color:#efe2b8',
        'user-select:none'
      ].join(';');
      document.body.appendChild(this.el);

      this._onKey = e => {
        // (a menu over the Hangar has the keys)
        if (!this.visible || !this.roster.length || window.game?.menus?.open || padMenuOpen()) return;
        // (nor keys typed into a text field: the multiplayer chat)
        if (e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
        if (e.code === 'ArrowRight' || e.code === 'KeyD') {
          this._moveSelection(1, 0);
          e.preventDefault();
        } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
          this._moveSelection(-1, 0);
          e.preventDefault();
        } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
          this._moveSelection(0, 1);
          e.preventDefault();
        } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
          this._moveSelection(0, -1);
          e.preventDefault();
        } else if (e.code === 'Enter' || e.code === 'Space') {
          this.tryLaunch(this.selectedIdx);
          e.preventDefault();
        } else if (e.code.startsWith('Digit')) {
          const n = parseInt(e.code.slice(5), 10) - 1;
          if (n >= 0 && n < this.roster.length) {
            this.selectedIdx = n;
            this.render();
            this.tryLaunch(n);
            e.preventDefault();
          }
        }
      };
      window.addEventListener('keydown', this._onKey);
    }
  }

  _getCols() {
    const len = this.roster.length;
    if (len <= 1) return 1;
    if (this.el) {
      const grid = this.el.querySelector('.eaw-grid');
      if (grid && typeof getComputedStyle === 'function') {
        const tpl = getComputedStyle(grid).gridTemplateColumns || '';
        const count = tpl.trim().split(/\s+/).filter(Boolean).length;
        if (count >= 1) return Math.min(count, len);
      }
    }
    const narrow = typeof window !== 'undefined' && window.innerWidth <= 640;
    return Math.min(narrow ? 2 : 4, len);
  }

  _moveSelection(dx, dy) {
    const len = this.roster.length;
    if (!len) return false;
    const prev = this.selectedIdx;
    // (from nothing picked, the first move lands on the first card)
    if (this.selectedIdx < 0) this.selectedIdx = 0;
    else if (dx !== 0) {
      this.selectedIdx = (this.selectedIdx + dx + len) % len;
    } else if (dy !== 0) {
      const cols = this._getCols();
      const lastRow = Math.floor((len - 1) / cols);
      if (lastRow > 0) {
        const curRow = Math.floor(this.selectedIdx / cols);
        const col = this.selectedIdx % cols;
        if (dy > 0) {
          if (this.selectedIdx + cols < len) {
            this.selectedIdx += cols;
          } else if (curRow < lastRow) {
            this.selectedIdx = len - 1;
          } else {
            this.selectedIdx = Math.min(col, len - 1);
          }
        } else {
          if (this.selectedIdx - cols >= 0) {
            this.selectedIdx -= cols;
          } else {
            const target = lastRow * cols + col;
            this.selectedIdx = target < len ? target : len - 1;
          }
        }
      }
    }
    if (this.selectedIdx !== prev) {
      this.render();
      if (this.el) {
        const tile = this.el.querySelector(`[data-sf-idx="${this.selectedIdx}"]`);
        tile?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }
      return true;
    }
    return false;
  }

  // `cover`: the battle behind is hidden (a pilot's first look at it is their own jump in).
  show(factionName, hudState, cover = false) {
    this.factionName = factionName || '';
    this.roster = rosterForFaction(factionName);
    this.lastState = hudState || {};
    this._lastRenderKey = '';
    this._stickDir = '0,0';
    this._stickNextTime = 0;
    // (the Hangar opens with nothing picked: the pilot chooses, and nothing launches until they do; a pick already held
    // for the battle's start shows as picked)
    this.selectedIdx = this.roster.findIndex(r => r.key === hudState?.queuedShip);
    this.visible = true;
    if (this.el) {
      this.el.style.display = 'flex';
      this.el.style.background = cover ? HANGAR_COVER : HANGAR_DIM;
      if (document.pointerLockElement) {
        try {
          document.exitPointerLock?.();
        } catch {}
      }
    }
    this.render();
  }

  hide() {
    this.visible = false;
    if (this.el) this.el.style.display = 'none';
  }

  update(hudState) {
    if (!this.visible) return;
    this.lastState = hudState || this.lastState;
    this.pollGamepad();
    this.render();
  }

  pollGamepad() {
    if (typeof navigator === 'undefined' || !navigator.getGamepads || !this.roster.length) return;
    const pad = activePad();
    if (!pad) return;

    const btns = pad.buttons || [];
    const down = i => !!(btns[i] && (btns[i].pressed || btns[i].value > 0.4));
    const just = i => down(i) && !this.padPrev[i];
    // A menu over the Hangar has the controller.
    if (padMenuOpen()) {
      for (const i of [0, 8, 9, 12, 13, 14, 15]) this.padPrev[i] = true;
      return;
    }

    if (just(15)) this._moveSelection(1, 0);
    if (just(14)) this._moveSelection(-1, 0);
    if (just(13)) this._moveSelection(0, 1);
    if (just(12)) this._moveSelection(0, -1);

    const axes = pad.axes || [];
    const ax = axes[0] || 0;
    const ay = axes[1] || 0;
    let sx = ax > STICK_DEADZONE ? 1 : ax < -STICK_DEADZONE ? -1 : 0;
    let sy = ay > STICK_DEADZONE ? 1 : ay < -STICK_DEADZONE ? -1 : 0;
    if (sx !== 0 && sy !== 0) {
      if (Math.abs(ax) >= Math.abs(ay)) sy = 0;
      else sx = 0;
    }

    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    if (sx === 0 && sy === 0) {
      this._stickDir = '0,0';
      this._stickNextTime = 0;
    } else {
      const dirKey = `${sx},${sy}`;
      if (dirKey !== this._stickDir || now >= this._stickNextTime) {
        this._moveSelection(sx, sy);
        this._stickDir = dirKey;
        this._stickNextTime = now + STICK_REPEAT_SEC;
      }
    }

    // LB + Menu opens the menu, as in flight; A or Menu alone launches
    if (down(4) && just(9)) window.game?.toggleMenu?.();
    else if (just(0) || just(9)) this.tryLaunch(this.selectedIdx);
    for (const i of [0, 8, 9, 12, 13, 14, 15]) this.padPrev[i] = down(i);
  }

  canLaunch(entry) {
    const st = this.lastState || {};
    if ((st.respawnTimer || 0) > 0.05) return { ok: false, reason: `LAUNCH IN ${seconds(st.respawnTimer)}` };
    // Elite and Hero craft both cost Battle Points; only Heroes have a team limit and cooldown.
    if (entry.bp > 0 && (st.bp || 0) < entry.bp) return { ok: false, reason: `NEEDS ${entry.bp} BP` };
    if (entry.hero) {
      if (st.heroActive) return { ok: false, reason: 'HERO ACTIVE' };
      if ((st.heroCooldown || 0) > 0.5) return { ok: false, reason: `COOLDOWN · ${seconds(st.heroCooldown)}` };
    }
    // Before the battle goes live the pick is held, and every pilot jumps in together when the timer runs out.
    if ((st.preMatchTimer || 0) > 0.05)
      return { ok: true, reason: entry.key !== st.queuedShip ? 'SELECT FOR LAUNCH' : st.preMatchWait ? 'READY' : `READY · LAUNCH IN ${seconds(st.preMatchTimer)}` };
    return { ok: true, reason: 'LAUNCH SQUADRON' };
  }

  tryLaunch(idx) {
    const entry = this.roster[idx];
    if (!entry) return;
    const check = this.canLaunch(entry);
    if (!check.ok) return;
    this.onLaunch?.(entry.key);
  }

  render() {
    if (!this.el) return;
    const st = this.lastState || {};
    const bp = Math.floor(st.bp || 0);
    const respawnSec = (st.respawnTimer || 0) > 0.05 ? Math.ceil(st.respawnTimer) : 0;
    const preMatchSec = (st.preMatchTimer || 0) > 0.05 ? Math.ceil(st.preMatchTimer) : 0;
    const heroCdSec = (st.heroCooldown || 0) > 0.5 ? Math.ceil(st.heroCooldown) : 0;
    // (the roster's details are looked up again only when it changes, or twice a second while an icon is still loading)
    const now = performance.now();
    if (this._metasFor !== this.roster || (this._metasMissing && now > this._metasAt + 500)) {
      this._metas = this.roster.map(r => resolveShipMeta(r));
      this._metasFor = this.roster;
      this._metasAt = now;
      this._metasMissing = this._metas.some(m => !m.url);
    }
    const metas = this._metas;
    const iconFlags = metas.map(m => (m.url ? '1' : '0')).join('');
    const renderKey = `${this.factionName}|${st.kind || ''}|${this.selectedIdx}|${st.queuedShip || ''}|${bp}|${respawnSec}|${preMatchSec}|${st.preMatchWait || 0}|${heroCdSec}|${st.heroActive ? 1 : 0}|${this.roster.length}|${iconFlags}`;
    if (renderKey === this._lastRenderKey) return;
    this._lastRenderKey = renderKey;

    // (the name from the faction table: a mod's REBEL may be the Confederacy)
    const theme = { ...factionTheme(this.factionName), accent: hangarAccent(this.factionName) },
      identity = fleetForFaction(this.factionName)?.identity;
    theme.label = (fleetForFaction(this.factionName)?.label || theme.label).toUpperCase();
    // (a mod's sides have their own short name)
    theme.monogram = MONOGRAM[identity] || theme.monogram;

    const tilesHtml = this.roster
      .map((r, i) => {
        const sel = i === this.selectedIdx;
        const chk = this.canLaunch(r);
        const meta = metas[i];
        const locked = !chk.ok && r.bp > 0;
        // Tier badges: FREE, 500 BP · ELITE, and 2200 / 2800 BP · HERO.
        const tier = r.hero ? 'HERO' : r.elite ? 'ELITE' : '';
        const tierColor = r.hero ? '#f6d872' : '#7fe0ff';
        const bpStamp =
          r.bp > 0
            ? `<span class="eaw-tile-bp" style="color:${bp >= r.bp ? tierColor : '#d96b52'};${r.elite ? 'border-color:#3f8fa8;' : ''}">${r.bp} BP · ${tier}</span>`
            : `<span class="eaw-tile-bp" style="color:#9fbf7a;border-color:#4d6236;">FREE</span>`;

        return `<div class="eaw-tile${sel ? ' is-selected' : ''}${locked ? ' is-locked' : ''}" data-sf-idx="${i}">
          ${preMatchSec > 0 && r.key === st.queuedShip ? '<span class="eaw-tile-key is-ready">READY</span>' : `<span class="eaw-tile-key">${i + 1}</span>`}
          ${bpStamp}
          ${renderPortrait(meta.url, r, theme)}
          <div class="eaw-tile-name${r.name.length > 21 ? ' is-long' : ''}">${esc(r.name)}</div>
        </div>`;
      })
      .join('');

    const cur = this.roster[this.selectedIdx];
    const curMeta = cur ? metas[this.selectedIdx] : null;
    const curCheck = cur ? this.canLaunch(cur) : { ok: false, reason: 'SELECT SQUADRON' };
    const isMsl = curMeta?.prof?.ordnanceKind === 'missile';
    const ordNoun = isMsl ? 'MISSILES' : 'TORPEDOES';
    const ordBarLabel = isMsl ? 'MISSILES' : 'TORPS';

    const briefingHtml = cur
      ? `<div class="eaw-briefing">
          <div class="eaw-brief-info">
            <div class="eaw-brief-head">
              <span class="eaw-brief-name">${esc(cur.name)}</span>
              <span class="eaw-brief-role">${roleLabel(cur)}</span>
            </div>
            <div class="eaw-brief-desc">${esc(cur.desc)}</div>
            <div class="eaw-brief-meta">${curMeta.torpMax > 0 ? `${curMeta.torpMax} ${ordNoun}` : `ALTERNATE FIRE: ${ALT_FIRE[curMeta.alt].label}`}${curMeta.prof?.hasAutoTurret ? ' · AUTO-TURRET' : ''}${cur.hero && heroAbilityNames(cur.key).length ? ` · ABILITY: ${esc(heroAbilityNames(cur.key).join(', '))}` : ''}${cur.bp > 0 ? ` · COST: ${cur.bp} BP` : ''}</div>
          </div>
          <div class="eaw-brief-stats">
            ${renderFlatBar('SPEED', curMeta.speedPips, '#4da3e0')}
            ${renderFlatBar('HULL', curMeta.hullPips, '#d8ba56')}
            ${curMeta.alt ? '' : renderFlatBar(ordBarLabel, curMeta.torpPips, '#c4852d')}
          </div>
        </div>`
      : `<div class="eaw-briefing"><div class="eaw-brief-desc">Select a squadron.</div></div>`;

    this.el.innerHTML = `<div class="eaw-dialog">
      <div class="eaw-header">
        <div>
          <div class="eaw-title">HANGAR</div>
          <div class="eaw-faction">${esc(theme.label)}</div>
        </div>
        <div class="eaw-bp-bar">
          <div class="eaw-bp-value">BATTLE POINTS: ${bp.toLocaleString()}</div>
          ${preMatchSec > 0 ? `<div class="eaw-bp-status" style="color:#ffd87a;">${st.preMatchWait ? `WAITING FOR ${st.preMatchWait} PILOT${st.preMatchWait === 1 ? '' : 'S'}` : `BATTLE STARTS IN ${seconds(preMatchSec)}`}</div>` : ''}
        </div>
      </div>

      <div class="eaw-well">
        <div class="eaw-grid">${tilesHtml}</div>
      </div>

      <div class="eaw-bottom">
        ${briefingHtml}
        <div class="eaw-launch-col">
          <button class="eaw-btn" data-sf-launch="1"${curCheck.ok ? '' : ' disabled'}>${curCheck.reason}</button>
        </div>
      </div>

      <div class="eaw-footer-hint">
        <span>ARROWS / D-PAD: SELECT</span>
        <span>ENTER / A: LAUNCH</span>
        <span>1-${Math.min(9, this.roster.length)}: QUICK LAUNCH</span>
      </div>
    </div>`;

    // (on press: the Hangar is rebuilt as its clock counts, which would lose a click between press and release)
    this.el.querySelectorAll('[data-sf-idx]').forEach(tile => {
      tile.onpointerdown = e => {
        if (e.button !== 0) return;
        const idx = parseInt(tile.getAttribute('data-sf-idx'), 10);
        if (this.selectedIdx === idx) this.tryLaunch(idx);
        else {
          this.selectedIdx = idx;
          this.render();
        }
      };
    });
    const btn = this.el.querySelector('[data-sf-launch]');
    if (btn)
      btn.onpointerdown = e => {
        if (e.button === 0) this.tryLaunch(this.selectedIdx);
      };
  }

  destroy() {
    if (this._onKey) window.removeEventListener('keydown', this._onKey);
    if (this.el?.parentNode) this.el.parentNode.removeChild(this.el);
  }
}
