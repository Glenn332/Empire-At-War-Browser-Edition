import { canExit, canGarrison, putInside, ungarrison } from './landbase.js';
import { CAT } from './projflight.js';

const distance = (first, second) => Math.hypot(first.x - second.x, first.y - second.y);
const bearing = (from, to) => Math.atan2(to.y - from.y, to.x - from.x);
const offset = (origin, angle, length) => ({
  x: origin.x + Math.cos(angle) * length,
  y: origin.y + Math.sin(angle) * length
});
const footMask = unit => (unit.need & ~3) | 1;
const ready = ability => !ability.active && !(ability.cooldown > 0);

// Reports are positions, never live references to an unseen opponent.
export class GroundTactics {
  constructor(shooter) {
    this.shooter = shooter;
    this.reports = new Map();
    this.hazards = [];
    this.traffic = [];
    this.repairs = [];
    this.trips = new WeakMap();
  }

  observe(unit, enemy, now) {
    let contacts = this.reports.get(unit.side);
    if (!contacts) this.reports.set(unit.side, (contacts = new Map()));
    let report = contacts.get(enemy);
    if (!report) {
      report = { kind: enemy.kind, foot: enemy.foot, structure: enemy.structure };
      contacts.set(enemy, report);
    }
    report.x = enemy.x;
    report.y = enemy.y;
    report.until = now + 6;
    return report;
  }

  contacts(side, now) {
    const contacts = this.reports.get(side);
    if (!contacts) return [];
    for (const [enemy, report] of contacts) {
      if (report.until <= now || enemy.dead || enemy.gone) contacts.delete(enemy);
    }
    return [...contacts.values()];
  }

  lastContact(unit) {
    let best = null;
    for (const contact of this.contacts(unit.side, this.shooter.world.time)) {
      if (!best || distance(unit, contact) < distance(unit, best)) best = contact;
    }
    return best;
  }

  scan() {
    const shooter = this.shooter;
    const world = shooter.world;
    this.hazards.length = this.traffic.length = this.repairs.length = 0;
    for (const shot of world.shots) {
      if (shot.cat !== CAT.GRENADE || shot.dud || !Number.isFinite(shot.aimX) || !Number.isFinite(shot.aimY)) continue;
      const radius = shot.w.blastR ?? shot.w.proj.num('Projectile_Blast_Area_Range', 0);
      if (radius > 0) this.hazards.push({ x: shot.aimX, y: shot.aimY, radius: radius + 12 });
    }
    for (const event of shooter.blasts || []) {
      if (world.time - event.t < 0.6) this.hazards.push({ ...event.blast, radius: event.blast.r });
    }
    for (const squad of shooter.crewed) {
      const vehicle = squad.members[0];
      if (!vehicle || vehicle.dead || vehicle.flies || !(vehicle.v > 10)) continue;
      const radius = (vehicle.hitRadius || 12) + 10;
      this.traffic.push({ vehicle, radius, ...offset(vehicle, vehicle.heading, Math.min(radius * 1.5, vehicle.v * 0.45)) });
    }
    for (const squad of world.squads) {
      if (!squad.abilities?.length || squad.noAI || squad.held || shooter.playerHeld(squad)) continue;
      const repair = squad.abilities.find(ability => ability.def.kind === 'TARGETED_REPAIR' && ready(ability));
      if (!repair) continue;
      const provider = squad.members.find(member => !member.dead && !member.inside && member.abilityKinds?.has('TARGETED_REPAIR'));
      if (provider) this.repairs.push({ provider, repair });
    }
  }

