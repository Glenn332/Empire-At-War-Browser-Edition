// The ship's own hardpoints decide which compartments are worth boarding.
// Keep progress on the ship, independent of the pilot or a rebuilt model.
const records = new WeakMap();
const systems = [
  ['HARD_POINT_SHIELD_GENERATOR', 'Shields'],
  ['HARD_POINT_ENGINE', 'Propulsion'],
  ['HARD_POINT_FIGHTER_BAY', 'Flight control'],
  ['HARD_POINT_GRAVITY_WELL', 'Gravity well']
];

export function boardingRecord(ship) {
  if (records.has(ship)) return records.get(ship);
  const targets = [];
  const parts = ship.hardpoints.filter(part => part.destroyable);
  const groups = new Map(systems);
  for (const part of parts) {
    if (!groups.has(part.kind))
      groups.set(
        part.kind,
        part.kind
          .replace(/^HARD_POINT_(WEAPON_)?/, '')
          .replaceAll('_', ' ')
          .toLowerCase() || 'Power relay'
      );
  }
  for (const [kind, name] of groups) {
    const members = parts.filter(part => part.kind === kind);
    if (members.length) targets.push({ name, members });
    if (targets.length === 3) break;
  }
  if (!targets.length) targets.push({ name: 'Reactor', members: [], disabled: false });
  const record = { targets, defeated: new Set() };
  records.set(ship, record);
  return record;
}

export function disabled(target) {
  return target.members.length ? target.members.every(part => !part.alive) : target.disabled;
}

export function sabotage(world, ship, fighter, target) {
  if (
    ship.dead ||
    ship.hyper ||
    ship.limbo ||
    ship.invulnerable ||
    fighter.dead ||
    ship.player.team === fighter.player.team ||
    disabled(target) ||
    !boardingRecord(ship).targets.includes(target) ||
    world.cheatFlags?.isGodlike(ship, ship.player)
  )
    return false;
  if (!target.members.length) {
    const before = ship.health;
    world.damage(ship, ship.maxHealth * 0.25, {
      shields: false,
      damageType: 'Damage_Default',
      attacker: fighter,
      from: fighter,
      x: ship.x,
      y: ship.y,
      z: ship.z
    });
    target.disabled = ship.health < before || ship.dead;
    return target.disabled;
  }
  for (const part of target.members) if (part.alive) world.destroyHardpoint(ship, part, fighter);
  if (ship.hpDies && !ship.hardpoints.some(part => part.destroyable && part.alive)) {
    ship.health = 0;
    world.kill(ship, fighter);
  } else world.damageProxies(ship);
  return true;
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
