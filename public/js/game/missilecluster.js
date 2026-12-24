// The ability MISSILE_CLUSTER, which a mod can give a craft: a handful of light missiles that leave one after another,
// fanned out a little, and go for the enemy craft ahead of it, the nearest first. No type of the game has it.
import { db } from '../gamedata.js';

const DEGREES = Math.PI / 180;
const FAN = { side: 0.08, sideStep: 0.05, up: 0.12, level: 0.03 }; // radians off the way to the target

// What the missiles of a craft with numbers of its own (craftfit.js) do to craft, as a share of what they do to ships.
export const missileShareAtCraft = ({ numbers }) => (numbers?.Missile_Damage && numbers.Missile_Damage_To_Craft ? numbers.Missile_Damage_To_Craft / numbers.Missile_Damage : 1);

const readCluster = node => ({
  shot: db.type(node.val('Projectile')) || db.type('Proj_Ship_Concussion_Missile'),
  count: Math.min(40, Math.max(1, Math.round(node.num('Missiles', 8)))),
  range: node.num('Effective_Radius', 1100),
  least: Math.cos(node.num('Cone', 40) * DEGREES),
  targets: Math.max(1, Math.round(node.num('Most_Targets', 4))),
  each: Math.max(1, Math.round(node.num('Missiles_Each', 4))),
  gap: Math.max(0, node.num('Seconds_Between', 0.09)),
  damage: node.num('Damage_To_Craft', 0)
});

function wayTo(craft, target) {
  const x = target.x - craft.x,
    y = target.y - craft.y,
    z = (target.z || 0) - (craft.z || 0);
  return { x, y, z, far: Math.hypot(x, y, z) || 1 };
}

function isAhead(craft, { x, y, z, far }, least) {
  const level = Math.cos(craft.pitch || 0),
    along = x * Math.cos(craft.heading) * level + y * Math.sin(craft.heading) * level + z * Math.sin(craft.pitch || 0);
  return along > least * far;
}

// The craft ahead a cluster goes for, the nearest first.
export function clusterTargets(world, craft, { range, least, targets }) {
  return world.units
    .filter(other => other.isFighter && !other.dead && !other.hyper && !other.cloaked && other.player.id >= 0 && other.player.team !== craft.player.team && !world.jammed(other))
    .map(other => ({ other, way: wayTo(craft, other) }))
    .filter(({ way }) => way.far < range && isAhead(craft, way, least))
    .sort((one, two) => one.way.far - two.way.far)
    .slice(0, targets)
    .map(({ other }) => other);
}

function fireOne(world, craft, target, cluster, number) {
  if (craft.dead || target.dead) return;
  const { x, y, z, far } = wayTo(craft, target),
    side = (number % 2 ? 1 : -1) * (FAN.side + FAN.sideStep * (number >> 1)),
    yaw = Math.atan2(y, x) + side,
    pitch = Math.asin(z / far) + (number % 3 === 1 ? FAN.up : FAN.level),
    aimed = { x: Math.cos(yaw) * Math.cos(pitch), y: Math.sin(yaw) * Math.cos(pitch), z: Math.sin(pitch) };
  world.launch(cluster.shot, craft, target, null, craft.x, craft.y, craft.z, cluster.shot.str('Damage_Type'), new Map(), { aimed, damage: cluster.damage / missileShareAtCraft(craft) });
}

// cluster: its shot, count, how many go for each target, the gap between them in seconds and the damage to craft
export function fireCluster(world, craft, cluster, targets) {
  if (!cluster.shot) return;
  for (let number = 0; number < Math.min(cluster.count, targets.length * cluster.each); number++) {
    const target = targets[number % targets.length];
    world.delayed(number * cluster.gap, craft.x, craft.y, craft.z, () => fireOne(world, craft, target, cluster, number));
  }
}

export function fireMissileCluster(world, craft, node) {
  const cluster = readCluster(node);
  fireCluster(world, craft, cluster, clusterTargets(world, craft, cluster));
}
