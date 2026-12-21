import { modelSettled } from '../model.js';

export const ATTRACT_PRELOAD_BYTES = 256 * 1048576;

export function preloadBudget({ capMB = 0, net = false, attract = false, benchmark = false } = {}) {
  if (capMB > 0 && !net) return capMB * 1048576;
  if (net || benchmark) return Infinity;
  if (attract) return ATTRACT_PRELOAD_BYTES;
  return 0;
}

export function ensureArtState(artState, type, { factions, modelsForType, settled = modelSettled }) {
  if (!artState || !type) return null;
  const st = artState.get(type);
  if (st !== undefined) return st;
  const names = modelsForType(type, factions, new Set(), new Set(), []);
  const next = [...names].every(n => !n || settled(n)) ? 'here' : 'later';
  artState.set(type, next);
  return next;
}

export function restoreEntityTypes(restore) {
  const b = restore?.battle;
  if (!b) return [];
  const names = new Set();
  const add = n => {
    if (n) names.add(n);
  };
  const addQueues = list => {
    for (const [, items] of list || []) for (const it of items || []) add(it?.type);
  };
  for (const e of b.entities || []) {
    add(e?.type);
    add(e?.con?.result);
    addQueues(e?.q);
  }
  for (const o of Object.values(b.map || {})) addQueues(o?.q);
  for (const r of b.respawns || []) add(r?.type);
  for (const p of b.players || []) for (const n of p?.reinforcements || []) add(n);
  for (const c of b.carried || []) add(c?.type);
  return [...names];
}
