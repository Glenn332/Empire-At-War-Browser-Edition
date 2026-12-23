// A planet's reveal flag: a story reveals planets one at a time (REVEAL_PLANET) or all at once (REVEAL_ALL_PLANETS).
// Where planets start hidden, the AI and the story only see the revealed ones as targets.
export const planetRevealed = p => !!p?.revealed || !!p?.storyRevealed;
export const planetCreditValue = p => p?.statCreditValue ?? p?.type.num('Planet_Credit_Value', 0) ?? 0;
export const planetPolitics = p => p?.statPolitical ?? p?.type.num('Political_Control', 0) ?? 0;
export const planetMaxStarbase = (p, fallback = 5) => p?.statMaxStarbase ?? p?.type.num('Max_Space_Base', fallback) ?? fallback;
// Per-planet ground structure slots; the engine zeroes this when the planet is destroyed, so its label shows no ground pips.
export const planetMaxGroundSlots = (p, fallback = 3) => p?.structureSlots ?? p?.type.num('Special_Structures_Land', fallback) ?? fallback;
