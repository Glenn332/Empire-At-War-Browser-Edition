const distance = (first, second) => Math.hypot(first.x - second.x, first.y - second.y);

// How long a loss is remembered for the script (s), and how far ahead it is told of soldiers on their way.
const LOSS_AGE = 30;
const SOON = 5;
const ROLES = { attack: 'Attack', defend: 'Defend', hunt: 'Hunt', push: 'Advance' };

// The squads of a land battle, one of these per battle and only on the host. The mode's script decides what every squad
// does (On_Command_Squads, scriptorders.js). This describes the battle to it, and leads vehicles along with the squads.
// Opponent positions come from the same short-lived reports as infantry.
export class GroundCommand {
  constructor(shooter) {
    this.shooter = shooter;
    this.priority = new Map();
    this.losses = new Map();
    this.groups = new Map();
    this.vehicleGroups = new Map();
    this.blockedEscorts = new WeakMap();
    this.postIds = new WeakMap();
    this.postCount = 0;
    // what the script is told about at the moment, by its number
    this.told = { teams: new Map(), posts: new Map(), contacts: [] };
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
      const vehicles = [];
      for (const squad of shooter.crewed) {
        const vehicle = squad.members[0];
        if (squad.side !== side || !this.available(vehicle)) continue;
        const role = shooter.tactics.vehicleRole(vehicle);
        if (role !== 'transport') vehicles.push({ vehicle, role });
      }
      this.command(side, teams, vehicles);
      this.coordinate(teams, vehicles, previous);
    }
  }

  // Asks the script for orders. A squad it leaves without any advances.
  command(side, teams, vehicles) {
    const { world, game } = this.shooter;
    game.scripts?.host?.modes?.command('On_Command_Squads', world.sidePlayers[side], this.describe(side, teams, vehicles));
    for (const team of teams) if (!team.role) this.shooter.task(team, 'push', null, null);
  }

  idOf(post) {
    if (!this.postIds.has(post)) this.postIds.set(post, ++this.postCount);
    return this.postIds.get(post);
  }

  describe(side, teams, vehicles) {
    const shooter = this.shooter;
    const world = shooter.world;
    const now = world.time;
    const sources = shooter.points(side);
    const posts = [...new Set([...world.points, ...sources])];
    const contacts = shooter.tactics.contacts(side, now).filter(contact => !contact.structure);
    const losses = (this.losses.get(side) || []).filter(loss => now - loss.time < LOSS_AGE);
    this.losses.set(side, losses);
    this.told = { teams: new Map(teams.map(team => [team.n, team])), posts: new Map(posts.map(post => [this.idOf(post), post])), contacts };
    const tickets = shooter.tickets?.[side] ?? Infinity;
    const starting = shooter.conquest?.start?.get(side) || shooter.ticketStart || 150;
    return {
      Squads: teams.map(team => ({
        Id: team.n, X: team.lead.x, Y: team.lead.y, Size: team.mates.length, Role: ROLES[team.role],
        Point: team.post ? this.idOf(team.post) : undefined,
        Anti_Armor: team.mates.filter(member => shooter.antiArmor(member)).length,
        // the points it could not get to
        Avoids: posts.filter(post => !shooter.canGo(team, post)).map(post => this.idOf(post))
      })),
      Points: posts.map(post => ({
        Id: this.idOf(post), X: post.x, Y: post.y,
        Owned: post.side >= 0 && !!world.ally(side, post.side),
        Locked: !!post.locked,
        Reinforcements: !!post.reinforce,
        Source: sources.includes(post),
        Enemy_Taking: post.taker >= 0 && !world.ally(side, post.taker),
        We_Are_Taking: post.taker === side
      })),
      Contacts: contacts.map((contact, place) => ({ Id: place + 1, X: contact.x, Y: contact.y, Kind: contact.kind, Soldier: !!contact.foot })),
      Losses: losses.map(loss => ({ X: loss.x, Y: loss.y, Age: now - loss.time })),
      Vehicles: vehicles.length,
      Tickets_Left: tickets / starting,
      Incoming: (shooter.spawningN?.[side] || 0) + (shooter.respawns?.[side]?.filter(time => time <= now + SOON).length || 0),
      Supplied: tickets > 0 && sources.length > 0 && !world.planetary?.cutOff(side),
      Last_Stand: !!shooter.finalStand
    };
  }

  // An order of the script (scriptorders.js), by the numbers it was told. A squad that is gone needs none.
  order(squad, role, place) {
    const team = this.told.teams.get(squad);
    if (!team) return;
    const post = role === 'attack' || role === 'defend' ? this.told.posts.get(place) : null;
    const prey = role === 'hunt' ? this.told.contacts[place - 1] : null;
    if (role !== 'push' && !post && !prey) throw new Error('no such ' + (role === 'hunt' ? 'contact' : 'point'));
    this.shooter.task(team, role, post, prey);
  }

  rally(side, place) {
    this.priority.set(side, this.told.posts.get(place));
  }

  spawnPoint(side, sources) {
    const objective = this.priority.get(side);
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
        const priority = this.priority.get(team.side) === team.post;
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
