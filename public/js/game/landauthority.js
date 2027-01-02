import { db } from '../gamedata.js';
import { ShooterNet } from './shooternet.js';
import { TacticalStream } from './tacticalstream.js';
import { cancelSetupDrag } from './landsetup.js';
import { bomberHolder, bomberUnit } from './landbase.js';

function production(item) {
  return item && [item.type.name, item.left, item.total, item.side, item.from?.squad?.id];
}

function deployment(game) {
  const phase = game.setupPhase;
  return phase ? { ready: [...phase.ready], remaining: phase.remaining } : null;
}

function abilityState(ability) {
  return [!!ability.active, !!ability.auto, ability.timer, ability.cooldown];
}

// What the host's battle plays and shows as it goes on. It is sent as it happens, and every player's own machine
// decides, as the host's does, whether its player hears or sees it. What a player's machine plays by itself when it
// is told of a death is left out.
class LandEffects {
  constructor(world, poses) {
    this.world = world;
    this.poses = poses;
    this.playedByAll = 0;
    this.flames = new Map();
    this.nextFlame = 0;
    for (const name of ['die', 'spinEnds', 'deathEnds']) this.leaveOut(name);
    const id = unit => poses.ids.get(unit) || 0,
      place = value => (value === undefined ? null : Math.round(value * 10) / 10);
    this.send('onSound', (name, x, y, side, from, whileSeen) =>
      name && ['sound', name, place(x), place(y), side ?? null, id(from), whileSeen ? 1 : 0]);
    this.send('onFx', (name, x, y, z, shownWith) => name && ['effect', name, place(x), place(y), place(z || 0), id(shownWith)]);
    this.send('onAttachFx', (unit, file, seconds) => file && ['attached', id(unit), file, seconds]);
    this.send('onProxyFx', (unit, name, running) => {
      if (!name) return null;
      this.flames.set(++this.nextFlame, running);
      return ['flame', this.nextFlame, id(unit), name];
    });
    this.send('onReady', (side, type) => ['ready', side, type.name]);
    this.send('onBounty', (unit, credits, side) =>
      ['bounty', place(unit.x), place(unit.y), place(unit.z), place(unit.aimZ || 0), credits, side]);
    this.send('onOverrun', side => ['overrun', side]);
    this.send('onBombardReady', side => ['bombardReady', side]);
    this.send('onCaptureStart', (point, side) => ['captureStart', world.points.indexOf(point), side]);
    this.send('onReselect', (from, to) => ['reselect', from.id, to?.id ?? null]);
  }

  send(hook, describe) {
    const { world, poses } = this,
      own = world[hook];
    world[hook] = (...args) => {
      const event = !this.playedByAll && describe(...args);
      if (event) poses.events.push(event);
      return own?.(...args);
    };
  }

  leaveOut(method) {
    const { world } = this,
      run = world[method];
    world[method] = (...args) => {
      this.playedByAll++;
      try {
        return run.apply(world, args);
      } finally {
        this.playedByAll--;
      }
    };
  }

  // Flames that went out since the last update.
  step() {
    for (const [flame, running] of this.flames) {
      if (running()) continue;
      this.flames.delete(flame);
      this.poses.events.push(['flameOut', flame]);
    }
  }
}

class LandAuthority {
  constructor(game, poses) {
    this.game = game;
    this.poses = poses;
    for (const unit of game.world.units) poses.idOf(unit);
    this.shotIds = new WeakMap();
    this.nextShot = 0;
    const world = game.world;
    const onShot = world.onShot, onImpact = world.onImpact, onDeath = world.onDeath;
    world.onShot = shot => {
      onShot?.(shot);
      if (shot.w?.proj) poses.events.push(['launch', this.shot(shot)]);
    };
    world.onImpact = shot => {
      onImpact?.(shot);
      if (shot.w?.proj) poses.events.push(['impact', this.shot(shot)]);
    };
    world.onDeath = unit => {
      onDeath?.(unit);
      if (poses.ids.has(unit)) poses.events.push(['die', poses.ids.get(unit), unit.lastDamage || '',
        Math.round(unit.x * 4), Math.round(unit.y * 4), Math.round(unit.heading * 100), unit.hitBy ?? -1,
        unit.spin ? [unit.air?.vx || 0, unit.air?.vy || 0, unit.air?.vz || 0] : null]);
    };
    this.effects = new LandEffects(world, poses);
  }