  evade(unit, state, now) {
    if (now < state.evadeUntil) return true;
    const danger = this.hazards.find(area => distance(unit, area) < area.radius) ||
      this.traffic.find(area => distance(unit, area) < area.radius && distance(unit, area.vehicle) > distance(unit, area));
    if (!danger) return false;
    const away = danger.vehicle ? danger.vehicle.heading + Math.PI / 2 : bearing(danger, unit);
    const length = Math.min(115, danger.radius + 22);
    for (const angle of danger.vehicle ? [0, Math.PI] : [0, 0.8, -0.8, 1.5, -1.5]) {
      const spot = offset(unit, away + angle, length);
      if (distance(spot, danger) <= distance(unit, danger) || !this.open(unit, spot)) continue;
      if (!this.shooter.send(unit.squad, spot.x, spot.y, null, 1)) continue;
      state.evadeUntil = now + Math.min(1.6, length / unit.speed);
      state.sprintUntil = state.evadeUntil;
      return true;
    }
    return false;
  }

  open(unit, spot) {
    const need = footMask(unit);
    return this.shooter.world.isOpen(spot.x, spot.y, need) && this.shooter.lineOk(unit, spot.x, spot.y, need);
  }

  role(unit, team) {
    if (this.shooter.antiArmor(unit)) return 'heavy';
    if (unit.squad.abilities?.some(ability => ['TARGETED_REPAIR', 'AREA_EFFECT_HEAL'].includes(ability.def.kind))) return 'support';
    if (team?.mates.some(member => member.range > 0 && unit.range > member.range * 1.35)) return 'marksman';
    return 'trooper';
  }

  support(unit) {
    const world = this.shooter.world;
    for (const ability of unit.squad.abilities || []) {
      if (ability.def.kind !== 'AREA_EFFECT_HEAL' || !ready(ability) || !unit.abilityKinds?.has(ability.def.kind)) continue;
      const reach = ability.def.blast?.num('Projectile_Instant_Heal_Radius', 100) || 100;
      const wounded = world.foesNear(unit.x, unit.y, reach).some(member =>
        member.foot && !member.dead && !member.inside && world.ally(member.side, unit.side) &&
        member.health < member.maxHealth * 0.7 && distance(unit, member) <= reach);
      if (wounded) world.useAbility(unit.squad, ability.def.kind);
    }
  }

  // Check a few reachable positions. Prefer shelter with an adjacent opening
  // so the soldier can return to the fight without retracing the entire path.
  cover(unit, threat) {
    const shooter = this.shooter;
    const away = bearing(threat, unit);
    let fallback = null;
    for (const radius of [34, 64, 92]) {
      for (const turn of [1.35, -1.35, 0.65, -0.65, 0, 2, -2]) {
        const spot = offset(unit, away + turn, radius);
        if (!this.open(unit, spot) || this.hazards.some(area => distance(area, spot) < area.radius)) continue;
        const hidden = shooter.fake(spot, unit);
        if (shooter.lineClear(threat, hidden)) continue;
        fallback ||= spot;
        for (const side of [-1, 1]) {
          const opening = offset(spot, away + side * Math.PI / 2, 24);
          if (this.open({ ...hidden, foot: true, need: unit.need }, opening) && shooter.lineClear(shooter.fake(opening, unit), threat)) return { ...spot, opening };
        }
      }
    }
    return fallback;
  }

