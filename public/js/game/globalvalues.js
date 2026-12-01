// The game keeps one GlobalValue table for the whole campaign: what the galaxy's scripts set is there for a battle's
// scripts, and what a battle's scripts set is there for the galaxy's afterwards (Thrawn's Revenge's Katana Fleet battle
// hands the number of captured Katanas to the galaxy this way). Numbers, text, true/false and tables of them cross
// between the two (Thrawn's Revenge keeps its list of locked planets there); game objects stay where they are.
const PLAIN_TYPES = ['string', 'number', 'boolean'];
const MAX_DEPTH = 8;

function plainValue(value, depth = 0) {
  if (PLAIN_TYPES.includes(typeof value)) return true;
  if (!value || typeof value !== 'object' || depth >= MAX_DEPTH) return false;
  if (Array.isArray(value)) return value.every(item => plainValue(item, depth + 1));
  if (Object.getPrototypeOf(value) !== Object.prototype || value.__wrap) return false;
  return Object.values(value).every(item => plainValue(item, depth + 1));
}

const copyOf = value => (value && typeof value === 'object' ? structuredClone(value) : value);

export function plainGlobalValues(values) {
  const out = {};
  for (const [name, value] of values || []) if (plainValue(value)) out[name] = copyOf(value);
  return out;
}

export function takeBattleGlobalValues(story, globalValues) {
  if (!story?.values || !globalValues) return;
  for (const [name, value] of Object.entries(globalValues)) if (plainValue(value)) story.values.set(name, copyOf(value));
}
