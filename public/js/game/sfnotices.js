// What a Starfighter battle tells its pilot, in four places by how much it matters (starfighter-hud.md has the rules
// and how to write the words):
//   banner    centre plaque: what your side must do has changed, or you have been shot down
//   reward    line under the top bar: points for an objective (the current event shows there otherwise)
//   news      small plates at the top left: worth knowing, nothing to do about it
//   feed      beside the reticle, small and quick: your own kills and assists
// Warnings about your own craft (missiles, an enemy behind you, leaving the battlefield) are drawn by the HUD itself.
// Client only: nothing here is part of the battle (but displayName, which only reads the game's text).

import { db } from '../gamedata.js';

export const NOTICE_MS = { banner: 4800, reward: 2200, news: 3200, feed: 2600 };
const MOST = { banner: 1, reward: 1, news: 2, feed: 3 };

// A unit type's name as players know it, in capitals; never its type name with the underscores showing.
export function displayName(type, fallback = 'HOSTILE') {
  if (!type) return fallback;
  return (db.t(type.str?.('Text_ID')) || String(type.name || fallback).replace(/_/g, ' ')).toUpperCase();
}

// A countdown as the HUD writes it: whole seconds, rounded up ("1 SECOND", "12 SECONDS").
export function seconds(t) {
  const n = Math.max(0, Math.ceil(t - 1e-6));
  return `${n} SECOND${n === 1 ? '' : 'S'}`;
}

export class SfNotices {
  constructor(now = () => performance.now()) {
    this.now = now;
    this.lists = { banner: [], reward: [], news: [], feed: [] };
  }

  // Newest first; a place keeps only its newest few. `what`: { title, subtitle } for a banner, { text } elsewhere.
  show(place, what, ms = NOTICE_MS[place]) {
    const at = this.now();
    this.lists[place] = [{ ...what, at, until: at + ms }, ...this.lists[place]].slice(0, MOST[place]);
  }

  live(place) {
    const at = this.now();
    return (this.lists[place] = this.lists[place].filter(n => n.until > at));
  }
}