  shot(shot) {
    if (!this.shotIds.has(shot)) this.shotIds.set(shot, ++this.nextShot);
    const id = unit => this.poses.ids.get(unit);
    return [this.shotIds.get(shot), shot.w.proj.name, id(shot.from), id(shot.target), id(shot.struck),
      shot.x, shot.y, shot.z, shot.vx, shot.vy, shot.vz, shot.ax, shot.ay, shot.left, shot.total, shot.speed,
      shot.arc, shot.age, shot.expired, shot.ground, shot.shieldAbsorbed, shot.armorShare];
  }

  available() {
    return !this.game.world.spawnsPending;
  }

  capture() {
    const { game, poses } = this;
    const world = game.world;
    const units = [], hidden = [], orientation = [], members = [];
    const live = new Set();
    for (const unit of world.units) {
      if (unit.dead || unit.gone) continue;
      const id = poses.idOf(unit);
      live.add(id);
      const kind = unit.animKind === '~' ? '~' + (unit.onceKind || '') + '|' + (unit.once || '') : unit.animKind || '';
      units.push([id, Math.round(unit.x * 4), Math.round(unit.y * 4), Math.round(unit.z * 4), Math.round(unit.heading * 100),
        Math.round(100 * unit.health / (unit.maxHealth || 1)), kind]);
      members.push([id, unit.type.name, unit.squad?.id, unit.side, unit.health, unit.maxHealth, unit.shield, unit.maxShield,
        unit.inside ? poses.idOf(unit.inside) : null, unit.rider?.name]);
      if (unit.inside || unit.scriptHidden) hidden.push(id);
      if (unit.flies && unit.netRoll !== undefined) orientation.push([id, Math.round(unit.netRoll * 100), Math.round(unit.netTilt * 100)]);
    }
    for (const id of poses.byId.keys()) if (!live.has(id)) poses.byId.delete(id);
    const squads = [];
    for (const squad of world.squads) {
      if (squad.dead || squad.arriving || !squad.type) continue;
      const ids = squad.members.map(unit => poses.ids.get(unit)).filter(id => live.has(id));
      if (ids.length) squads.push([squad.id, squad.type.name, squad.side, ids, squad.abilities.map(abilityState), squad.company ?? null,
        world.uncountedCompanies.has(squad.company)]);
    }
    const sites = world.sites.map(site => [site.side, site.structure && poses.ids.get(site.structure), production(site.building), site.builtFrom]);
    const queues = world.queues.map(queue => [queue.units.map(production), queue.upgrades.map(production)]);
    const snapshot = {
      orbit: this.orbit && !game.lock.spaceUnavailable ? this.orbit.capture() : null,
      fronts: game.fronts?.state() ?? null,
      motion: { t: world.time, u: units, p: poses.pointsRec(), o: orientation, h: hidden },
      shots: world.shots.filter(shot => shot.w?.proj).map(shot => this.shot(shot)),
      bombers: world.units.filter(unit => unit.bomber && live.has(poses.ids.get(unit))).map(unit => [poses.ids.get(unit), unit.lift]),
      squads, members, sites, queues, credits: world.credits.slice(),
      earned: world.earned.slice(), collected: world.collected.slice(), owned: world.owned.map(set => [...set]),
      ready: world.ready.map(types => types.map(type => type.name)), setup: deployment(game),
      beaten: [...world.beaten], winner: game.tacticalWinner ?? null, finished: !!game.over,
      retreat: game.landRetreat?.active ? { ...game.landRetreat.active } : null
    };
    this.effects.step();
    game.lock.tacticalStream.record(poses.events.splice(0));
    return snapshot;
  }
}

// Which squads are in each vehicle or building, from where the host says every soldier is. The command bar, the
// slot marks and the exit pointer all read it. A squad already inside keeps its place in the row.
export function fillHolders(units) {
  const riding = new Map();
  for (const unit of units) {
    const holder = unit.inside;
    if (!holder?.holds || unit.dead || !unit.squad) continue;
    if (!riding.has(holder)) riding.set(holder, new Set());
    riding.get(holder).add(unit.squad);
  }
  for (const unit of units) {
    if (!unit.holds || (!unit.holds.length && !riding.has(unit))) continue;
    const squads = riding.get(unit) || new Set();
    const stayed = unit.holds.filter(squad => squads.has(squad));
    // (going in ends a squad's selection, as on the host)
    for (const squad of squads)
      if (!unit.holds.includes(squad) && squad.members.every(member => member.inside)) squad.selected = false;
    unit.holds = [...new Set([...stayed, ...squads])];
  }
}

// How long shots fly on when the next update is late, in seconds of the battle, and how many updates may wait to be played.
const FLY_ON = 0.25,
  MOST_WAITING = 30;

