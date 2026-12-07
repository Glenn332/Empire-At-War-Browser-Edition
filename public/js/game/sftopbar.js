// The bar at the top of the flight HUD in the Starfighter modes. Every mode uses the same three rows:
//   the two sides, with a clock between them
//   the bars
//   what this pilot's side has to do, and its count or clock (Fleet Battle: each side's tickets)
// topBarModel works out the words, and drawTopBar gives each one its own space, so a long name cannot run into another.

import { drawFit } from './hudtext.js';
import { HERO_BP_COST } from './sffactions.js';
import { FA_FLIP } from './starfightermode.js';

const OURS = '#5cf2ff',
  THEIRS = '#ff6b52',
  OUR_BAR = '#4ad8ff',
  THEIR_BAR = '#ff5a36',
  GOLD = '#ffd87a';

export const clockText = t => {
  const s = Math.max(0, Math.ceil(t || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const frac = (a, b) => (b > 0 ? Math.max(0, Math.min(1, a / b)) : 0);

// `sf`: starfightermode.js getHudState. The left is the pilot's own side, except in Deep Strike, where the attackers'
// tickets are on the left and the target is on the right for both sides.
export function topBarModel(sf) {
  const mine = (sf.myTeamIdx === 1 ? sf.team1 : sf.team0) || {},
    theirs = (sf.myTeamIdx === 1 ? sf.team0 : sf.team1) || {};
  if (sf.kind === 'deep_strike' && sf.deepStrike) {
    const ds = sf.deepStrike,
      attacking = ds.attackerIdx === sf.myTeamIdx,
      left = Math.max(0, Math.ceil(ds.clock || 0));
    return {
      left: { text: `${ds.tickets} TICKETS`, color: attacking ? OURS : THEIRS },
      right: { text: ds.targetText, color: attacking ? THEIRS : OURS },
      // (it flashes in its last half minute)
      clock: ds.clock == null ? null : { text: clockText(ds.clock), color: left <= 30 && left % 2 ? '#ff7b5c' : GOLD },
      bars: [
        { frac: frac(ds.tickets, ds.maxTickets), color: attacking ? OUR_BAR : THEIR_BAR },
        { frac: frac(ds.targetPct, 100), color: attacking ? THEIR_BAR : OUR_BAR, floor: ds.targetFloor || 0, held: !!ds.targetHeld }
      ],
      note: { text: attacking ? ds.objective.atk : ds.objective.def, color: '#e8dfc8' },
      count: ds.count ? { text: ds.count, color: GOLD } : null
    };
  }
  const sides = {
    left: { text: (mine.name || 'FRIENDLY').toUpperCase(), color: OURS },
    right: { text: (theirs.name || 'ENEMY').toUpperCase(), color: THEIRS },
    clock: sf.matchTimeLeft == null ? null : { text: clockText(sf.matchTimeLeft), color: sf.matchTimeLeft <= 60 ? '#ff9a6b' : GOLD }
  };
  if (sf.kind === 'bf2_fleet_battle') {
    return {
      ...sides,
      bars: [
        { frac: frac(mine.tickets ?? 0, sf.maxTickets), color: OUR_BAR },
        { frac: frac(theirs.tickets ?? 0, sf.maxTickets), color: THEIR_BAR }
      ],
      note: { text: `${mine.tickets ?? 0} TICKETS`, color: OURS },
      count: { text: `${theirs.tickets ?? 0} TICKETS`, color: THEIRS }
    };
  }
  // Flash Action: one bar for both sides, and the clock of this push beside the objective.
  const offense = sf.attackerTeamIdx === sf.myTeamIdx;
  let morale = sf.myTeamIdx === 1 ? -(sf.morale || 0) : sf.morale || 0;
  // (during an offense the defenders take it back at FA_FLIP: their half of the bar is drawn to that, so a full bar is
  // still the flip)
  if (sf.phase !== 'dogfight' && sf.attackerTeamIdx >= 0 && (offense ? morale < 0 : morale > 0)) morale = (morale * 100) / FA_FLIP;
  return {
    ...sides,
    shared: Math.max(0, Math.min(1, (morale + 100) / 200)),
    note: { text: sf.nextStep || '', color: sf.phase === 'dogfight' ? '#ffe9b0' : offense ? '#b9ffcb' : '#ffc2b0' },
    count: sf.phaseTimer > 0 ? { text: clockText(sf.phaseTimer), color: GOLD } : null
  };
}

// Everything drawTopBar takes from `sf` and `under`, as one string: two equal strings draw the same bar (at the same
// size and place). The HUD keeps the drawn bar while the string stays the same (battlefronthud.js HudLayer).
export function topBarKey(sf, under = '') {
  const m = topBarModel(sf),
    t = q => (q ? `${q.text}~${q.color}` : '-');
  const bars = m.bars ? `${m.bars[0].frac}~${m.bars[0].color}~${m.bars[1].frac}~${m.bars[1].color}~${m.bars[1].floor || 0}~${m.bars[1].held ? 1 : 0}` : m.shared;
  return `${t(m.left)}|${t(m.right)}|${t(m.clock)}|${bars}|${t(m.note)}|${t(m.count)}|${Math.floor(sf.bp || 0)}|${sf.bp >= HERO_BP_COST}|${under}`;
}

// Draws the bar, the BP counter beside it, and `under` (a reward or the current event) below. Returns the space taken:
// its `left`, `right` and `bottom` edges, for what is drawn round it.
export function drawTopBar(ctx, sf, { cx, width, scale: k, fontUi, fontNum, under = '' }) {
  const m = topBarModel(sf),
    y = 14 * k,
    h = 60 * k,
    pad = 12 * k;
  ctx.save();
  // The BP counter is measured first, so the bar leaves room for it in a narrow window.
  const bpText = `${Math.floor(sf.bp || 0)} BP`,
    bpFont = `bold ${Math.round(11 * k)}px ${fontNum}`;
  ctx.font = bpFont;
  const bpW = ctx.measureText(bpText).width + 20 * k,
    w = Math.max(240 * k, Math.min(540 * k, width - 2 * (bpW + 20 * k))),
    x = cx - w / 2,
    inner = w - 2 * pad,
    cut = 6 * k;

  ctx.beginPath();
  ctx.moveTo(x + cut, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - cut);
  ctx.lineTo(x + w - cut, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + cut);
  ctx.closePath();
  const tg = ctx.createLinearGradient(0, y, 0, y + h);
  tg.addColorStop(0, 'rgba(36, 31, 16, 0.92)');
  tg.addColorStop(0.5, 'rgba(14, 13, 9, 0.94)');
  tg.addColorStop(1, 'rgba(22, 19, 11, 0.94)');
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.strokeStyle = '#a88d3a';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 224, 122, 0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 8 * k, y + 1.5);
  ctx.lineTo(x + w - 8 * k, y + 1.5);
  ctx.stroke();

  // Row 1: the clock has the middle, and each side half of what is left.
  const row1 = y + 18 * k;
  let half = inner / 2 - 6 * k;
  if (m.clock) {
    ctx.textAlign = 'center';
    ctx.fillStyle = m.clock.color;
    half = inner / 2 - drawFit(ctx, m.clock.text, cx, row1, inner * 0.3, 12.5 * k, fontNum) / 2 - 12 * k;
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = m.left.color;
  drawFit(ctx, m.left.text, x + pad, row1, half, 11 * k, fontNum, { min: 0.7 });
  ctx.textAlign = 'right';
  ctx.fillStyle = m.right.color;
  drawFit(ctx, m.right.text, x + w - pad, row1, half, 11 * k, fontNum, { min: 0.7 });

  // Row 2
  const barY = y + 25 * k,
    barH = 8 * k;
  ctx.fillStyle = 'rgba(0,0,0,0.62)';
  if (m.bars) {
    const bw = inner / 2 - 4 * k;
    ctx.fillRect(x + pad, barY, bw, barH);
    ctx.fillRect(cx + 4 * k, barY, bw, barH);
    ctx.fillStyle = m.bars[0].color;
    ctx.fillRect(x + pad, barY, bw * m.bars[0].frac, barH);
    ctx.fillStyle = m.bars[1].color;
    ctx.fillRect(x + w - pad - bw * m.bars[1].frac, barY, bw * m.bars[1].frac, barH);
    if (m.bars[1].floor > 0) {
      const fx = x + w - pad - bw * m.bars[1].floor;
      ctx.fillStyle = m.bars[1].held ? '#ffe58a' : GOLD;
      ctx.fillRect(fx - 1, barY - 2 * k, 2, barH + 4 * k);
    }
  } else {
    ctx.fillRect(x + pad, barY, inner, barH);
    ctx.fillStyle = OUR_BAR;
    ctx.fillRect(x + pad, barY, inner * m.shared, barH);
    ctx.fillStyle = THEIR_BAR;
    ctx.fillRect(x + pad + inner * m.shared, barY, inner * (1 - m.shared), barH);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 1, barY - 2 * k, 2, barH + 4 * k);
  }

  // Row 3: the count takes what it needs, and the note has the rest.
  const row3 = y + 50 * k;
  let room = inner;
  if (m.count) {
    ctx.textAlign = 'right';
    ctx.fillStyle = m.count.color;
    room -= drawFit(ctx, m.count.text, x + w - pad, row3, inner * 0.4, 10 * k, fontNum) + 12 * k;
  }
  if (m.note.text) {
    ctx.textAlign = m.count ? 'left' : 'center';
    ctx.fillStyle = m.note.color;
    drawFit(ctx, m.note.text, m.count ? x + pad : cx, row3, room, 10 * k, fontUi, { min: 0.7 });
  }

  // The BP counter
  const bpX = x + w + 8 * k,
    bpY = y + 8 * k,
    bpH = 26 * k,
    hero = sf.bp >= HERO_BP_COST;
  const bpBg = ctx.createLinearGradient(0, bpY, 0, bpY + bpH);
  bpBg.addColorStop(0, 'rgba(66, 55, 20, 0.94)');
  bpBg.addColorStop(1, 'rgba(20, 17, 8, 0.96)');
  ctx.fillStyle = bpBg;
  ctx.fillRect(bpX, bpY, bpW, bpH);
  ctx.strokeStyle = hero ? '#ffe07a' : '#a88c38';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(bpX + 0.5, bpY + 0.5, bpW - 1, bpH - 1);
  ctx.fillStyle = '#090906';
  ctx.fillRect(bpX + 3 * k, bpY + 3 * k, bpW - 6 * k, bpH - 6 * k);
  ctx.textAlign = 'left';
  ctx.font = bpFont;
  ctx.fillStyle = hero ? '#ffe58a' : '#f2d98c';
  ctx.fillText(bpText, bpX + 10 * k, bpY + 17 * k);

  let bottom = y + h;
  if (under) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe07a';
    drawFit(ctx, under, cx, bottom + 17 * k, w, 10.5 * k, fontUi, { shadow: true });
    bottom += 22 * k;
  }
  ctx.restore();
  return { left: x, right: bpX + bpW, bottom };
}
