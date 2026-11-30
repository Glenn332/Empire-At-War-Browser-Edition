// The game keeps one GlobalValue table for the whole campaign: what the galaxy's scripts set is there for a battle's
// scripts, and what a battle's scripts set is there for the galaxy's afterwards (Thrawn's Revenge's Katana Fleet battle
// hands the number of captured Katanas to the galaxy this way). Only plain values cross between the two.
const PLAIN_TYPES = ['string', 'number', 'boolean'];

export function plainGlobalValues(values) {
  const out = {};
  for (const [name, value] of values || []) if (PLAIN_TYPES.includes(typeof value)) out[name] = value;
  return out;
}

export function takeBattleGlobalValues(story, globalValues) {
  if (!story?.values || !globalValues) return;
  for (const [name, value] of Object.entries(globalValues)) if (PLAIN_TYPES.includes(typeof value)) story.values.set(name, value);
}
