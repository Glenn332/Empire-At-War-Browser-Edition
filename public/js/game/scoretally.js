// Who did what in a battle fought from the cockpit, for the scoreboard of a mode's own (scorescreen.js): people, and the
// computer pilots of each side. Craft are lost all the time, so a computer pilot is a place on the board with a name:
// a craft that scores or is lost without one takes a place nobody flies for now, or one with the fewest craft, and gives
// it back when it is lost. Only where the battle runs; the pages of the other players get the finished rows.
import { simRandom } from './simrandom.js';

const PLACES = 16; // computer pilots of a side when the script names none (Control.Set_Pilot_Names)

const newRecord = () => ({ kills: 0, assists: 0, deaths: 0, hardpoints: 0, score: 0, at: 0, spent: 0, dealt: 0 });

// Highest score first, then more kills, more assists and fewer deaths, then whoever got there first, then people.
export function rankRows(rows) {
  return rows.sort((a, b) =>
    b.score - a.score || b.kills - a.kills || b.assists - a.assists || a.deaths - b.deaths || a.at - b.at || (b.peer >= 0) - (a.peer >= 0) || a.order - b.order);
}

export class ScoreTally {
  constructor(shooter) {
    this.shooter = shooter;
    // the records of the other players by the number of their page, and those of the computer pilots by team
    this.people = new Map();
    this.places = new Map();
    this.placeOf = new WeakMap();
    this.hits = new WeakMap();
  }

  namesOf(team) {
    const { pilotNames } = this.shooter.controlRules;
    return team.players.map(player => pilotNames.get(player.id)).find(Boolean) || [];
  }

  placesOf(team) {
    let places = this.places.get(team);
    if (!places) this.places.set(team, (places = []));
    const wanted = this.namesOf(team).length || PLACES;
    while (places.length < wanted) places.push({ ...newRecord(), name: '', crafts: 0 });
    return places;
  }

  // The record of whoever flies this craft; null when nobody on the board does.
  recordOf(craft) {
    if (!craft?.player || craft.player.id < 0) return null;
    if (craft === this.shooter.me) return this.personal(0);
    if (craft.pilot?.isRemote) return this.personal(craft.pilot.peer);
    return craft.isFighter ? this.placeOf.get(this.keyOf(craft)) || null : null;
  }

  get bySquadron() {
    return !!this.shooter.controlRules.values.Squadron_Pilots;
  }

  // Whom a place on the board stands for: a craft, or everybody who came with it.
  keyOf(craft) {
    return this.bySquadron ? this.shooter.crews.of(craft) : craft;
  }

  // The same, with a place for a computer pilot that has none.
  recordFor(craft) {
    const record = this.recordOf(craft);
    if (record || !craft?.isFighter || !craft.player || craft.player.id < 0 || this.shooter.controlRules.unlisted.has(craft)) return record;
    const places = this.placesOf(craft.player.team),
      fewest = Math.min(...places.map(place => place.crafts)),
      open = places.filter(place => place.crafts === fewest),
      place = open[this.bySquadron ? 0 : Math.floor(simRandom() * open.length)];
    place.crafts++;
    place.name ||= craft.name;
    this.placeOf.set(this.keyOf(craft), place);
    return place;
  }

  // The computer pilots of a team by their place, with what each has left to spend.
  pilotsOf(team) {
    const names = this.namesOf(team);
    return this.placesOf(team).map((place, index) => ({ name: names[index] || place.name, points: Math.max(0, Math.floor(place.score - place.spent)), crafts: place.crafts }));
  }

  // What everybody on a side has together, people included.
  totalOf(team) {
    const total = { points: 0, kills: 0, deaths: 0 };
    for (const row of this.rows(this.shooter.scoreScreen.seats())) {
      if (row.team !== team.id) continue;
      total.points += row.score;
      total.kills += row.kills;
      total.deaths += row.deaths;
    }
    return total;
  }

  // Whether that pilot had so many points; they are gone then, but not from the score.
  spend(team, index, points) {
    const place = this.placesOf(team)[index];
    if (!place || place.score - place.spent < points) return false;
    place.spent += points;
    return true;
  }

  // Puts a pilot in a craft before anybody else takes it.
  seat(craft, index) {
    const place = this.placesOf(craft.player.team)[index],
      key = this.keyOf(craft);
    if (!place || this.placeOf.has(key)) return;
    place.crafts++;
    this.placeOf.set(key, place);
  }

  personal(peer) {
    if (!this.people.has(peer)) this.people.set(peer, newRecord());
    return this.people.get(peer);
  }

  award(record, what, points) {
    record[what] = (record[what] || 0) + 1;
    record.score += points;
    record.at = this.shooter.world.time;
  }

  hit(victim, from) {
    if (!from?.isFighter && from !== this.shooter.me && !from?.pilot?.isRemote) return;
    if (from.player.team === victim.player?.team) return;
    let hits = this.hits.get(victim);
    if (!hits) this.hits.set(victim, (hits = new Map()));
    hits.set(from, this.shooter.world.time);
  }

