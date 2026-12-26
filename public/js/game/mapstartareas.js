// Space skirmishes on maps that place each faction's base themselves, when a side has no base of its own there: another
// side plays the same faction, or the map has nothing for its faction. The original game does not offer such a match, so
// this is our own addition, like the second land base (landpads.js): the side takes over a start area nobody uses, and
// each base object there becomes the one of its own faction that does the same job.
import { db, skirmishStation } from '../gamedata.js';
import { structureMatch, sharedTags } from './landpads.js';
import { isSquadronType, spaceVictoryRelevant } from './sim.js';
import { playable, playersForOwner, startsByOwner } from './mapowners.js';

const START_MARKER = /^PLAYER_\d+_SPAWN_POINT_MARKER$/i;
const upper = text =>
  String(text || '')
    .trim()
    .toUpperCase();
const isMarker = type => type.behaviors().has('MARKER') || type.bool('Is_Marker');
const isStarBase = type => type.behaviors().has('DUMMY_STAR_BASE') && spaceVictoryRelevant(type);
const canMove = type => isSquadronType(type) || [...type.behaviors()].some(behavior => behavior.includes('LOCOMOTOR'));
const belongsTo = (type, faction) => type.list('Affiliation').some(name => upper(name) === upper(faction));
const levelOf = type => type.num('Base_Level', 0);

// The type most like another one: first by what it is, then by how much of the data agrees.
function mostAlike(type, choices) {
  let best = null,
    most = [0, 0];
  for (const choice of choices) {
    const alike = [structureMatch(type, choice), sharedTags(type, choice)];
    if (!best || alike[0] > most[0] || (alike[0] === most[0] && alike[1] > most[1])) [best, most] = [choice, alike];
  }
  return best;
}

// The same star base at another level, or as near to it as its upgrades go.
function atLevel(type, level) {
  const seen = new Set();
  while (type && levelOf(type) !== level && !seen.has(type)) {
    seen.add(type);
    const next =
      levelOf(type) < level
        ? db.type(type.str('Next_Level_Base').trim())
        : mostAlike(
            type,
            [...db.types.values()].filter(other => upper(other.str('Next_Level_Base')) === upper(type.name))
          );
    if (!next) break;
    type = next;
  }
  return type;
}

export class StartAreas {
  // setup is the battle's own: every computer in a multiplayer battle and a loaded save come to the same result.
  constructor(map, setup) {
    this.factions = [...db.factions.values()];
    this.areas = new Map(); // by the number of the faction in the map: what it gives that faction
    this.owners = new Map(); // the side that has the start area of a faction it plays
    this.takenOver = new Map(); // the side that took over the start area of another faction
    this.types = new Map();
    this.sides = (setup.teamFactions || []).map(faction => ({ faction, has: new Set() }));
    this.players = (setup.players || []).map(player => ({
      side: player.team,
      faction: upper(player.faction || setup.teamFactions?.[player.team])
    }));
    for (const { side, faction } of this.players) this.sides[side]?.has.add(faction);
    // A battle saved before sides could take over a start area continues without it.
    if (startsByOwner(map, setup) && (!setup.restore || setup.restore.battle?.sharedStarts)) this.divide(map);
  }

  factionOf(owner) {
    return upper(this.factions[owner].name);
  }

