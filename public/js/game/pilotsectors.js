// Parts of the battle for pairs of computer pilots (Control.Set_Sectors): each pair keeps to one of the places the script
// named and fights what comes near it, so a big dogfight stays spread over the whole field. A pair whose fight carries it
// away takes the part it is in, and a part left with too few gets a pair that has nothing to do.
import { canFight, distance } from './pilotsenses.js';

const EVERY = 1; // seconds between two looks
const FOLLOW = 0.6; // a pair in a fight takes another part this share of the reach away from its own
const NEARER = 0.8; // when that one is so much nearer
const SETTLE = 20; // seconds a pair keeps the part it was given
const FOES_WITHIN = 2.5; // how far from its part a pair looks for an enemy, times the reach
const SHARE_OUT = 1500; // how much farther an enemy counts as for each pair that is after it already

const nearestOf = (places, craft, open = () => true) => {
  let best = -1,
    least = Infinity;
  places.forEach((place, index) => {
    const far = open(index) ? distance(place, craft) : Infinity;
    if (far < least) {
      best = index;
      least = far;
    }
  });
  return best;
};

export class PilotSectors {
  constructor(pilots) {
    this.pilots = pilots;
    this.at = -Infinity;
    this.pairOf = new WeakMap(); // by the crew, two of them for each pair
  }

  // The part a craft keeps to as { place, reach, foe }; null for one that is free to go anywhere or has other orders.
  of(craft) {
    const pair = this.pairFor(craft);
    return pair && pair.seen === this.at ? pair : null;
  }

  pairFor(craft) {
    const crew = this.pilots.crews.of(craft);
    return this.pairOf.get(crew)?.[crew.indexOf(craft) >> 1];
  }

  update() {
    const { world } = this.pilots,
      { sectors } = world.controlRules || {};
    if (!sectors?.size || world.time < this.at + EVERY) return;
    this.at = world.time;
    const teams = new Map(),
      craft = world.units.filter(each => each.isFighter && !each.dead && !each.hyper && each.player.id >= 0);
    for (const each of craft) {
      const sector = sectors.get(each.player.id);
      if (!sector || !this.isFree(each)) continue;
      if (!teams.has(each.player.team)) teams.set(each.player.team, { sector, pairs: new Set() });
      teams.get(each.player.team).pairs.add(this.enlist(each));
    }
    for (const [team, { sector, pairs }] of teams) {
      this.spread([...pairs], sector);
      this.chooseFoes([...pairs], sector, craft.filter(each => each.player.team !== team && !each.squad?.isBomber));
    }
  }

  // Bombers, the wingmen of people and craft on an order of the script have no part.
  isFree(craft) {
    const { squad } = craft,
      lead = squad?.wingLead || squad,
      order = lead?.order;
    if (craft.pilot || squad?.isBomber || lead?.pilot || !this.pilots.flies(craft)) return false;
    return !order || (order.kind !== 'attackmove' && order.kind !== 'move' && !(order.kind === 'attack' && order.target && !order.target.dead));
  }

  enlist(craft) {
    const crew = this.pilots.crews.of(craft),
      number = crew.indexOf(craft) >> 1;
    if (!this.pairOf.has(crew)) this.pairOf.set(crew, []);
    const pair = (this.pairOf.get(crew)[number] ||= { index: -1, moved: -Infinity, head: craft, place: null, reach: 0, foe: null, seen: 0, busy: false });
    if (pair.seen !== this.at) {
      pair.head = craft;
      pair.busy = false;
      pair.seen = this.at;
    }
    pair.busy ||= this.pilots.isBusy(craft);
    return pair;
  }

  spread(pairs, { places, reach }) {
    const count = places.map(() => 0),
      most = Math.max(1, Math.ceil(pairs.length / places.length)),
      least = Math.floor(pairs.length / places.length);
    const give = (pair, index) => {
      if (pair.index >= 0) count[pair.index]--;
      count[index]++;
      pair.index = index;
      pair.moved = this.at;
    };
    for (const pair of pairs)
      if (pair.index >= places.length) pair.index = -1;
      else if (pair.index >= 0) count[pair.index]++;
    for (const pair of pairs) if (pair.index < 0) give(pair, nearestOf(places, pair.head, index => count[index] < most));
    for (const pair of pairs) {
      const far = distance(places[pair.index], pair.head);
      if (far < reach * (pair.busy ? FOLLOW : 1)) continue;
      const other = nearestOf(places, pair.head, index => pair.busy || index === pair.index || count[index] < most);
      if (other !== pair.index && distance(places[other], pair.head) < far * NEARER) give(pair, other);
    }
    places.forEach((place, index) => {
      if (count[index] >= least && count[index] > 0) return;
      const spare = pairs.filter(pair => !pair.busy && count[pair.index] >= count[index] + 2 && count[pair.index] > least && this.at - pair.moved >= SETTLE);
      if (!spare.length) return;
      const pair = spare.reduce((best, each) => (distance(each.head, place) < distance(best.head, place) ? each : best));
      give(pair, index);
      pair.foe = null;
    });
    for (const pair of pairs) {
      pair.place = places[pair.index];
      pair.reach = reach;
    }
  }

  chooseFoes(pairs, { reach }, enemies) {
    const taken = new Map(),
      within = reach * FOES_WITHIN,
      note = foe => foe && taken.set(foe, (taken.get(foe) || 0) + 1);
    for (const pair of pairs) {
      if (!canFight(pair.head, pair.foe) || (!pair.busy && distance(pair.foe, pair.place) > within)) pair.foe = null;
      note(pair.foe);
    }
    for (const pair of pairs) {
      if (pair.foe) continue;
      let least = Infinity;
      for (const enemy of enemies) {
        if (distance(enemy, pair.place) > within || !canFight(pair.head, enemy)) continue;
        const far = distance(pair.head, enemy) + (taken.get(enemy) || 0) * SHARE_OUT;
        if (far < least) {
          least = far;
          pair.foe = enemy;
        }
      }
      note(pair.foe);
    }
  }
}