// The units are drawn a moment behind the host, so an uneven connection does not show (see ShooterNet.clientStep). All
// else an update brings waits until the drawn battle has come to its time: a shot leaves the gun where the gun is seen.
class LandReplica {
  constructor(game, poses) {
    this.game = game;
    this.poses = poses;
    poses.hookClient();
    this.shots = new Map();
    this.waiting = [];
    this.shotsAt = this.playedTo = 0;
    this.flames = new Set();
    for (const unit of game.world.units) poses.idOf(unit);
    this.squads = new Map(game.world.squads.map(squad => [squad.id, squad]));
  }

  // Use the actual trajectory and impact chosen by the host. A short-lived shot
  // can start and finish between two snapshots, even if its shooter dies too.
  shot(row) {
    const [id, name, source, target, struck, x, y, z, vx, vy, vz, ax, ay, left, total, speed,
      arc, age, expired, ground, shieldAbsorbed, armorShare] = row;
    const projectile = db.type(name);
    if (!projectile) return null;
    const units = this.poses.byId;
    const from = units.get(source);
    const weapon = from?.weapon?.proj === projectile ? from.weapon :
      from?.guns?.find(gun => gun.proj === projectile) || { proj: projectile, speed };
    const shot = this.shots.get(id) || {};
    Object.assign(shot, { id, w: weapon, from, target: units.get(target), struck: units.get(struck),
      x, y, z, vx, vy, vz, ax, ay, left, total, speed, arc, age, expired, ground, shieldAbsorbed, armorShare });
    shot.hidden = this.game.world.shotHidden(shot);
    return shot;
  }

  async spawn(row, members, motion) {
    const [id, type, side, ids] = row;
    const saved = ids.map(key => {
      const member = members.get(key);
      const pose = motion.get(key);
      return { type: member[1], rider: member[9], x: pose[1] / 4, y: pose[2] / 4, h: pose[4] / 100 };
    });
    const first = saved[0];
    const squad = await this.game.world.spawn(type, first.x, first.y, first.h, side, saved);
    if (!squad) return;
    squad.id = id;
    this.squads.set(id, squad);
    const created = (squad.mates || [squad]).flatMap(group => group.members);
    ids.forEach((key, index) => {
      if (created[index]) this.poses.bind(key, created[index]);
    });
  }

  // What the host's battle played or showed (see LandEffects).
  effect([kind, ...args]) {
    const { world } = this.game,
      units = this.poses.byId;
    if (kind === 'sound') {
      const [name, x, y, side, from, whileSeen] = args;
      world.onSound?.(name, x ?? undefined, y ?? undefined, side ?? undefined, units.get(from), !!whileSeen);
    } else if (kind === 'effect') {
      const [name, x, y, z, shownWith] = args;
      world.onFx?.(name, x, y, z, units.get(shownWith));
    } else if (kind === 'attached') {
      const unit = units.get(args[0]);
      if (unit) world.onAttachFx?.(unit, args[1], args[2]);
    } else if (kind === 'flame') {
      const [flame, id, name] = args,
        unit = units.get(id);
      if (!unit) return;
      this.flames.add(flame);
      world.onProxyFx?.(unit, name, () => this.flames.has(flame) && !unit.dead);
    } else if (kind === 'flameOut') this.flames.delete(args[0]);
    else if (kind === 'ready') {
      const type = db.type(args[1]);
      if (type) world.onReady?.(args[0], type);
    } else if (kind === 'bounty') {
      const [x, y, z, aimZ, credits, side] = args;
      world.onBounty?.({ x, y, z, aimZ }, credits, side);
    } else if (kind === 'overrun') world.onOverrun?.(args[0]);
    else if (kind === 'bombardReady') world.onBombardReady?.(args[0]);
    else if (kind === 'captureStart') {
      const point = world.points[args[0]];
      if (point) world.onCaptureStart?.(point, args[1]);
    } else if (kind === 'reselect') {
      const from = this.squads.get(args[0]);
      if (from) world.onReselect?.(from, this.squads.get(args[1]) || null);
    }
  }

  async apply(state, events) {
    const { game, poses } = this;
    if (state.orbit && this.orbit) {
      this.orbit.apply(state.orbit, events.filter(event => event[0] === 'orbit').map(event => event[1]));
      game.fronts.apply(state.fronts);
      if (state.winner !== null && game.orbitalRTS.inSpace) game.orbitalRTS.goSurface();
    }
    const { h: hidden, ...motion } = state.motion;
    poses.snapshot(motion);
    this.waiting.push({ state, events, hidden });
    if (!this.isRunning() || state.winner !== null || state.finished || this.waiting.length > MOST_WAITING) await this.playUpTo(Infinity);
  }

