// What a mode's battles look like up close, from <Battle_Effects> in its XML: which of the mod's particle files and
// pictures take the place of the plain ones, and what is drawn besides. flighteffects.js draws them. Everything is off
// until the mode asks for it.
import { color, file, number, rowFor, scopeOf, words } from './effectrows.js';
import { readShots } from './shotreader.js';

export { rowFor };
const isYes = (node, name) => /^(yes|true|1)$/i.test(node.attrs[name] || '');
const FARTHEST = 1e5; // no number of a range is larger
// "0.65 1.35": from the first number to the second.
function range(node, name, fallback) {
  const parts = (node.attrs[name] || '').trim().split(/[\s,]+/).map(parseFloat);
  const isRange = parts.length === 2 && parts.every(part => Number.isFinite(part) && part >= 0) && parts[0] <= parts[1];
  return isRange ? parts.map(part => Math.min(FARTHEST, part)) : fallback;
}

// "-6.5 1 0, -3 0 0": the engines on the left and in the middle, each on the left with its match on the right. A fourth and a
// fifth number are how wide and how tall a nozzle is.
const places = text =>
  (text || '')
    .split(',')
    .map(place => place.trim().split(/\s+/).map(Number))
    .filter(place => place.length >= 3 && place.length <= 5 && place.every(Number.isFinite))
    .flatMap(([x, y, z, wide, tall = wide]) => {
      const size = wide > 0 && tall > 0 ? { wide: wide / 2, tall: tall / 2 } : {};
      return y
        ? [
            { x, y, z, ...size },
            { x, y: -y, z, ...size }
          ]
        : [{ x, y, z, ...size }];
    });

// A colour no darker than black and no brighter than BRIGHTEST times white, so that a slip in a row does not fill the screen.
const BRIGHTEST = 4;
const tint = (node, name, fallback) => color(node, name, fallback)?.map(value => Math.min(BRIGHTEST, Math.max(0, value))) ?? null;

const LONGEST = 40; // widths of the nozzle
// How engines burn, in widths of the nozzle. What a row leaves out is as in `usual`.
const flames = (node, usual) => ({
  color: tint(node, 'Color', usual.color),
  length: Math.min(LONGEST, number(node, 'Length', usual.length)),
  boost: Math.min(LONGEST, number(node, 'Boost_Length', usual.boost)),
  glow: Math.min(LONGEST, number(node, 'Glow', usual.glow)),
  boostGlow: Math.min(LONGEST, number(node, 'Boost_Glow', usual.boostGlow)),
  idle: Math.min(1, number(node, 'Idle', usual.idle)),
  fire: file(node, 'Fire') || usual.fire
});

