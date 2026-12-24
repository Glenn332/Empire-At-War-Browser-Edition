import { controlRulesOf } from './controlrules.js';

// The ship's own hardpoints are the systems worth boarding for. The mode's script chooses which of them get a console
// and what happens to the ship when one is destroyed (On_Choose_Consoles, On_Console_Destroyed). Keep progress on the ship, independent of the pilot or a rebuilt model.
const records = new WeakMap();

// The pilot and parked craft share a life. Only the boarding encounter can
// end it while the fighter is sheltered inside the hull.
const parked = new WeakSet();
export function shelterFighter(fighter) {
  const targetable = fighter.targetableUnit;
  parked.add(fighter);
  fighter.targetableUnit = false;
  return () => {
    parked.delete(fighter);
    fighter.targetableUnit = targetable;
  };
}

export function sheltered(fighter) {
  return parked.has(fighter);
}

// The rooms have places for this many consoles (floorPlan).
const MOST_CONSOLES = 3;
// The console of a ship without systems that can be destroyed, and what it costs the hull.
const REACTOR = 'Reactor';
const REACTOR_DAMAGE = 0.25;

const kindName = kind =>
  kind
    .replace(/^HARD_POINT_(WEAPON_)?/, '')
    .replaceAll('_', ' ')
    .toLowerCase() || 'Power relay';

const partsOf = (ship, kind) => ship.hardpoints.filter(part => part.destroyable && part.kind === kind);

// The systems of a ship that can be destroyed, as a script sees them.
function systemsOf(ship) {
  const kinds = new Set(ship.hardpoints.filter(part => part.destroyable).map(part => part.kind));
  return [...kinds].map(Kind => ({ Kind, Name: kindName(Kind), Count: partsOf(ship, Kind).length }));
}

// The consoles for a list of { Kind, Name }: one for each system the ship has, or its reactor when there is none.
function consolesFor(ship, wanted, strength) {
  const targets = [];
  for (const { Kind: kind, Name: name } of wanted) {
    const members = partsOf(ship, kind);
    if ((!members.length && kind !== REACTOR) || targets.some(target => target.kind === kind)) continue;
    targets.push({ kind, name: name ?? (members.length ? kindName(kind) : REACTOR), members, disabled: false, health: strength, strength });
    if (targets.length === MOST_CONSOLES) break;
  }
  return targets.length ? targets : [{ kind: REACTOR, name: REACTOR, members: [], disabled: false, health: strength, strength }];
}

export function boardingRecord(ship, world) {
  if (records.has(ship)) return records.get(ship);
  const systems = systemsOf(ship);
  const wanted = world?.scripts?.modes?.chooseConsoles(ship, systems) || systems;
  const record = { targets: consolesFor(ship, wanted, controlRulesOf(world).values.Console_Hits), defeated: new Set() };
  records.set(ship, record);
  return record;
}

// The consoles as the host of a multiplayer battle chose them, for a page that runs no scripts.
export const consoleRows = record => record.targets.map(({ kind, name, strength }) => [kind, name, strength]);

export function takeConsoles(ship, rows) {
  const record = boardingRecord(ship);
  const valid = Array.isArray(rows) ? rows.filter(row => Array.isArray(row) && Number.isFinite(row[2]) && row[2] > 0) : [];
  if (!valid.length) return record;
  const wanted = valid.map(([kind, name]) => ({ Kind: String(kind), Name: String(name).slice(0, 80) }));
  record.targets = consolesFor(ship, wanted, valid[0][2]);
  return record;
}

export function disabled(target) {
  return target.disabled || (target.members.length > 0 && target.members.every(part => !part.alive));
}

function protectedSystem(world, ship, fighter, target) {
  return !!(
    ship.dead ||
    ship.hyper ||
    ship.limbo ||
    ship.invulnerable ||
    fighter.dead ||
    ship.player.team === fighter.player.team ||
    disabled(target) ||
    !boardingRecord(ship).targets.includes(target) ||
    world.cheatFlags?.isGodlike(ship, ship.player)
  );
}

export function sabotage(world, ship, fighter, target) {
  if (protectedSystem(world, ship, fighter, target)) return false;
  const { kind, name } = target;
  if (!world.scripts?.modes?.consoleDestroyed(ship, { Kind: kind, Name: name }, fighter)) {
    if (target.members.length) destroySystem(world, ship, kind, fighter);
    else damageHull(world, ship, REACTOR_DAMAGE, fighter);
  }
  // a console stays broken when a script leaves the system itself alone
  if (!disabled(target)) target.disabled = true;
  return true;
}

export function damageHull(world, ship, share, fighter) {
  if (ship.dead) return;
  world.damage(ship, ship.maxHealth * share, {
    shields: false,
    damageType: 'Damage_Default',
    attacker: fighter,
    from: fighter,
    x: ship.x,
    y: ship.y,
    z: ship.z
  });
}