  divide(map) {
    for (const object of map.objects) {
      const faction = this.factions[object.owner];
      if (!faction || !playable(faction)) continue;
      let area = this.areas.get(object.owner);
      if (!area) this.areas.set(object.owner, (area = { bases: [], types: new Set(), marked: false }));
      if (START_MARKER.test(object.type.name)) area.marked = true;
      else if (!isMarker(object.type)) area.types.add(object.type);
      if (isStarBase(object.type)) area.bases.push(object);
    }
    const usable = [...this.areas].filter(([, area]) => area.marked || area.bases.length).map(([owner]) => owner),
      present = new Set(this.players.map(player => player.faction)),
      waiting = [];
    // Each side first gets one area of a faction it plays, the side with the fewest to choose from before the others.
    const wishes = this.sides
      .map(({ has }, side) => ({ side, own: [...has].flatMap(faction => usable.filter(owner => this.factionOf(owner) === faction)) }))
      .filter(({ side }) => this.sides[side].has.size)
      .sort((first, second) => first.own.length - second.own.length || first.side - second.side);
    for (const { side, own } of wishes) {
      const free = own.find(owner => !this.owners.has(owner));
      if (free === undefined) waiting.push(side);
      else this.owners.set(free, side);
    }
    // Then a side without one takes over a free area, one whose faction nobody plays if there is any. Where no side has a
    // base and there are too few for all, nobody gets one.
    const freeBases = [...this.areas].filter(([owner, area]) => area.bases.length && !this.owners.has(owner)).length,
      based = [...this.owners.keys()].some(owner => this.areas.get(owner).bases.length);
    if (!based && freeBases < waiting.length) waiting.length = 0;
    for (const side of waiting.sort((first, second) => first - second)) {
      const free = [...this.areas].filter(([owner, area]) => area.bases.length && !this.owners.has(owner) && !this.takenOver.has(owner)),
        unplayed = free.filter(([owner]) => !present.has(this.factionOf(owner)));
      if (!free.length) break;
      this.takenOver.set(this.farthest(unplayed.length ? unplayed : free), side);
    }
    // What is left goes to the first player of its faction, as in the original game.
    const firstSide = owner => this.players.find(player => player.faction === this.factionOf(owner))?.side;
    for (const owner of usable)
      if (!this.owners.has(owner) && !this.takenOver.has(owner) && firstSide(owner) !== undefined) this.owners.set(owner, firstSide(owner));
    this.shared = this.takenOver.size > 0 || [...this.owners].some(([owner, side]) => firstSide(owner) !== side);
  }

  // The free start area farthest from the ones in use, so that nobody starts beside an enemy when there is a choice.
  farthest(free) {
    const used = [...this.owners.keys(), ...this.takenOver.keys()].map(owner => this.areas.get(owner).bases[0]).filter(Boolean);
    let best = null,
      most = -1;
    for (const [owner, { bases }] of free) {
      const distance = Math.min(...used.map(base => Math.hypot(base.pos[0] - bases[0].pos[0], base.pos[1] - bases[0].pos[1])), 1e9);
      if (distance > most) [best, most] = [owner, distance];
    }
    return best;
  }

  // What an object of the map becomes: itself, in an area that was taken over the counterpart of the side's faction, or
  // null when it has none (the parked fighters of a shipyard, the other faction's ships).
  typeFor(object) {
    const side = this.takenOver.get(object.owner);
    if (side === undefined || isMarker(object.type)) return object.type;
    const key = object.owner + ' ' + object.type.name;
    if (!this.types.has(key))
      this.types.set(key, this.counterpart(object.type, this.factions[object.owner].name, this.sides[side].faction));
    return this.types.get(key);
  }

  counterpart(type, from, to) {
    if (belongsTo(type, to)) return type;
    if (canMove(type)) return null;
    if (!belongsTo(type, from)) return type;
    const own = this.areas.get(this.factions.findIndex(faction => upper(faction.name) === upper(to)))?.types || [],
      mine = [...own].filter(choice => belongsTo(choice, to));
    if (isStarBase(type)) return atLevel(mostAlike(type, mine.filter(isStarBase)) || skirmishStation(to), levelOf(type));
    return mostAlike(
      type,
      mine.filter(choice => !isStarBase(choice) && !canMove(choice) && structureMatch(type, choice))
    );
  }

  // The players an object of the map can go to (mapowners.js): in a shared out battle those of the side that has the
  // area. A side that got no area at all still starts at the markers of its faction.
  playersFor(object, world) {
    const faction = this.factions[object.owner],
      taken = this.takenOver.get(object.owner);
    if (taken !== undefined) {
      const players = world.players.filter(player => player.id >= 0 && player.team === world.teams[taken]),
        main = upper(this.sides[taken].faction);
      if (this.typeFor(object))
        return [
          ...players.filter(player => upper(player.factionName) === main),
          ...players.filter(player => upper(player.factionName) !== main)
        ];
      return playersForOwner(faction, object.type, []);
    }
    const side = this.owners.get(object.owner);
    if (!this.shared || side === undefined) return playersForOwner(faction, object.type, world.players);
    const settled = new Set(
      [...this.owners.values(), ...this.takenOver.values()].filter(other => other !== side).map(other => world.teams[other])
    );
    return playersForOwner(
      faction,
      object.type,
      world.players.filter(player => !settled.has(player.team))
    );
  }
}
