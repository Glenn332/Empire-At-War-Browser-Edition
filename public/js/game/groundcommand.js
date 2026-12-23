const distance = (first, second) => Math.hypot(first.x - second.x, first.y - second.y);
const nearestDistance = (point, positions) => {
  let nearest = Infinity;
  for (const position of positions) nearest = Math.min(nearest, distance(point, position));
  return nearest;
};

// One planner per land battle. Only the host runs it, on the squad planning
// tick. Opponent positions come from the same short-lived reports as infantry.
export class GroundCommand {
  constructor(shooter) {
    this.shooter = shooter;
    this.plans = new Map();
    this.losses = new Map();
    this.groups = new Map();
    this.vehicleGroups = new Map();
    this.blockedEscorts = new WeakMap();
  }

  lost(unit) {
    if (unit.structure || unit.flies || unit.side < 0 || unit.side === this.shooter.world.wild) return;
    let recent = this.losses.get(unit.side);
    if (!recent) this.losses.set(unit.side, (recent = []));
    recent.push({ x: unit.x, y: unit.y, time: this.shooter.world.time });
    if (recent.length > 64) recent.shift();
  }

  available(vehicle) {
    const shooter = this.shooter;
    const squad = vehicle?.squad;
    const crew = squad?.crew;
    return !!crew?.in && !crew.in.dead && crew.in !== shooter.body && !crew.in.remote && !crew.gunner?.remote &&
      !vehicle.dead && !vehicle.flies && !vehicle.inside && !vehicle.gone && vehicle.health > vehicle.maxHealth * 0.3 &&
      !squad.noAI && !squad.held && !squad.arriving && !shooter.playerHeld(squad) && !shooter.shelterOf(vehicle);
  }

  update() {
    const shooter = this.shooter;
    if (shooter.netClient) return;
    const previous = this.vehicleGroups;
    this.groups.clear();
    this.vehicleGroups = new Map();
    for (let side = 0; side < shooter.game.factions.length; side++) {
      const teams = shooter.teams.filter(team => team.side === side);
      if (!teams.length) {
        this.plans.delete(side);
        continue;
      }
      const vehicles = [];
      for (const squad of shooter.crewed) {
        const vehicle = squad.members[0];
        if (squad.side !== side || !this.available(vehicle)) continue;
        const role = shooter.tactics.vehicleRole(vehicle);
        if (role !== 'transport') vehicles.push({ vehicle, role });
      }
      this.plan(side, teams, vehicles);
      this.coordinate(teams, vehicles, previous);
    }
  }