  isRunning() {
    const { game } = this;
    return !game.paused && !game.over && !game.setupPhase;
  }

  // Plays the updates up to this time of the battle: the newest of them whole, and what happened in the others.
  async playUpTo(time) {
    if (this.isPlaying) return;
    const due = this.waiting.filter(update => update.state.motion.t <= time);
    if (!due.length) return;
    this.waiting.splice(0, due.length);
    this.isPlaying = true;
    try {
      const { state, hidden } = due.at(-1);
      await this.play(state, due.flatMap(update => update.events));
      if (!this.game.lock.closed) this.poses.hidden(hidden);
    } finally {
      this.isPlaying = false;
    }
  }

  async play(state, events) {
    const { game, poses, squads } = this;
    const world = game.world;
    const members = new Map(state.members.map(row => [row[0], row]));
    const motion = new Map(state.motion.u.map(row => [row[0], row]));
    for (const [index, [, structure, , builtFrom]] of state.sites.entries()) {
      if (!structure || poses.byId.has(structure) || !builtFrom) continue;
      const member = members.get(structure);
      const site = world.sites[index];
      const type = db.type(builtFrom);
      if (!site || !type || !member) continue;
      const unit = await world.finishSite(site, type, member[3]);
      if (game.lock.closed) return;
      if (!unit) continue;
      unit.squad.id = member[2];
      squads.set(member[2], unit.squad);
      poses.bind(structure, unit);
    }
    for (const [id, height] of state.bombers) {
      if (poses.byId.has(id)) continue;
      const [, x, y, , heading] = motion.get(id),
        [, name, , side] = members.get(id),
        type = db.type(name);
      if (!type) continue;
      const unit = await bomberUnit(world, type, side, bomberHolder(world, type, heading / 100), x / 4, y / 4, heading / 100, height);
      if (game.lock.closed) return;
      poses.bind(id, unit);
    }
    const active = new Set();
    for (const row of state.squads) {
      const [id, type, side, ids, abilities, company, uncounted] = row;
      active.add(id);
      let squad = squads.get(id);
      if (!squad || squad.type.name !== type || squad.dead) {
        await this.spawn(row, members, motion);
        if (game.lock.closed) return;
        squad = squads.get(id);
      }
      if (!squad) continue;
      squad.side = side;
      // Which squads are one company, and which take no population, are the host's to say.
      squad.company = company ?? undefined;
      if (uncounted) world.uncountedCompanies.add(squad.company);
      else world.uncountedCompanies.delete(squad.company);
      abilities.forEach(([enabled, auto, timer, cooldown], index) => {
        if (squad.abilities[index]) Object.assign(squad.abilities[index], { active: enabled, auto, timer, cooldown });
      });
      for (const key of ids) {
        const unit = poses.byId.get(key);
        if (unit?.squad === squad) continue;
        const matching = squad.members.find(candidate => candidate.type.name === members.get(key)[1] && !members.has(poses.ids.get(candidate)));
        if (matching) poses.bind(key, matching);
      }
    }
    for (const event of events) {
      if (event[0] === 'note') game.fronts?.show(event.slice(1));
      else if (event[0] === 'die') {
        const unit = poses.byId.get(event[1]);
        if (unit && !unit.dead) {
          unit.hitBy = event[6];
          if (event[7]) {
            const [vx, vy, vz] = event[7];
            unit.air = Object.assign(unit.air || { roll: 0, pitch: 0 }, { vx, vy, vz });
            unit.spin = world.spinAway(unit);
            unit.wreck = unit;
          }
          game.countDeath(unit);
          game.reportDeath(unit);
        }
        poses.event(event, state.motion.t);
      }
      else if (event[0] === 'launch') {
        const shot = this.shot(event[1]);
        if (shot?.from) {
          const { from, w: weapon } = shot,
            muzzles = weapon.muzzles || [];
          if (muzzles.length) weapon.turn = ((weapon.turn ?? -1) + 1) % muzzles.length;
          world.recoilFrom(from, weapon, muzzles[weapon.turn]);
          world.onShot?.(shot);
        }
      } else if (event[0] === 'impact') {
        const shot = this.shot(event[1]);
        if (shot) world.onImpact?.(shot);
      } else this.effect(event);
    }
    world.shots = state.shots.map(row => this.shot(row)).filter(Boolean);
    this.shots = new Map(world.shots.map(shot => [shot.id, shot]));
    this.shotsAt = this.playedTo = state.motion.t;
    for (const [id, unit] of poses.byId) {
      const member = members.get(id);
      if (!member) {
        if (!unit.dead) poses.remove(unit);
        poses.byId.delete(id);
        poses.track.delete(id);
        continue;
      }
      unit.side = member[3];
      unit.health = member[4];
      unit.maxHealth = member[5];
      unit.shield = member[6];
      unit.maxShield = member[7];
      unit.inside = poses.byId.get(member[8]) || null;
    }
    fillHolders([...poses.byId.values()]);
    for (const [id, squad] of squads) if (!active.has(id) && squad.dead) squads.delete(id);
    // An item still in the works stays the same object, so what is ordered counts once.
    const same = (known, row) => known && row && known.type?.name === row[0] && known.side === row[3] && row[1] <= known.left;
    const item = (row, known) => same(known, row) ? Object.assign(known, { left: row[1], total: row[2] }) : row && { type: db.type(row[0]), uc: db.type(row[0]), left: row[1], total: row[2], side: row[3], from: squads.get(row[4])?.members[0] };
    const queue = (rows, known) => {
      let from = 0;
      return rows.map(row => {
        const index = known.findIndex((entry, place) => place >= from && same(entry, row));
        if (index >= 0) from = index + 1;
        return item(row, known[index]);
      });
    };
    state.sites.forEach(([side, structure, building], index) => {
      const site = world.sites[index];
      if (!site) return;
      site.side = side;
      site.structure = poses.byId.get(structure) || null;
      if (site.structure) site.structure.site = site;
      site.building = item(building, site.building);
    });
    state.credits.forEach((credits, side) => {
      world.credits[side] = credits;
      world.ready[side] = state.ready[side].map(type => db.type(type)).filter(Boolean);
      world.earned[side] = state.earned[side];
      world.collected[side] = state.collected[side];
      world.queues[side].units = queue(state.queues[side][0], world.queues[side].units);
      world.queues[side].upgrades = queue(state.queues[side][1], world.queues[side].upgrades);
      for (const name of state.owned[side]) world.owned[side].add(name);
    });
    if (game.setupPhase) {
      if (state.setup) Object.assign(game.setupPhase, { ready: new Set(state.setup.ready), remaining: state.setup.remaining });
      else {
        cancelSetupDrag(game);
        game.setupPhase = game.setupVisibility = null;
        game.fogPaintWait = 0;
      }
    }
    if (game.landRetreat && (state.retreat || game.landRetreat.active)) {
      game.landRetreat.active = state.retreat;
      game.landRetreat.a.show(game.landRetreat.line());
    }
    world.time = Math.max(world.time, state.motion.t);
    world.beaten = new Set(state.beaten);
    if (!game.invasionBook && state.winner === null && world.beaten.has(game.myTeam)) game.knockedOut();
    if (state.winner !== null && game.tacticalWinner === undefined) {
      world.winner = state.winner;
      game.end(game.fronts?.won ?? state.winner === game.myTeam);
    }
    if (state.finished && game.invasionVictory && !game.over) {
      game.over = true;
      game.invasionVictory.finish();
      game.invasionVictory = null;
    }
    game.hudTimer = 0;
  }