  regroup(team, goal, now) {
    if (!goal || now < team.swapAt) return;
    team.swapAt = now + 3;
    team.phase ^= 1;
    const shooter = this.shooter;
    const active = team.mates.filter(member => shooter.bots.get(member)?.mode === 'fight');
    const anchor = active.find(member => ['heavy', 'marksman'].includes(shooter.bots.get(member).role)) ||
      active.find(member => team.mates.indexOf(member) % 2 !== team.phase) || active[0];
    const advance = team.role === 'attack' && distance(team.lead, goal) > (team.post?.radius || 100) * 0.55;
    const direction = bearing(team.lead, goal);
    for (const [index, member] of team.mates.entries()) {
      const state = shooter.bots.get(member);
      if (!state || member.dead || !shooter.isBot(member.squad) || state.evadeUntil > now ||
          state.mode === 'cover' || state.mode === 'retreat' || shooter.meleeOf(member)) continue;
      if (state.mode === 'fight' && (member === anchor || index % 2 !== team.phase || !advance)) continue;
      if (!advance && team.post && distance(member, team.post) <= (team.post.radius || 100) * 0.65) continue;
      if (now < state.followAt || shooter.destOf(member)) continue;
      const side = (team.n % 2 ? 1 : -1) * (index % 2 ? 1 : -1);
      const length = Math.min(95, distance(member, goal));
      if (length < 20) continue;
      const destination = advance ? offset(member, bearing(member, goal) + side * 0.56, length) :
        offset(goal, direction + side * Math.PI / 2, 24 + index * 6);
      if (!this.open(member, destination)) {
        const approach = shooter.boundTo(member, goal.x, goal.y, team);
        if (!approach || state.mode === 'fight') continue;
        destination.x = approach.x;
        destination.y = approach.y;
      }
      const duration = Math.min(2.5, length / member.speed + 0.3);
      if (shooter.send(member.squad, destination.x, destination.y, direction, duration)) {
        state.followAt = now + duration;
        state.sprintUntil = now + duration;
        state.chaseAt = now + duration;
      }
    }
  }

  vehicleRole(vehicle) {
    if (vehicle.slots > 0 && this.shooter.carrier(vehicle)) return 'transport';
    if (/walker/i.test(vehicle.type.str('MovementClass'))) return 'walker';
    if (vehicle.minRange > 0 || this.shooter.artyOf(vehicle.squad)) return 'artillery';
    if (vehicle.speed >= 130) return 'speeder';
    if (vehicle.hitRadius >= 22 || vehicle.speed < 60) return 'heavy';
    return 'light';
  }

  // Local manoeuvres use the vehicle clearance mask, including along the
  // approach. Longer trips still use the normal map route planner.
  steer(vehicle, direction, length, state) {
    const world = this.shooter.world;
    const width = Math.max(12, vehicle.hitRadius || 0);
    const nearby = world.foesNear(vehicle.x, vehicle.y, length + width).slice();
    for (const turn of [0, 0.6, -0.6, 1.15, -1.15]) {
      const angle = direction + turn * state.sign;
      const spot = offset(vehicle, angle, length);
      if (!world.clear(vehicle.x, vehicle.y, spot.x, spot.y, vehicle.need)) continue;
      const forward = Math.cos(angle);
      const lateral = Math.sin(angle);
      const crowded = nearby.some(member => {
        if (!member.foot || member.dead || member.inside || !world.ally(member.side, vehicle.side)) return false;
        const x = member.x - vehicle.x;
        const y = member.y - vehicle.y;
        const along = x * forward + y * lateral;
        return along > 0 && along < length + width && Math.abs(y * forward - x * lateral) < width + 6;
      });
      if (!crowded && this.shooter.vorder(vehicle.squad, spot.x, spot.y) !== false) return true;
    }
    state.sign *= -1;
    return false;
  }

  repair(vehicle, state, now) {
    const world = this.shooter.world;
    if (vehicle.health > vehicle.maxHealth * 0.55) return false;
    for (const { provider, repair } of this.repairs) {
      if (!ready(repair) || provider === vehicle || provider.inside || !world.ally(vehicle.side, provider.side)) continue;
      if (provider.dead || provider.squad.noAI || provider.squad.held || this.shooter.playerHeld(provider.squad)) continue;
      const reach = repair.def.range || 100;
      const gap = distance(vehicle, provider);
      if (gap > reach + 300) continue;
      if (gap <= reach) {
        if (world.useAbility(provider.squad, repair.def.kind, { unit: vehicle }) === null) return true;
      } else if (now >= state.routeAt) {
        const approach = offset(provider, bearing(provider, vehicle), reach * 0.7);
        const spot = world.nearestOpen(approach.x, approach.y, vehicle.need);
        if (!spot) continue;
        state.routeAt = now + 3;
        return this.shooter.vorder(vehicle.squad, spot.x, spot.y) !== false;
      }
    }
    return false;
  }