  plan(side, teams, vehicles) {
    const shooter = this.shooter;
    const world = shooter.world;
    const now = world.time;
    const previous = this.plans.get(side);
    const contacts = shooter.tactics.contacts(side, now).filter(contact => !contact.structure);
    const sources = shooter.points(side);
    const recent = (this.losses.get(side) || []).filter(loss => now - loss.time < 18);
    this.losses.set(side, recent);
    const tickets = shooter.tickets?.[side] ?? Infinity;
    const starting = shooter.conquest?.start?.get(side) || shooter.ticketStart || 150;
    const urgent = tickets <= starting * 0.2;
    const incoming = (shooter.spawningN?.[side] || 0) + (shooter.respawns?.[side]?.filter(time => time <= now + 5).length || 0);
    const supplied = tickets > 0 && sources.length > 0 && !world.planetary?.cutOff(side);
    const strength = teams.reduce((count, team) => count + team.mates.length, 0);
    const regroup = !urgent && recent.length >= Math.max(3, strength * 0.3) && (!supplied || incoming < recent.length);
    const defending = [];
    const attacking = [];
    const origins = sources.length ? sources : teams.map(team => team.lead);
    const posts = new Set([...world.points, ...sources]);
    for (const post of posts) {
      if (post.locked) continue;
      const owned = post.side >= 0 && world.ally(side, post.side);
      const contested = post.taker >= 0 && !world.ally(side, post.taker);
      const last = owned && sources.length === 1 && sources[0] === post;
      let pressure = 0;
      for (const contact of contacts) {
        if (distance(contact, post) < 350) pressure += contact.foot ? 1 : 2;
      }
      const losses = recent.filter(loss => distance(post, loss) < 420).length;
      if (owned) {
        const priority = (last ? 6 : post.reinforce ? 2 : 0) + (contested ? 8 : 0) + pressure + Math.min(3, losses);
        defending.push({ post, priority, pressure, contested, last });
      } else {
        const travel = nearestDistance(post, origins);
        const score = (post.reinforce ? 3 : 1) + (post.taker === side ? 3 : 0) - travel / 900 -
          Math.max(0, pressure - vehicles.length * 2) * 0.35 - Math.min(6, losses) * 0.85;
        attacking.push({ post, score, losses });
      }
    }
    defending.sort((first, second) => second.priority - first.priority);
    const primary = this.chooseAttack(attacking, previous, now);
    const emergency = defending.find(entry => entry.contested || entry.pressure > 0);
    const reserve = !urgent && teams.length >= 4 && !emergency && defending.length > 0 && !shooter.standSince?.size;
    const plan = {
      primary, since: previous?.primary === primary ? previous.since : now,
      avoid: previous?.avoid, avoidUntil: previous?.avoidUntil,
      urgent, regroup, supplied, reserve: null,
      priority: emergency?.post || primary || defending[0]?.post
    };
    this.plans.set(side, plan);
    const free = new Set(teams);
    const assign = (post, role) => {
      let chosen = null;
      let best = Infinity;
      for (const team of free) {
        if (!shooter.canGo(team, post)) continue;
        const cost = distance(team.lead, post) - (team.post === post ? 240 : 0) -
          (role === 'defend' && team === previous?.reserve ? 350 : 0);
        if (cost < best) {
          chosen = team;
          best = cost;
        }
      }
      if (!chosen) return null;
      shooter.task(chosen, role, post, null);
      free.delete(chosen);
      return chosen;
    };

    // Rescue a contested deployment point before dividing the remaining teams.
    for (const entry of defending) {
      if (!entry.pressure && !entry.contested) continue;
      const crisis = entry.last && (entry.contested || entry.pressure >= 4);
      const budget = crisis || !primary || (entry.contested && !urgent) ? free.size : Math.max(0, free.size - 1);
      const request = 1 + Math.floor(entry.pressure / 4) + Number(entry.contested) + Number(crisis);
      for (let i = 0; i < Math.min(request, budget); i++) if (!assign(entry.post, 'defend')) break;
    }
    if (reserve && free.size > 1) plan.reserve = assign(defending[0].post, 'defend');
    if (regroup && defending.length && free.size > 2) assign(defending[0].post, 'defend');
    if (free.size >= 3) this.hunt(free, contacts);

    // Keep a main effort together and use the spare squads for a second
    // objective. Late in the match commit the reserve to the main objective.
    if (primary) {
      const count = urgent ? free.size : Math.min(free.size, Math.max(2, Math.ceil(free.size * 0.6)));
      for (let i = 0; i < count; i++) if (!assign(primary, 'attack')) break;
      const secondary = attacking.find(candidate => candidate.post !== primary && candidate.post !== plan.avoid);
      if (secondary) {
        while (free.size) if (!assign(secondary.post, 'attack')) break;
      }
    }
    for (const team of free) {
      const target = attacking.find(entry => shooter.canGo(team, entry.post) && entry.post !== plan.avoid);
      const guard = defending.find(entry => shooter.canGo(team, entry.post));
      if (target) shooter.task(team, 'attack', target.post, null);
      else if (guard && !shooter.standSince?.size) shooter.task(team, 'defend', guard.post, null);
      else shooter.task(team, 'push', null, null);
    }
  }

  chooseAttack(candidates, previous, now) {
    const current = candidates.find(entry => entry.post === previous?.primary);
    if (current && candidates.length > 1 && now - previous.since >= 12 && current.losses >= 3) {
      previous.avoid = current.post;
      previous.avoidUntil = now + 18;
    }
    if (previous && (previous.avoidUntil <= now || candidates.length <= 1)) previous.avoid = null;
    const rank = entry => entry.score + (entry === current ? 1.5 : 0) - (entry.post === previous?.avoid ? 100 : 0);
    candidates.sort((first, second) => rank(second) - rank(first));
    return candidates[0]?.post || null;
  }

  hunt(free, contacts) {
    const armor = contacts.filter(contact => !contact.foot && (contact.kind === 'VEHICLE' || contact.kind === 'AIR'));
    if (!armor.length) return;
    let hunter = null;
    let best = 0;
    for (const team of free) {
      const count = team.mates.filter(member => this.shooter.antiArmor(member)).length;
      if (count > best || (count === best && count && team.role === 'hunt')) {
        hunter = team;
        best = count;
      }
    }
    if (!hunter) return;
    const prey = armor.reduce((first, second) => distance(first, hunter.lead) < distance(second, hunter.lead) ? first : second);
    this.shooter.task(hunter, 'hunt', null, prey);
    free.delete(hunter);
  }

  spawnPoint(side, sources) {
    const objective = this.plans.get(side)?.priority;
    if (!objective) return sources[Math.floor(Math.random() * sources.length)];
    return sources.reduce((first, second) => distance(first, objective) <= distance(second, objective) ? first : second);
  }

