// Standalone land skirmishes only. The host chooses the fleet once per match.
export const skySettings = [
  ['Fighters', 'Fighter squadrons', 3, 5],
  ['Bombers', 'Bomber squadrons', 0, 3],
  ['Frigates', 'Frigates and corvettes', 3, 4],
  ['Capitals', 'Capital ships', 1, 2]
].map(([name, label, initial, max]) => ({
  id: 'IDC_TWEAK_SKY_' + name.toUpperCase(),
  input: 'optSky' + name,
  flag: 'sky' + name,
  key: 'swr-sky-' + name.toLowerCase(),
  label, initial, min: 0, max, step: 1,
  show: value => value ? String(value) : 'Off'
}));

export function skyLimits(settings = globalThis) {
  const limits = {};
  for (const { flag, initial, max } of skySettings) {
    const value = settings[flag];
    limits[flag] = Number.isFinite(value) ? Math.min(max, Math.max(0, Math.round(value))) : initial;
  }
  return limits;
}