  ferry(vehicle, state, now, threatened) {
    const shooter = this.shooter;
    const world = shooter.world;
    // A temporary player order can replace the driver state mid-trip.
    // Keep only passengers boarded by the bot on the trip itself.
    const trip = this.trips.get(vehicle);
    const passengers = trip?.passengers;
    if (passengers) for (const squad of passengers) if (!vehicle.holds.includes(squad)) passengers.delete(squad);
    if (passengers?.size) {
      if (!threatened && now < trip.unloadAt && distance(vehicle, trip.drop) > 85 && shooter.destOf(vehicle)) return;
      if (!canExit(world, vehicle)) {
        if (now >= state.routeAt) {
          this.steer(vehicle, vehicle.heading + Math.PI / 2, 70, state);
          state.routeAt = now + 2;
        }
        return;
      }
      this.unload(vehicle);
      const home = shooter.home(vehicle.side);
      if (home) shooter.vorder(vehicle.squad, home.x, home.y);
      state.returnUntil = state.boardAt = now + 10;
      return;
    }
    if (trip) this.trips.delete(vehicle);
    if (threatened || now < state.boardAt || vehicle.holds.length) return;
    state.boardAt = now + 2;
    const radius = (vehicle.hitRadius || 12) + 32;
    const riders = world.foesNear(vehicle.x, vehicle.y, radius).filter(member =>
      member.foot && member.side === vehicle.side && !member.dead && !member.target && member.squad && !member.squad.held &&
      shooter.isBot(member.squad) && distance(vehicle, member) <= radius && canGarrison(world, member.squad, vehicle));
    if (!riders.length) return;
    if (shooter.shelterOf(vehicle)) return;
    const objective = shooter.objective(vehicle);
    if (!objective || distance(vehicle, objective) < 280) return;
    const drop = world.nearestOpen(objective.x, objective.y, vehicle.need);
    if (!drop || !world.route(vehicle.x, vehicle.y, drop.x, drop.y, vehicle.need)?.length) return;
    const boarded = new Set();
    for (const member of riders) {
      if (putInside(world, member.squad, vehicle)) boarded.add(member.squad);
    }
    if (!boarded.size) return;
    const unloadAt = now + Math.min(35, distance(vehicle, drop) / vehicle.speed * 2 + 5);
    this.trips.set(vehicle, { passengers: boarded, drop, unloadAt });
    shooter.vorder(vehicle.squad, drop.x, drop.y);
  }

  unload(vehicle) {
    for (const squad of this.trips.get(vehicle)?.passengers || []) {
      if (vehicle.holds.includes(squad)) ungarrison(this.shooter.world, vehicle, null, null, squad);
    }
    this.trips.delete(vehicle);
  }

  // Use the nearby squad's current objective to pick a support position
  // alongside its route, leaving room for the formation in the middle.
  escort(vehicle) {
    let nearest = null;
    let gap = 450;
    for (const team of this.shooter.teams) {
      if (team.side !== vehicle.side || !team.post || team.lead.dead) continue;
      const separation = distance(team.lead, vehicle);
      if (separation >= gap) continue;
      gap = separation;
      nearest = team;
    }
    if (!nearest) return null;
    const direction = bearing(nearest.lead, nearest.post);
    const side = nearest.n % 2 ? 1 : -1;
    const position = offset(nearest.lead, direction + side * 0.6, Math.min(140, distance(nearest.lead, nearest.post)));
    return this.shooter.world.clear(vehicle.x, vehicle.y, position.x, position.y, vehicle.need) ? position : null;
  }