  // A group lasts only while it shares a post. Keep existing partners in
  // preference to nearby replacements, with room for a second infantry squad.
  coordinate(teams, vehicles, previous) {
    const shooter = this.shooter;
    const eligible = teams.filter(team => team.post && !shooter.shelterOf(team.lead) && shooter.isBot(team.lead.squad));
    const groups = [];
    for (const { vehicle, role } of vehicles) {
      const old = previous.get(vehicle);
      const blocked = this.blockedEscorts.get(vehicle);
      let chosen = null;
      let best = Infinity;
      for (const team of eligible) {
        if (this.groups.has(team)) continue;
        if (blocked?.post === team.post && blocked.until > shooter.world.time) continue;
        const kept = old?.post === team.post && old.teams.includes(team);
        const separation = distance(team.lead, vehicle);
        if (separation > (kept ? 900 : 600)) continue;
        const priority = this.plans.get(team.side).priority === team.post;
        const cost = separation - (kept ? 450 : 0) - (priority ? 180 : 0);
        if (cost < best) {
          chosen = team;
          best = cost;
        }
      }
      if (!chosen) continue;
      const group = {
        vehicle, role, post: chosen.post, teams: [chosen],
        moveAt: old?.post === chosen.post ? old.moveAt : 0
      };
      this.groups.set(chosen, group);
      this.vehicleGroups.set(vehicle, group);
      groups.push(group);
    }
    for (const team of eligible) {
      if (this.groups.has(team)) continue;
      let nearest = null;
      let gap = 450;
      for (const group of groups) {
        if (group.post !== team.post || group.teams.length >= 2) continue;
        const separation = distance(team.lead, group.vehicle);
        if (separation < gap) {
          nearest = group;
          gap = separation;
        }
      }
      if (nearest) {
        nearest.teams.push(team);
        this.groups.set(team, nearest);
      }
    }
  }

  flank(team) {
    const group = this.groups.get(team);
    if (!group || group.post !== team.post || !this.available(group.vehicle)) return team.n % 2 ? 1 : -1;
    return group.teams[0] === team ? 1 : -1;
  }

  // Walkers and tanks can fall behind on a long move. Shorten the next
  // infantry move while they catch up, without waiting for a stopped driver.
  advance(team, leader, waypoint) {
    const group = this.groups.get(team);
    if (!group || group.post !== team.post || !this.available(group.vehicle)) return waypoint;
    if (group.role !== 'walker' && group.role !== 'heavy') return waypoint;
    const vehicle = group.vehicle;
    if (!(vehicle.v >= 2) || distance(vehicle, team.post) < distance(leader, team.post) + 115) return waypoint;
    const length = distance(leader, waypoint);
    if (length <= 120) return waypoint;
    const fraction = 120 / length;
    const x = leader.x + (waypoint.x - leader.x) * fraction;
    const y = leader.y + (waypoint.y - leader.y) * fraction;
    return this.shooter.world.clear(leader.x, leader.y, x, y, (leader.need & ~3) | 1) ? { x, y } : waypoint;
  }

  // Follow the moving formation instead of driving straight to its flag.
  // Local reactions, repairs and direct orders have priority over regrouping.
  follow(vehicle, state, now) {
    const group = this.vehicleGroups.get(vehicle);
    if (!group || !this.available(vehicle)) return false;
    const shooter = this.shooter;
    const team = group.teams.find(candidate => candidate.post === group.post && shooter.isBot(candidate.lead.squad));
    if (!team) return false;
    if (now < group.moveAt) return true;
    const world = shooter.world;
    const leader = team.lead;
    const post = group.post;
    const direction = Math.atan2(post.y - leader.y, post.x - leader.x);
    const remaining = distance(leader, post);
    const ahead = group.role === 'artillery' ? -Math.min(300, vehicle.range * 0.55) :
      Math.min(remaining, group.role === 'speeder' ? 210 : 100);
    const width = (vehicle.hitRadius || 12) + (group.teams.length === 2 ? 30 : 65);
    const x = leader.x + Math.cos(direction) * ahead;
    const y = leader.y + Math.sin(direction) * ahead;
    const destination = shooter.destOf(vehicle);
    group.moveAt = now + 2;
    for (const side of [-1, 1, 0]) {
      const spot = world.nearestOpen(x - Math.sin(direction) * width * side, y + Math.cos(direction) * width * side, vehicle.need);
      if (!spot || distance(spot, { x, y }) > width + 60) continue;
      if (world.reaches && !world.reaches(vehicle.x, vehicle.y, spot.x, spot.y, vehicle.need)) continue;
      state.later = null;
      if (distance(vehicle, spot) < 70) {
        if (destination && distance(destination, spot) > 160) world.stop(vehicle.squad);
        return true;
      }
      if (destination && distance(destination, spot) < 100) return true;
      if (shooter.vorder(vehicle.squad, spot.x, spot.y) !== false) return true;
    }
    // A formation on a foot-only route must never hold up its escort.
    this.blockedEscorts.set(vehicle, { post: group.post, until: now + 12 });
    this.vehicleGroups.delete(vehicle);
    for (const member of group.teams) this.groups.delete(member);
    return false;
  }
}
