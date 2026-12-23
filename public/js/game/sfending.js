// The end of a Starfighter battle: what happens in front of the cameras once it has been won, before the scoreboard.
//   Fleet Battle: half of the losing fleet breaks up and the rest jumps out to escape, one ship after another.
//   Deep Strike:  a beaten target breaks up; when it holds, the raiders jump out and leave; when it got away in time, a
//                 Flagship or convoy makes its jump.
//   Flash Action: the losing Flagship is destroyed, or on time the losing fleet turns away and jumps out.
// The battle goes on running meanwhile. What happens is decided in the simulation, so every player of a multiplayer
// battle sees the same; the cameras (ui.js) only follow the shots listed here.
// Methods of StarfighterMode (mixed in by sfmode.js); `this` is the mode.

import { simRandom } from './simrandom.js';
import { HYPER } from './sim.js';
import { stationEnding, stationTick } from './sfstationending.js';
import { FLEET_ENDING } from './sfshots.js';
import { travelOf } from './sfarrival.js';

const FLASH_TIME = 4.5;
const STRIKE_TIME = 12;
const ESCAPE_TIME = 11;
const RETREAT_TIME = 16;
// How long before a camera turns to a ship that is lost in the ending it is set burning.
const BURN_AHEAD = 2;
// A retreating ship's turn rate is at least this (radians a second). One with no way on swings at half of it, about 9
// degrees a second: heavy, but done within the scene.
const RETREAT_TURN = 0.32;
// Room left between a jumping ship and the hulls it passes.
const JUMP_GAP = 60;
const between = (a, b) => a + simRandom() * (b - a);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const sizeOf = u => Math.max(90, u.hitA || u.visualRadius || 90);

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const k = Math.floor(simRandom() * (i + 1));
    [list[i], list[k]] = [list[k], list[i]];
  }
  return list;
}