// Destroys every hardpoint of a kind. A ship that lives by its hardpoints is lost with the last one.
export function destroySystem(world, ship, kind, fighter) {
  if (ship.dead) return;
  const alive = partsOf(ship, kind).filter(part => part.alive);
  if (!alive.length) return;
  for (const part of alive) world.destroyHardpoint(ship, part, fighter);
  if (ship.dead) return;
  if (ship.hpDies && !ship.hardpoints.some(part => part.destroyable && part.alive)) {
    ship.health = 0;
    world.kill(ship, fighter);
  } else world.damageProxies(ship);
}

// Coordinates are in crew heights. Every open cell shares its floor plan
// with movement, camera clipping, line of sight and the deck diagram.
export function floorPlan(count) {
  const cells = [
    [0, 0],
    [4, 0],
    [8, 0],
    [12, 0],
    [16, 0]
  ];
  const terminals = [{ x: 17.45, y: 0, yaw: Math.PI }];
  for (let index = 1; index < count; index++) {
    const side = index === 1 ? 1 : -1;
    const x = side === 1 ? 4 : 12;
    cells.push([x, side * 4], [x, side * 8]);
    terminals.push({ x, y: side * 9.45, yaw: (-side * Math.PI) / 2 });
  }
  const walls = [];
  for (const [x, y] of cells) {
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1]
    ]) {
      if (cells.some(([cx, cy]) => cx === x + dx * 4 && cy === y + dy * 4)) continue;
      walls.push({ x: x + dx * 2, y: y + dy * 2, dx, dy });
    }
  }
  return { cells, walls, terminals };
}

// Return the distance to the first wall, or the end of the ray.
export function trace(plan, from, dx, dy, limit, margin = 0) {
  for (const wall of plan.walls) {
    const speed = wall.dx * dx + wall.dy * dy;
    if (speed <= 0.00001) continue;
    const distance = ((wall.x - from.x) * wall.dx + (wall.y - from.y) * wall.dy - margin) / speed;
    if (distance < -0.00001 || distance >= limit) continue;
    const across = wall.dx ? from.y + dy * distance - wall.y : from.x + dx * distance - wall.x;
    if (Math.abs(across) <= 2 + margin) limit = Math.max(0, distance);
  }
  return limit;
}

export function moveInside(plan, actor, x, y) {
  actor.x += x * trace(plan, actor, x, 0, 1, 0.38);
  actor.y += y * trace(plan, actor, 0, y, 1, 0.38);
  for (const terminal of plan.terminals) {
    const dx = actor.x - terminal.x,
      dy = actor.y - terminal.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 0.72 && distance > 0) {
      actor.x = terminal.x + (dx * 0.72) / distance;
      actor.y = terminal.y + (dy * 0.72) / distance;
    }
  }
}

export function canSee(plan, from, to) {
  return trace(plan, from, to.x - from.x, to.y - from.y, 1) === 1;
}

const distance = (first, second) => Math.hypot(first.x - second.x, first.y - second.y);
export function accessPoint(deck, index) {
  const slot = deck.slots[index];
  const side = Math.sign(slot.y);

  // The gap between two pad markings is clear even on short ships.
  const neighbor = deck.slots
    .filter(other => other.y === slot.y && other !== slot)
    .sort((first, second) => Math.abs(first.x - slot.x) - Math.abs(second.x - slot.x))[0];
  return { x: neighbor ? (slot.x + neighbor.x) / 2 : 0, y: side * deck.span * 0.86 };
}

export function makeGuard(index, terminal, strength) {
  return {
    index,
    strength,
    health: strength,
    cooldown: 1.6,
    warning: 0,
    x: index ? terminal.x : 10,
    y: index ? Math.sign(terminal.y) * 5 : 0,
    patrol: 1
  };
}

export function damageConsole(world, ship, fighter, index, damage) {
  const target = boardingRecord(ship).targets[index];
  if (!target || protectedSystem(world, ship, fighter, target)) return false;
  if (target.health <= damage) {
    if (!sabotage(world, ship, fighter, target)) return false;
    target.health = 0;
  } else target.health -= damage;
  return true;
}

// The housing extends along the wall and projects into the corridor.
function terminalContact(terminal, origin, aim, limit) {
  const horizontal = terminal.y === 0;
  let start = 0;
  for (const [axis, center, extent] of [
    ['x', terminal.x, horizontal ? 0.35 : 0.91],
    ['y', terminal.y, horizontal ? 0.91 : 0.35],
    ['z', 1.12, 1.12]
  ]) {
    const offset = center - origin[axis],
      speed = aim[axis];
    if (Math.abs(speed) < 1e-6) {
      if (Math.abs(offset) > extent) return Infinity;
      continue;
    }
    const middle = offset / speed,
      half = extent / Math.abs(speed);
    start = Math.max(start, middle - half);
    limit = Math.min(limit, middle + half);
    if (start > limit) return Infinity;
  }
  return start;
}