const cooled = hot => hot.map(value => 0.6 * Math.min(1, value) ** 3);
// How a craft goes. What a row leaves out is as in `usual`; what a fire cools to goes with its color.
function blast(node, usual) {
  const hot = tint(node, 'Color', usual.color);
  return {
    color: hot,
    cool: tint(node, 'Cool_Color', cooled(hot)),
    smoke: tint(node, 'Smoke_Color', usual.smoke),
    sparks: Math.min(60, Math.round(number(node, 'Sparks', usual.sparks))),
    arcs: tint(node, 'Arc_Color', usual.arcs),
    seconds: Math.min(10, number(node, 'Seconds', usual.seconds, 0.5)),
    blasts: Math.min(6, Math.round(number(node, 'Blasts', usual.blasts)))
  };
}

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
    // one no larger than this keeps the look of the game
    above: number(node, 'Above', 0),
    shipsOnly: isYes(node, 'Ships_Only'),
    shots: node.all('Strike').map(row => ({ ...scopeOf(row, 'Shots'), size: number(row, 'Size', 1, 0.1) }))
  }),
  // a scorch where such a shot strikes the hull of a ship (hullmarks.js)
  Hull_Marks: node => ({
    rows: node.all('Hull_Mark').map(row => ({
      ...scopeOf(row, 'Shots'),
      size: Math.min(1000, number(row, 'Size', 40, 1)),
      color: tint(row, 'Color', [1, 0.62, 0.25]),
      seconds: Math.min(600, number(row, 'Seconds', 45, 1))
    }))
  }),
  Shots: readShots,
  // the effects on the models of ships and craft, larger or smaller than they are
  Effect_Sizes: node => node.all('Effect').map(row => ({ ...scopeOf(row, 'Files'), size: number(row, 'Size', 1) })),
  // how much of the light on their hull craft give back
  Hull_Tones: node =>
    node.all('Craft').map(row => {
      const tone = number(row, 'Tone', 1);
      return { ...scopeOf(row, 'Models'), tone, fill: number(row, 'Fill', tone), glow: number(row, 'Glow', 1) };
    }),
  Gun_Flash: node => ({ size: number(node, 'Size', 3) }),
  Damaged_Craft: node => ({
    smoke: file(node, 'Smoke'),
    smokeBelow: number(node, 'Smoke_Below', 0.5),
    fire: file(node, 'Fire'),
    fireBelow: number(node, 'Fire_Below', 0.25)
  }),
  // the hull of a craft goes to pieces as it is destroyed (brokencraft.js)
  Broken_Craft: node => ({
    pieces: Math.round(Math.min(8, number(node, 'Pieces', 4, 2))),
    seconds: Math.min(20, number(node, 'Seconds', 4, 0.5)),
    fire: file(node, 'Fire'),
    wings: isYes(node, 'Wings')
  }),
  // a flash, fire, smoke and sparks where a craft is destroyed (craftblasts.js)
  Craft_Blasts: node => {
    const usual = blast(node, { color: [1, 0.62, 0.24], smoke: [0.17, 0.155, 0.145], sparks: 16, arcs: null, seconds: 2.6, blasts: 0 });
    return { usual, craft: node.all('Craft').map(row => ({ ...scopeOf(row, 'Types'), ...blast(row, usual) })) };
  },
  Dust: node => ({ amount: Math.min(1000, number(node, 'Amount', 300)) }),
  Ion_Lightning: () => ({}),
  // off the wing tips over land (wingvapor.js)
  Wing_Vapor: node => ({ seconds: Math.min(5, number(node, 'Seconds', 0.7, 0.1)), color: tint(node, 'Color', [1, 1, 1]) }),
  Engine_Glow: node => ({
    size: number(node, 'Size', 1),
    color: color(node, 'Color', [0.65, 0.9, 1]),
    craft: node.all('Craft').map(row => ({ ...scopeOf(row, 'Types'), color: color(row, 'Color', null), engines: places(row.attrs.Engines) }))
  }),
  // light, glow and flame at the engines of all craft and ships (engineflames.js)
  Engine_Flames: node => {
    const usual = flames(node, { color: [0.55, 0.8, 1], length: 1, boost: 2.5, glow: 1.6, boostGlow: 0.4, idle: 0.36, fire: '' });
    return {
      usual,
      craft: node.all('Craft').map(row => ({ ...scopeOf(row, 'Types'), ...flames(row, usual), engines: places(row.attrs.Engines) }))
    };
  },
  Missile_Glow: node => ({
    size: number(node, 'Size', 21),
    missile: color(node, 'Color', [1, 0.7, 0.35]),
    torpedo: color(node, 'Torpedo_Color', [0.45, 0.65, 1]),
    hidden: words(node.attrs.Hide_Models)
  }),
  Hyperspace_Streaks: node => ({ color: color(node, 'Color', [0.42, 0.5, 0.66]), stretch: isYes(node, 'Stretch'), burnUp: /^whole$/i.test(file(node, 'Burn_Up')) ? 'Whole' : number(node, 'Burn_Up', 1.5, 0.1) }),
  // sides whose ships come and go through a portal in place of a jump (portalrules.js)
  Portals: node =>
    node.all('Portal').map(row => {
      const rim = tint(row, 'Color', [0.3, 0.78, 1]),
        darker = rim.map(value => 0.2 * value * value);
      return {
        ...scopeOf(row, 'Factions'),
        color: rim,
        rim: Math.min(0.5, number(row, 'Rim', 0.1, 0.02)),
        deep: tint(row, 'Deep_Color', darker)
      };
    }),
  // bursts between ships near each other, and beside craft that fly at one
  Flak: node => {
    const size = range(node, 'Size', [16, 36]);
    return {
      file: file(node, 'File'),
      every: range(node, 'Every', [0.65, 1.35]).map(value => Math.max(0.1, value)),
      reach: range(node, 'Reach', [400, 3200]),
      size,
      atCraft: range(node, 'At_Craft', null),
      beside: range(node, 'Beside', [110, 300]),
      craftSize: range(node, 'Craft_Size', size)
    };
  },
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