export const endingMethods = {
  // How long after the battle is won the scoreboard comes up (ms).
  endingMs() {
    return (this.ending?.duration ?? FLASH_TIME) * 1000 + 100;
  },

  // Starts the ending and returns what the cutscene needs: its length, its shots and its words.
  beginEnding(winSt, loseSt) {
    const E = (this.ending = { time: 0, duration: FLASH_TIME, cues: [], burning: [] });
    const out = { winText: 'ENEMY FLEET DESTROYED', loseText: 'OUR FLEET WAS DESTROYED', shots: [] };
    if (loseSt) this.rules.ending(this, E, out, winSt, loseSt);
    if (!out.shots.length && !out.acts) this.flagshipEnding(E, out, loseSt);
    // A ship a camera turns to is already burning when it does, BURN_AHEAD before (or from the start): its fires never
    // come on in front of the camera.
    const shown = new Map();
    for (const s of out.shots) {
      if (s.unit && !(shown.get(s.unit) <= s.at)) shown.set(s.unit, s.at);
    }
    for (const c of E.cues) {
      const at = shown.get(c.unit);
      if (!c.burn || at === undefined || c.at <= at - BURN_AHEAD) continue;
      const from = Math.max(0, at - BURN_AHEAD);
      c.burn += c.at - from;
      c.at = from;
    }
    E.cues.sort((a, b) => a.at - b.at);
    return { ...out, duration: E.duration };
  },

  flagshipEnding(E, out, loseSt) {
    const ship = [loseSt?.flagship, loseSt?.target, loseSt?.frigates?.find(f => f && !f.dead), loseSt?.hangarShip].find(Boolean);
    if (!ship) {
      const a = loseSt?.anchor || { x: 0, y: 0, heading: 0 };
      out.shots.push({ at: 0, x: a.x, y: a.y, z: 20, heading: a.heading, radius: 700 });
      return;
    }
    out.shots.push({ at: 0, unit: ship, radius: Math.max(500, sizeOf(ship)) });
    if (!ship.dead) this.endShip(ship);
  },

  // Flash Action won on time: the beaten side's ships turn onto a clear way out and jump, the biggest of them last,
  // and the camera watches it go. The fleets face each other close by, so a ship jumps only once nothing is in its
  // way; one that never gets a clear way stays where it is.
  retreatEnding(E, out, loseSt) {
    out.winText = 'ENEMY FLEET RETREATING';
    out.loseText = 'OUR FLEET IS RETREATING';
    const ships = [...(loseSt.escorts || []), ...(loseSt.frigates || []), loseSt.raider, loseSt.flagship, loseSt.hangarShip].filter(
      u => u && !u.dead && !u.hyper?.out
    );
    for (const u of ships) if (u.hyper && !u.hyper.shown) this.world.leaveMap(u);
    const going = ships.filter(u => !u.dead && !u.hyper?.out).sort((a, b) => sizeOf(a) - sizeOf(b));
    if (!going.length) return;
    E.duration = RETREAT_TIME;
    going.forEach((u, k) => {
      u.turnRate = Math.max(u.turnRate || 0, RETREAT_TURN);
      const cue = { at: 1.2 + (k / going.length) * 5, unit: u, jump: true, leaving: new Set(going), face: null };
      this.turnToLeave(cue);
      E.cues.push(cue);
    });
    const big = going[going.length - 1];
    out.shots.push({ at: 0, unit: big, radius: Math.max(500, sizeOf(big)), side: 0.7 });
  },

  // Turns a retreating ship toward its way out. It keeps the way it picked while that stays clear, and keeps turning
  // the same way round when it has to pick another. The ships leaving with it are expected to be gone by then; if it
  // has come round and one is still there, it looks for a way past them too.
  turnToLeave(cue) {
    const u = cue.unit,
      off = cue.face === null ? 0 : wrap(cue.face - u.heading),
      round = cue.face !== null && Math.abs(off) < 0.05;
    if (cue.face !== null && !round && this.jumpClear(u, cue.face, cue.leaving)) return;
    const face = this.clearJumpHeading(u, round ? null : cue.leaving, off);
    if (face === null) return;
    cue.face = face;
    u.setOrder({ kind: 'idle', face });
    // (or a ship with a target would turn its guns on it instead)
    u.tip = face;
  },

  // Whether a ship jumping out along `heading` passes no other ship: its hull swept the length of the jump that is
  // seen, against every other ship's hull as it lies (but not those in `skip`). A ship still arriving counts where it
  // will come out.
  jumpClear(u, heading, skip = null) {
    const dx = Math.cos(heading),
      dy = Math.sin(heading),
      A = u.hitA || sizeOf(u),
      B = u.hitB || A * 0.5,
      reach = HYPER.far - HYPER.gone[HYPER.show] + A + JUMP_GAP;
    for (const o of this.world.units) {
      if (o === u || skip?.has(o) || o.dead || o.isFighter || !(o.hitA || o.visualRadius)) continue;
      const a = o.hitA || o.visualRadius,
        b = o.hitB || a * 0.5,
        at = o.hyper && !o.hyper.out ? { x: o.hyper.tx, y: o.hyper.ty } : o,
        c = Math.abs(Math.cos((o.heading || 0) - heading)),
        s = Math.abs(Math.sin((o.heading || 0) - heading)),
        along = (at.x - u.x) * dx + (at.y - u.y) * dy,
        across = Math.abs((at.x - u.x) * dy - (at.y - u.y) * dx),
        half = c * a + s * b;
      if (along + half > 0 && along - half < reach && across < B + s * a + c * b + JUMP_GAP) return false;
    }
    return true;
  },

  // The clear heading nearest the one a ship has, every 10 degrees: either way round, or, when it is already turning
  // (`side`, a signed angle), first all the way round on that side. null when there is none.
  clearJumpHeading(u, skip = null, side = 0) {
    const at = k => {
      const h = u.heading + (k * Math.PI) / 18;
      return this.jumpClear(u, h, skip) ? h : null;
    };
    const tries = [0];
    if (side) for (const sign of [Math.sign(side), -Math.sign(side)]) for (let k = 1; k <= 18; k++) tries.push(sign * k);
    else for (let k = 1; k <= 18; k++) tries.push(k, -k);
    for (const k of tries) {
      const h = at(k);
      if (h !== null) return h;
    }
    return null;
  },

  // Won on tickets, half of the losing fleet is lost and the other half jumps out. On time, all of it jumps out. `acts`
  // lists what each ship does, and each side's cutscene is made from it (sfshots.js endingBeats). `at` is when the ship
  // is gone. One that leaves sets out as long before that as it takes to go (sfarrival.js).
  fleetEnding(E, out, loseSt, winSt = null) {
    this.story = null;
    out.acts = [];
    const all = (loseSt.lanes || []).flatMap(l => l.ships).filter(u => u && !u.dead);
    // A ship still on its way in turns back before it arrives.
    for (const u of all) if (u.hyper && !u.hyper.shown) this.world.leaveMap(u);
    const ships = shuffle(all.filter(u => !u.dead && !u.hyper?.out)),
      onTime = this.endReason === 'time';
    if (onTime) {
      out.winText = 'ENEMY FLEET RETREATING';
      out.loseText = 'OUR FLEET IS RETREATING';
    }
    E.duration = FLEET_ENDING;
    for (const u of ships) if (u.sfFlight) u.sfFlight.departAt = 0;
    const act = (unit, at, kind) => {
      unit.sfEndAt = at;
      out.acts.push({ unit, at, kind });
    };
    const lose = (u, at, kind) => {
      const burn = Math.min(sizeOf(u) > 3000 ? 6 : 3.5, at - 0.1);
      E.cues.push({ at: at - burn, unit: u, burn });
      act(u, at, kind);
    };
    const leave = (u, at, kind) => {
      E.cues.push({ at: Math.max(0, at - travelOf(u).leaves), unit: u, jump: true });
      act(u, at, kind);
    };
    // The time of the k-th of `count`, from `from` to `to` seconds in, a little irregular.
    const when = (k, count, from, to) => from + ((k + between(0.15, 0.85)) / count) * (to - from);
    const cmd = u => (u.sfSlot?.cls === 'command' ? 1 : 0),
      bigLast = (a, b) => cmd(a) - cmd(b) || sizeOf(a) - sizeOf(b);
    // On tickets the command ship is always lost. A ship already breaking up is lost either way.
    const rank = u => (!onTime && cmd(u) ? 0 : u.sfDoom ? 1 : onTime || u.sfCrippled || u.sfFlight?.departAt ? 3 : 2);
    ships.sort((a, b) => rank(a) - rank(b));
    const n = onTime ? ships.filter(u => u.sfDoom).length : Math.ceil(ships.length / 2),
      lost = ships.slice(0, n).sort(bigLast),
      gone = ships.slice(n).sort(bigLast);
    if (!onTime && lost.length) lose(lost.pop(), 12, 'last');
    // (a large one goes first, soon after the cameras turn to it)
    if (lost.length) lose(lost.splice(Math.floor(lost.length * 0.7), 1)[0], 5.4, 'lost');
    lost.forEach((u, k) => lose(u, when(k, lost.length, 3.2, 10.5), 'lost'));
    // The biggest ship with a clear way out leaves last (on time, the command ship). The next biggest leaves earlier, and
    // the winners watch it go.
    const clear = () => {
      for (let i = gone.length - 1; i >= 0; i--) if (this.jumpClear(gone[i], gone[i].heading || 0)) return gone.splice(i, 1)[0];
      return gone.pop();
    };
    if (gone.length) leave(cmd(gone[gone.length - 1]) ? gone.pop() : clear(), travelOf().slow ? 17.6 : 15.8, 'final');
    if (onTime && gone.length > 1) leave(clear(), 12.4, 'late');
    // (one that goes slowly through a portal is watched until it is gone)
    if (gone.length) leave(clear(), travelOf().slow ? 10.3 : 9.2, 'runner');
    gone.forEach((u, k) => leave(u, when(k, gone.length, 5, 12), 'gone'));
    // Their starfighters jump out a squadron at a time, the pilots' own last.
    const squads = this.world.squads.filter(q => !q.dead && q.player?.team === loseSt.team);
    for (const q of squads) for (const f of [...q.fighters]) if (!f.dead && f.hyper && !f.hyper.shown) this.world.leaveMap(f);
    const flying = shuffle(squads.filter(q => !q.dead && q.fighters.some(f => !f.dead && !f.hyper?.out)));
    flying.sort((a, b) => (a.player?.human ? 1 : 0) - (b.player?.human ? 1 : 0));
    flying.forEach((q, k) => {
      const at = when(k, flying.length, 13, 16.2) - travelOf(q.fighters[0]).leaves;
      q.fighters.forEach((f, i) => !f.dead && !f.hyper?.out && E.cues.push({ at: at + i * 0.12, unit: f, jump: true }));
    });
  },

  strikeEnding(E, out, winSt, loseSt) {
    E.duration = STRIKE_TIME;
    const convoy = this.variant === 'convoy';
    if (winSt.attacking) {
      out.winText = convoy ? 'CONVOY DESTROYED' : 'TARGET DESTROYED';
      out.loseText = convoy ? 'OUR CONVOY WAS DESTROYED' : 'TARGET LOST';
      const t = loseSt.target;
      if (!t) return;
      // (a building is smaller than a warship, and its explosion larger than it)
      const r = sizeOf(t) * (this.variant === 'ground' ? 2.4 : 1);
      out.shots.push({ at: 0, unit: t, radius: r, side: 0.65 }, { at: 5, unit: t, radius: r * 1.2, side: -0.4 });
      if (!t.dead) E.cues.push({ at: 0.3, unit: t, burn: STRIKE_TIME - 4 });
      return;
    }
    if (this.endReason === 'escaped' && this.escapeEnding(E, out, winSt)) return;
    // A Starbase held: its side's warships come, and the raiders leave (sfstationending.js).
    if (this.variant === 'station' && stationEnding.call(this, E, out, winSt, loseSt)) return;
    out.winText = 'RAID DEFEATED';
    out.loseText = 'ALL SQUADRONS WITHDRAWING';
    // The raiders turn for home, a squadron at a time, and the last shot is of what they came for. A convoy jumps out
    // once they are on their way.
    const mine = this.world.squads.filter(q => !q.dead && q.player?.team === loseSt.team);
    for (const q of mine) for (const f of [...q.fighters]) if (!f.dead && f.hyper && !f.hyper.shown) this.world.leaveMap(f);
    const squads = mine.filter(q => !q.dead && q.fighters.some(f => !f.dead && !f.hyper?.out));
    squads.forEach((sq, k) => {
      // (a craft gathers way before it is gone: each squadron sets out early enough to be seen going)
      const at = 0.2 + (k / Math.max(1, squads.length)) * 4;
      sq.fighters.forEach((f, i) => {
        if (!f.dead && !f.hyper?.out) E.cues.push({ at: at + i * 0.12, unit: f, jump: true });
      });
      if (k === 0 || k === Math.floor(squads.length / 2))
        out.shots.push({ at: k === 0 ? 0 : Math.max(4.2, at + 1.8), unit: sq.fighters.find(f => !f.dead && !f.hyper?.out), radius: 45, side: k === 0 ? 0.8 : -0.75, follow: true });
    });
    if (convoy) {
      const ahead = u => u.sfFlight?.along || 0,
        up = u => u && !u.dead && !u.hyper,
        ships = [...winSt.transports.filter(up).sort((a, b) => ahead(b) - ahead(a)), ...winSt.escorts.filter(up)];
      ships.forEach((u, k) => E.cues.push({ at: STRIKE_TIME - 1.5 - travelOf(u).leaves + (k / Math.max(1, ships.length - 1) - 1) * 2, unit: u, jump: true }));
      if (ships[0]) out.shots.push({ at: squads.length ? STRIKE_TIME - 6 : 0, unit: ships[0], radius: sizeOf(ships[0]) * 2.2, side: 0.75 });
      return;
    }
    const held = winSt.target;
    if (held && !held.dead) out.shots.push({ at: squads.length ? STRIKE_TIME - 4.5 : 0, unit: held, radius: sizeOf(held), side: 0.75 });
  },

  // The target reached its jump point: it and what is left of its escorts jump out, the leaders first, and the cameras
  // watch the first and the last of them go.
  escapeEnding(E, out, st) {
    const convoy = this.variant === 'convoy';
    const main = (convoy ? st.transports : [st.target]).filter(u => u && !u.dead && !u.hyper);
    if (!main.length) return false;
    const ahead = u => u.sfFlight?.along || 0;
    main.sort((a, b) => ahead(b) - ahead(a));
    const guards = [...st.escorts, ...st.frigates].filter(u => u && !u.dead && !u.hyper);
    out.winText = convoy ? 'OUR CONVOY ESCAPED' : 'OUR FLAGSHIP ESCAPED';
    out.loseText = convoy ? 'THE CONVOY ESCAPED' : 'THE FLAGSHIP ESCAPED';
    E.duration = ESCAPE_TIME;
    const all = convoy ? [...main, ...guards] : [...guards, ...main];
    const step = Math.min(1.3, 5.5 / Math.max(1, all.length - 1)),
      from = 0.4; // (they gather way before they are gone, and the last must go before the scene ends)
    all.forEach((u, k) => E.cues.push({ at: from + k * step, unit: u, jump: true }));
    const last = main[main.length - 1];
    out.shots.push({ at: 0, unit: main[0], radius: sizeOf(main[0]) * (convoy ? 2.2 : 1), side: 0.7 });
    if (last !== main[0]) out.shots.push({ at: Math.max(4.6, from + (main.length - 1) * step + 1), unit: last, radius: sizeOf(last) * 2.2, side: -0.7 });
    return true;
  },

  endShip(u) {
    u.sfInvincible = false;
    u.invulnerable = false;
    u.sfHullFloor = 0;
    this.world.damage(u, u.maxHealth * 10 + 99999, { shields: false, quiet: false });
  },

  updateEnding(dt) {
    const E = this.ending;
    if (!E) return;
    E.time += dt;
    this.time += dt;
    this.advanceCourse(dt);
    stationTick(E);
    while (E.cues.length && E.cues[0].at <= E.time) {
      const c = E.cues.shift(),
        u = c.unit;
      if (u.dead || u.hyper?.out) continue;
      if (u.hyper) {
        // Still arriving: its turn comes when it has.
        c.at = E.time + 0.4;
        E.cues.push(c);
        E.cues.sort((a, b) => a.at - b.at);
        continue;
      }
      if (c.leaving && !this.jumpClear(u, u.heading)) {
        // Something is in its way: it goes on turning, and looks again.
        this.turnToLeave(c);
        c.at = E.time + 0.25;
        E.cues.push(c);
        E.cues.sort((a, b) => a.at - b.at);
        continue;
      }
      if (c.jump) {
        this.world.clearPossessedEntity(u.id);
        if (u.squad) u.squad.direct = null;
        this.world.startHyperOut(u);
      } else {
        if (u.sfDoom) u.sfDoom.at = this.time + c.burn;
        else this.bf2Doom(u, c.burn);
        E.burning.push(u);
      }
    }
    for (const u of E.burning) {
      if (!u.dead && u.sfDoom) this.bf2Burn(null, u);
      else if (u.dead && u.sfScuttled && u.hitA > 600 && E.time >= (u.sfWreckNext ?? 0)) {
        // The wreck of a big ship goes on exploding.
        u.sfWreckNext = E.time + between(0.15, 0.4);
        this.bf2HullBlast(u, between(120, 260), simRandom() < 0.3);
      }
    }
  }
};
