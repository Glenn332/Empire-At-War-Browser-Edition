// The pilot's own settings for the Starfighter modes that are not controls, kept in this browser (Tweaks: sftweaks.js).
// `minimap`: the battle's map in the corner while flying, 1 or 0. `hitSound`: how loud the tick of a hit on an enemy
// and the thump of a kill are, 0 (off) to 1. Hardcore has neither (sfhardcore.js).
export const SF_PREFS = { minimap: 1, hitSound: 0.5 };
const KEY = { minimap: 'sbf.minimap', hitSound: 'sbf.hitSound' };
const within = v => Math.max(0, Math.min(1, v));

try {
  if (typeof localStorage !== 'undefined')
    for (const k of Object.keys(SF_PREFS)) {
      const v = localStorage.getItem(KEY[k]);
      if (v !== null && v !== '' && Number.isFinite(+v)) SF_PREFS[k] = within(+v);
    }
} catch {}

export function setSfPref(name, v) {
  SF_PREFS[name] = within(+v || 0);
  try {
    localStorage.setItem(KEY[name], String(SF_PREFS[name]));
  } catch {}
  return SF_PREFS[name];
}