// Sounds of the mode's own for events the game or the mods beside it do not have, from <Stand_In_Sounds>: recordings, or
// another event that is heard in place of it (standinsounds.js).
export const readStandIns = node =>
  (node?.all('Sound') || [])
    .map(row => ({
      events: names(row.attrs.Event).map(name => name.toUpperCase()),
      files: (row.attrs.Files || '').trim(),
      as: file(row, 'As'),
      replace: isYes(row, 'Replace'),
      markers: names(row.attrs.Game),
      volume: number(row, 'Volume', 80),
      distance: number(row, 'Distance', 400),
      most: number(row, 'Most', 3, 1)
    }))
    .filter(sound => sound.events.length && (sound.files || sound.as));

// How guns, jumps and the end of a battle sound, from <Battle_Sounds> (battlesounds.js). Each part is off until the mode
// asks for it.
const SOUND_READERS = {
  Guns: node => ({
    noVoices: isYes(node, 'No_Voices'),
    fillMissing: isYes(node, 'Fill_Missing'),
    leastDistance: number(node, 'Least_Distance', 0),
    ion: file(node, 'Ion'),
    torpedo: file(node, 'Torpedo'),
    missile: file(node, 'Missile'),
    helpers: words(node.attrs.Helpers),
    shipShots: names(node.attrs.Ship_Shots || '*'),
    rows: node.all('Gun').map(row => ({ words: words(row.attrs.Shots), sound: file(row, 'Sound'), markers: names(row.attrs.Game) }))
  }),
  Ship_Pitch: node => ({ length: number(node, 'Length', 240, 1), change: number(node, 'Change', 0.09), range: range(node, 'Range', [0.7, 1.12]), events: names(node.attrs.Events) }),
  Jumps: node => ({ length: number(node, 'Length', 22, 1), deeper: number(node, 'Deeper', 0.06), farther: number(node, 'Farther', 0.25), farthest: number(node, 'Farthest', 6, 1), leaving: file(node, 'Leaving') }),
  End_Lines: node => ({
    matchResult: isYes(node, 'Match_Result'),
    rows: node.all('End_Line').map(row => ({ factions: words(row.attrs.Factions), won: file(row, 'Won'), lost: file(row, 'Lost'), markers: names(row.attrs.Game) }))
  })
};

// What the pilot hears of the heat of their own guns.
const readHeatSounds = node =>
  node.all('Heat_Sound').map(row => ({ when: words(row.attrs.When), sounds: names(row.attrs.Sound), volume: number(row, 'Volume', 100) / 100, every: number(row, 'Every', 0) }));

// What is heard of a craft or ship that is lost, by what it met and by its type (deathsounds.js).
const readDeathSounds = node =>
  node.all('Unit_Death').map(row => ({
    on: words(row.attrs.On),
    types: names(row.attrs.Types),
    events: names(row.attrs.Event),
    volume: number(row, 'Volume', 100) / 100,
    markers: names(row.attrs.Game)
  }));

// What the pilot hears when the own shots hit something (hittones.js).
const WAVES = ['sine', 'triangle', 'square', 'sawtooth', 'noise'];
const readHitSounds = node =>
  node.all('Hit_Sound').map(row => ({
    when: words(row.attrs.When),
    every: number(row, 'Every', 0),
    within: number(row, 'Within', 0),
    softer: Math.min(1, number(row, 'Softer', 1)),
    softest: Math.min(1, number(row, 'Softest', 0)),
    drift: Math.min(0.5, number(row, 'Drift', 0)),
    tones: row.all('Tone').map(tone => {
      const from = number(tone, 'From', 1000, 20);
      return {
        wave: WAVES.find(wave => wave === (tone.attrs.Wave || '').trim().toLowerCase()) || 'sine',
        from,
        to: number(tone, 'To', from, 20),
        after: Math.min(5, number(tone, 'After', 0)),
        time: Math.min(5, number(tone, 'Time', 0.05, 0.01)),
        volume: Math.min(100, number(tone, 'Volume', 10)) / 100
      };
    })
  }));

export function readBattleSounds(node) {
  if (!node) return null;
  const read = kind => (node.child(kind) ? SOUND_READERS[kind](node.child(kind)) : null);
  return {
    heights: isYes(node, 'Heights'),
    guns: read('Guns'),
    shipPitch: read('Ship_Pitch'),
    jumps: read('Jumps'),
    ends: read('End_Lines'),
    heat: readHeatSounds(node),
    hits: readHitSounds(node),
    deaths: readDeathSounds(node)
  };
}