  drive(vehicle, state, now) {
    const shooter = this.shooter;
    const world = shooter.world;
    const squad = vehicle.squad;
    const destination = shooter.destOf(vehicle);
    if (vehicle.setup && vehicle.cast > now) return;
    const role = (state.role ||= this.vehicleRole(vehicle));
    if (role !== 'transport' && now < state.checkAt) return;
    const gun = vehicle.guns?.find(mount => mount.target && !mount.target.dead);
    const target = gun?.target || vehicle.target || squad.foe?.members[0];
    const range = gun?.range || vehicle.range;
    const visible = target && !target.dead && !target.inside && !target.cloaked && world.targetEnemy(vehicle, target) &&
      distance(vehicle, target) <= Math.max(220, range * 1.4) && shooter.sees(vehicle, target);
    if (visible) this.observe(vehicle, target, now);
    if (role === 'transport') {
      const danger = visible || now - (vehicle.lastHit ?? -99) < 2;
      this.ferry(vehicle, state, now, danger);
      if (this.trips.has(vehicle) || now < state.returnUntil) return;
    }
    if (now < state.checkAt) return;
    state.checkAt = now + 0.75;
    if (this.repair(vehicle, state, now)) return;
    if (state.recovering) {
      state.recovering = false;
      const resume = state.later;
      state.later = null;
      if (resume) shooter.vorder(squad, resume[0], resume[1]);
      return;
    }
    if (!destination || !state.last || distance(state.last, vehicle) > 14) {
      state.last = { x: vehicle.x, y: vehicle.y, time: now };
    } else if (now - state.last.time > 4 && !vehicle.setup) {
      state.last = null;
      state.sign *= -1;
      state.later = [destination.x, destination.y];
      if (this.steer(vehicle, vehicle.heading + state.sign * 1.8, 75, state)) {
        state.recovering = true;
        state.halt = now + 1.8;
      }
      return;
    }
    if (!visible || !range) {
      if (state.later) {
        const [x, y] = state.later;
        state.later = null;
        shooter.vorder(squad, x, y);
        return;
      }
      if (!destination && !vehicle.setup && !squad.aiPlan && now >= state.routeAt) {
        state.routeAt = now + 4;
        const escort = role === 'light' || role === 'walker';
        const goal = (escort && !shooter.shelterOf(vehicle) && this.escort(vehicle)) || shooter.objective(vehicle);
        const spot = goal && world.nearestOpen(goal.x, goal.y, vehicle.need);
        if (spot && distance(spot, vehicle) > 50) shooter.vorder(squad, spot.x, spot.y);
      }
      return;
    }

    const gap = distance(vehicle, target);
    const direction = bearing(vehicle, target);
    const artillery = role === 'artillery';
    const preferred = range * (artillery ? 0.92 : role === 'heavy' || role === 'walker' ? 0.83 : 0.72);
    const minimum = gun?.minRange || vehicle.minRange || 0;
    const tooClose = gap < Math.max(minimum + 18, preferred * (artillery ? 0.72 : 0.45));
    if (gap > range && destination) return;
    if (role === 'walker' && gap > preferred && destination && !tooClose) return;
    if (destination && !state.later) state.later = [destination.x, destination.y];
    if (tooClose || role === 'speeder' || gap > range) {
      const turn = tooClose ? Math.PI : role === 'speeder' ? state.sign * (gap > range ? 0.55 : 1.3) : 0;
      const length = role === 'speeder' ? 150 : Math.max(45, Math.min(160, Math.abs(preferred - gap)));
      if (!this.steer(vehicle, direction + turn, length, state)) return;
      state.halt = now + Math.min(3, length / vehicle.speed + 0.4);
    } else {
      vehicle.path.length = 0;
      if (squad.box && !squad.ext) squad.box.path.length = 0;
      if (vehicle.needsDeploy && !vehicle.setup && !vehicle.deployed) world.useAbility(squad, 'DEPLOY');
      state.halt = now + 1.5;
    }
  }
}