  lost(victim) {
    const own = this.recordFor(victim),
      { shooter } = this,
      killer = shooter.lastBy.get(victim),
      points = shooter.controlRules.pointsFor(victim);
    if (own && this.wasPilot(victim)) own.deaths++;
    if (this.isLast(victim) && this.placeOf.delete(this.keyOf(victim))) own.crafts--;
    if (!(victim.player?.id >= 0)) return;
    const paid = new Set();
    const pay = (craft, what, amount) => {
      if (!craft || craft === victim || craft.player?.team === victim.player.team) return;
      const leader = this.leaderOf(craft),
        record = leader ? this.personal(leader.peer) : this.recordFor(craft);
      if (!record || paid.has(record)) return;
      paid.add(record);
      this.award(record, what, amount);
      if (leader) shooter.wingmanScored(leader.peer, what, amount);
    };
    pay(killer, 'kills', points);
    for (const [helper, at] of this.hits.get(victim) || []) if (helper !== killer && shooter.world.time - at < shooter.controlRules.values.Assist_Time) pay(helper, 'assists', shooter.controlRules.assistPoints(points));
    this.hits.delete(victim);
  }

  // The person whose wingman flies this craft, where a squadron counts as one pilot.
  leaderOf(craft) {
    const pilot = this.bySquadron && !this.isPersonal(craft) ? craft.squad?.wingLead?.pilot : null;
    return pilot ? { peer: pilot.isRemote ? pilot.peer : 0 } : null;
  }

  // A squadron loses its pilot with the first craft that is left of it.
  wasPilot(victim) {
    return !this.bySquadron || this.isPersonal(victim) || this.shooter.crews.of(victim).find(craft => craft === victim || !craft.dead) === victim;
  }

  isPersonal(craft) {
    return craft === this.shooter.me || !!craft.pilot?.isRemote;
  }

  isLast(victim) {
    return !this.bySquadron || this.shooter.crews.of(victim).every(craft => craft === victim || craft.dead);
  }

  // Points for wearing down a ship: one for so much damage (Damage_Per_Point).
  shipHurt(from, damage) {
    const each = this.shooter.controlRules.values.Damage_Per_Point,
      leader = this.leaderOf(from),
      record = leader ? this.personal(leader.peer) : this.recordFor(from);
    if (!record) return;
    record.dealt += damage;
    const points = Math.floor(record.dealt / each);
    if (!points) return;
    record.dealt -= points * each;
    this.award(record, 'worn', points);
    const peer = leader ? leader.peer : this.isPersonal(from) ? (from.pilot?.isRemote ? from.pilot.peer : 0) : -1;
    if (peer >= 0) this.shooter.wore(peer, points);
  }

  hardpoint(from, points) {
    const record = this.recordFor(from);
    if (record) this.award(record, 'hardpoints', points);
  }

  // What this page and the pages of the other players show of the people: their own points are those they can spend.
  person(peer, name, team) {
    const { score } = this.shooter,
      record = this.personal(peer),
      earned = this.shooter.net?.sales?.accounts.get(peer)?.earned;
    if (peer === 0) return { ...record, name, team, peer, kills: score.kills, assists: score.assists, deaths: score.deaths, score: score.points };
    return { ...record, name, team, peer, score: earned ?? record.score };
  }

  // Everybody on the board, ranked. seats: the people in the battle as { peer, name, team }
  rows(seats) {
    const teams = [...new Set(this.shooter.world.players.filter(player => player.id >= 0).map(player => player.team))];
    const rows = seats.map(({ peer, name, team }) => this.person(peer, name, team));
    for (const team of teams) {
      const names = this.namesOf(team),
        places = this.placesOf(team),
        room = Math.max(0, places.length - seats.filter(seat => seat.team === team).length);
      places.slice(0, room).forEach((place, index) => {
        const name = names[index] || (place.name && `${place.name} ${index + 1}`);
        if (name) rows.push({ ...place, name, team, peer: -1 });
      });
    }
    return rankRows(rows.map(({ name, team, peer, kills, assists, deaths, hardpoints, score, at }, order) =>
      ({ name, team: team.id, peer, kills, assists, deaths, hardpoints, score: Math.floor(score), at: Math.round(at), order })));
  }
}

// The rows as another page takes them: only what a scoreboard shows, within limits.
const MOST_ROWS = 256;
const count = value => (Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0);
export const rowsFrom = list =>
  (Array.isArray(list) ? list : []).filter(row => row && typeof row === 'object').slice(0, MOST_ROWS).map(row => ({
    name: String(row.name ?? '').slice(0, 40), team: Number.isInteger(row.team) ? row.team : 0, peer: Number.isInteger(row.peer) ? row.peer : -1,
    kills: count(row.kills), assists: count(row.assists), deaths: count(row.deaths), hardpoints: count(row.hardpoints), score: count(row.score)
  }));
