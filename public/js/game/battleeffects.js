// What a mode's battles look like up close, from <Battle_Effects> in its XML: which of the mod's particle files and
// pictures take the place of the plain ones, and what is drawn besides. flighteffects.js draws them. Everything is off
// until the mode asks for it.
const words = text => (text || '').toUpperCase().split(/[\s,|]+/).filter(Boolean);
const number = (node, name, fallback, least = 0) => {
  const value = parseFloat(node.attrs[name]);
  return Number.isFinite(value) ? Math.max(least, value) : fallback;
};
const file = (node, name) => (node.attrs[name] || '').trim();
const isYes = (node, name) => /^(yes|true|1)$/i.test(node.attrs[name] || '');
// "0.65 1.35": from the first number to the second.
function range(node, name, fallback) {
  const parts = (node.attrs[name] || '').trim().split(/[\s,]+/).map(parseFloat);
  return parts.length === 2 && parts.every(part => part >= 0) && parts[0] <= parts[1] ? parts : fallback;
}

function color(node, name, fallback) {
  const parts = (node.attrs[name] || '').trim().split(/[\s,]+/).map(parseFloat);
  return parts.length === 3 && parts.every(Number.isFinite) ? parts : fallback;
}

// "-6.5 1 0, -3 0 0": the engines on the left and in the middle, each on the left with its match on the right.
const places = text =>
  (text || '')
    .split(',')
    .map(place => place.trim().split(/\s+/).map(Number))
    .filter(place => place.length === 3 && place.every(Number.isFinite))
    .flatMap(([x, y, z]) => (y ? [{ x, y, z }, { x, y: -y, z }] : [{ x, y, z }]));

const READERS = {
  // for ships and craft whose own data has no explosion
  Explosions: node => ({
    small: file(node, 'Small'),
    large: file(node, 'Large') || file(node, 'Small'),
    huge: file(node, 'Huge') || file(node, 'Large') || file(node, 'Small'),
    hugeFrom: number(node, 'Huge_From', Infinity)
  }),
  // where heavy shots land
  Strikes: node => ({
    hull: file(node, 'Hull'),
    shield: file(node, 'Shield'),
    shots: node.all('Strike').map(row => ({ words: words(row.attrs.Shots), size: number(row, 'Size', 1, 0.1) }))
  }),
  Shots: node => ({
    thinModels: number(node, 'Thin_Models', 0),
    shipSize: number(node, 'Ship_Size', 1, 0.1),
    colors: node.all('Shot').map(row => ({ words: words(row.attrs.Shots), color: color(row, 'Color', null) })).filter(row => row.color)
  }),
  Gun_Flash: node => ({ size: number(node, 'Size', 3) }),
  Damaged_Craft: node => ({
    smoke: file(node, 'Smoke'),
    smokeBelow: number(node, 'Smoke_Below', 0.5),
    fire: file(node, 'Fire'),
    fireBelow: number(node, 'Fire_Below', 0.25)
  }),
  Dust: node => ({ amount: Math.min(1000, number(node, 'Amount', 300)) }),
  Ion_Lightning: () => ({}),
  Engine_Glow: node => ({
    size: number(node, 'Size', 1),
    color: color(node, 'Color', [0.65, 0.9, 1]),
    craft: node.all('Craft').map(row => ({ words: words(row.attrs.Types), color: color(row, 'Color', null), engines: places(row.attrs.Engines) }))
  }),
  Missile_Glow: node => ({
    size: number(node, 'Size', 21),
    missile: color(node, 'Color', [1, 0.7, 0.35]),
    torpedo: color(node, 'Torpedo_Color', [0.45, 0.65, 1]),
    hidden: words(node.attrs.Hide_Models)
  }),
  Hyperspace_Streaks: node => ({ color: color(node, 'Color', [0.42, 0.5, 0.66]), stretch: isYes(node, 'Stretch') }),
  // bursts between ships near each other
  Flak: node => ({ file: file(node, 'File'), every: range(node, 'Every', [0.65, 1.35]).map(value => Math.max(0.1, value)), reach: range(node, 'Reach', [400, 3200]), size: range(node, 'Size', [16, 36]) }),
  // fires on ships that have been in the battle for long
  Hull_Fires: node => {
    const [least, most] = range(node, 'Worn', [0.1, 0.5]).map(value => Math.min(1, value));
    return {
      fire: file(node, 'Fire'), smoke: file(node, 'Smoke'), blast: file(node, 'Blast'), size: number(node, 'Size', 1, 0.1), least, most,
      after: range(node, 'After', [500, 1500]), wrecks: Math.min(1, number(node, 'Wrecks', 0.05)), fresh: Math.min(1, number(node, 'Fresh', 0.25))
    };
  }
};
export const EFFECT_KINDS = Object.keys(READERS);

export function readBattleEffects(node) {
  if (!node) return null;
  const effects = { picture: file(node, 'Picture') };
  for (const kind of EFFECT_KINDS) {
    const child = node.child(kind);
    if (child) effects[kind] = READERS[kind](child);
  }
  return effects;
}

// The first row whose words the name holds.
export const rowFor = (rows, name) => rows.find(row => row.words.some(word => name.includes(word)));

// What pilots and officers say, from <Voices>: rows for an occasion, the first that fits speaks. An occasion is one the
// game knows (OCCASIONS) or a name of the battle script's own (HUD.Speak).
export const OCCASIONS = ['Arrival', 'Lost', 'Kill', 'Tailed', 'Attack_Order', 'Cover_Order', 'Form_Up_Order', 'Free_Order'];
const names = text => (text || '').split(/[\s,]+/).filter(Boolean);
export function readVoices(node) {
  if (!node) return null;
  const officers = node.child('Officers');
  return {
    officers: words(officers?.attrs.Names),
    officerLines: names(officers?.attrs.Lines),
    speakers: new Map(node.all('Speaker').map(row => [(row.attrs.Craft || '').trim().toUpperCase(), (row.attrs.As || '').trim()])),
    lines: node.all('Voice').map(row => ({
      when: words(row.attrs.When),
      lines: names(row.attrs.Lines),
      officer: words(row.attrs.Officer),
      not: words(row.attrs.Not),
      volume: number(row, 'Volume', 100) / 100,
      after: number(row, 'After', 0),
      every: number(row, 'Every', 0)
    }))
  };
}

// Sounds of the mode's own for events the game or the mods beside it do not have, from <Stand_In_Sounds>.
export const readStandIns = node =>
  (node?.all('Sound') || [])
    .map(row => ({
      event: (row.attrs.Event || '').trim().toUpperCase(),
      files: (row.attrs.Files || '').trim(),
      volume: number(row, 'Volume', 80),
      distance: number(row, 'Distance', 400),
      most: number(row, 'Most', 3, 1)
    }))
    .filter(sound => sound.event && sound.files);
