// Same-faction land matches on maps whose base areas are each made for one faction, as the Empire at War maps are. The
// original game does not offer such a match, so what is done here is our own addition: the side that takes over the
// other faction's area gets, on each of its pads, the pad of its own faction that builds the same kind of structure.
import { db } from '../gamedata.js';
import { buildsFor } from './land.js';

const SAME_NAME = 2,
  SAME_ROLE = 1;
const sameTags = ['CategoryMask', 'Property_Flags', 'Behavior', 'LandBehavior'];
const isPad = type => [...type.list('Behavior'), ...type.list('LandBehavior')].some(behavior => behavior.toUpperCase() === 'TACTICAL_BUILD_OBJECTS');
const structureOf = option => db.type(option.str('Tactical_Buildable_Constructed')) || option;
const sameWords = (first, second, tag) => {
  const words = type => [...new Set(type.list(tag).map(word => word.toUpperCase()))].sort().join();
  return words(first) === words(second);
};

// How alike two structures are: the same name in the game's text, else the same categories, properties and behaviours.
export function structureMatch(first, second) {
  const name = first.str('Text_ID').trim().toUpperCase();
  if (name && name === second.str('Text_ID').trim().toUpperCase()) return SAME_NAME;
  return sameTags.every(tag => sameWords(first, second, tag)) ? SAME_ROLE : 0;
}

// How alike two pads are by what they build; 0 unless every structure of one has a partner among the other's.
function offerMatch(first, second) {
  if (first.length !== second.length) return 0;
  const left = new Set(second);
  let total = 0;
  for (const structure of first) {
    let best = null,
      bestMatch = 0;
    for (const other of left) {
      const match = structureMatch(structure, other);
      if (match > bestMatch) [best, bestMatch] = [other, match];
    }
    if (!best) return 0;
    left.delete(best);
    total += bestMatch;
  }
  return total;
}

// The number of tags two types give the same value, to choose between pads that build the same (a large shield
// generator and a small one have the same name, but not the same model, price or strength).
export function sharedTags(first, second) {
  const tags = new Set();
  for (let type = first; type; type = type.parent) for (const tag of type.props.keys()) tags.add(tag);
  return [...tags].filter(tag => first.str(tag).toUpperCase() === second.str(tag).toUpperCase()).length;
}

const offerOf = (pad, faction) => buildsFor(pad, faction).map(structureOf);
// A pad with the one building it is made for counts that building and its price too.
const padLikeness = (first, firstFaction, second, secondFaction) => {
  const [option, ...others] = buildsFor(first, firstFaction),
    [otherOption] = buildsFor(second, secondFaction),
    pads = sharedTags(first, second);
  return others.length ? pads : pads + sharedTags(option, otherOption) + sharedTags(structureOf(option), structureOf(otherOption));
};

// Finds the pads of one faction that stand for another faction's. Returns a function from a pad to its counterpart, or
// null for a pad that has none: nothing alike, several different ones equally alike, or one that is closer to another
// pad (the Empire's advanced vehicle factory is no Rebel barracks, which has a barracks as its counterpart).
export function padCounterparts(fromFaction, toFaction) {
  const pads = [...db.types.values()].filter(isPad);
  const offers = (faction, other) =>
    pads.filter(pad => !buildsFor(pad, other).length).map(pad => ({ pad, offer: offerOf(pad, faction) })).filter(entry => entry.offer.length);
  const sources = offers(fromFaction, toFaction),
    candidates = offers(toFaction, fromFaction),
    found = new Map();
  const find = pad => {
    const offer = offerOf(pad, fromFaction);
    let best = [],
      bestMatch = 1e-9;
    for (const candidate of candidates) {
      const match = offerMatch(offer, candidate.offer);
      if (match > bestMatch) [best, bestMatch] = [[], match];
      if (match === bestMatch) best.push(candidate);
    }
    best = best.filter(candidate => sources.every(source => offerMatch(source.offer, candidate.offer) <= bestMatch));
    if (!best.length) return null;
    const alike = best.map(candidate => padLikeness(pad, fromFaction, candidate.pad, toFaction)),
      most = Math.max(...alike);
    best = best.filter((candidate, index) => alike[index] === most);
    const builds = candidate => candidate.offer.map(structure => structure.name).sort().join();
    return best.every(candidate => builds(candidate) === builds(best[0])) ? best[0].pad : null;
  };
  return pad => {
    if (!found.has(pad)) found.set(pad, find(pad));
    return found.get(pad);
  };
}