  frame(seconds) {
    const { game, poses } = this,
      world = game.world,
      pace = this.isRunning() ? game.speed || 1 : 0;
    if (pace !== this.pace) poses.paceChanged();
    this.pace = pace;
    if (!pace) {
      this.playUpTo(Infinity).catch(console.error);
      return;
    }
    const { shots, time } = world;
    world.shots = [];
    try {
      poses.clientStep(seconds * pace);
    } finally {
      world.time = Math.max(time, poses.clock ?? 0);
      world.shots = shots;
    }
    this.playUpTo(poses.clock ?? -Infinity).catch(console.error);
    this.flyShots();
  }

  flyShots() {
    const until = Math.min(this.poses.clock ?? 0, this.playedTo + FLY_ON),
      elapsed = until - this.shotsAt;
    if (elapsed <= 0) return;
    this.shotsAt = until;
    for (const shot of this.game.world.shots) {
      shot.x += shot.vx * elapsed;
      shot.y += shot.vy * elapsed;
      shot.z += shot.vz * elapsed;
    }
  }
}

export function networkLand(game) {
  const { lock } = game;
  const poses = new ShooterNet(game, { role: lock.host ? 'host' : 'client' });
  const view = lock.host ? new LandAuthority(game, poses) : new LandReplica(game, poses);
  const planetary = game.orbitalRTS;
  if (planetary?.space && !planetary.failed) {
    view.orbit = planetary.lib.orbitalView(planetary.space);
    if (!lock.host) view.order = command => command.c === 'spaceOrder'
      ? { ...command, order: view.orbit.order(command.order) } : command;
  }
  return new TacticalStream(lock, view);
}