export function launchDetonator(actor, aim) {
  return { x: actor.x, y: actor.y, z: 0.81, vx: aim.x * 9, vy: aim.y * 9, vz: aim.z * 9 + 2.7, fuse: 1.35 };
}

// Use the same short steps for the throw preview and both simulations.
export function advanceDetonator(plan, charge, seconds) {
  while (seconds > 0 && charge.fuse > 0) {
    const step = Math.min(seconds, charge.fuse, 1 / 60);
    charge.fuse -= step;
    seconds -= step;
    const distance = trace(plan, charge, charge.vx, charge.vy, step, 0.065);
    charge.x += charge.vx * distance;
    charge.y += charge.vy * distance;
    if (distance < step) charge.vx = charge.vy = 0;
    charge.vz -= 10 * step;
    charge.z += charge.vz * step;
    if (charge.z > 2.12) {
      charge.z = 2.12;
      charge.vz = -charge.vz * 0.35;
    }
    if (charge.z < 0.065) {
      charge.z = 0.065;
      charge.vz *= -0.34;
      charge.vx *= 0.55;
      charge.vy *= 0.55;
    }
  }
  return charge.fuse <= 0;
}

export function blast(plan, charge, owner, actors, hitTerminal, hitActor) {
  const exposed = point => distance(point, charge) < 3 && canSee(plan, charge, point);
  plan.terminals.forEach((terminal, index) => {
    if (exposed(terminal)) hitTerminal(index);
  });
  for (const actor of actors)
    if (actor.health && (actor === owner || owner.team === undefined || actor.team !== owner.team) && exposed(actor)) hitActor(actor);
}

export function shotContact(plan, foot, origin, aim, actors) {
  let range = trace(plan, origin, aim.x, aim.y, 30);
  if (aim.z > 0) range = Math.min(range, (2.3 - origin.z) / aim.z);
  if (aim.z < 0) range = Math.min(range, -origin.z / aim.z);
  let terminalIndex = -1;
  for (const [index, terminal] of plan.terminals.entries()) {
    const contact = terminalContact(terminal, origin, aim, range);
    if (contact < range && canSee(plan, foot, terminal)) {
      range = contact;
      terminalIndex = index;
    }
  }
  let victim = null;
  for (const guard of actors) {
    if (guard === foot || (guard.team === foot.team && foot.team !== undefined) || !guard.health || !canSee(plan, foot, guard)) continue;
    const along = ((guard.x - origin.x) * aim.x + (guard.y - origin.y) * aim.y) / (aim.x ** 2 + aim.y ** 2);
    if (along < 0 || along >= range) continue;
    const height = origin.z + aim.z * along;
    if (height < 0 || height > 1.12 || Math.hypot(origin.x + aim.x * along - guard.x, origin.y + aim.y * along - guard.y) > 0.34) continue;
    range = along;
    victim = guard;
  }

  return { range, victim, terminalIndex: victim ? -1 : terminalIndex };
}

export function advanceGuard(plan, guard, attackers, seconds, rules, fire) {
  let foot = null;
  let closest = 14;
  for (const actor of attackers) {
    const gap = distance(guard, actor);
    if (actor.health && gap < closest && canSee(plan, guard, actor)) {
      foot = actor;
      closest = gap;
    }
  }
  const visible = !!foot;
  const destination = visible
    ? foot
    : guard.index
      ? { x: guard.x, y: Math.sign(plan.terminals[guard.index].y) * (guard.patrol > 0 ? 7 : 1.4) }
      : { x: guard.patrol > 0 ? 15 : 7, y: 0 };
  const angle = Math.atan2(destination.y - guard.y, destination.x - guard.x);
  const gap = distance(guard, destination);
  const moving = gap > (visible ? 5 : 0.18);
  if (moving) {
    const speed = seconds * (visible ? 1.25 : 0.8);
    moveInside(plan, guard, speed * Math.cos(angle), speed * Math.sin(angle));
  } else if (!visible) guard.patrol *= -1;

  guard.angle = angle;
  guard.moving = moving;
  if (!visible) {
    guard.cooldown = 1.15;
    guard.warning = 0;
  } else if (guard.warning > 0) {
    guard.warning -= seconds;
    if (guard.warning <= 0) {
      fire(guard, guard.aim);

      for (const target of attackers)
        if (distance(guard.aim, target) < 0.48 && canSee(plan, guard, target)) {
          target.health = Math.max(0, target.health - rules.Guard_Damage);
        }
      guard.cooldown = rules.Guard_Fire_Delay;
    }
  } else if ((guard.cooldown -= seconds) <= 0) {
    guard.warning = 0.48;
    guard.aim = { x: foot.x, y: foot.y, z: 0.66 };
  }
}
