// Ships a mode's script flies itself (Fleet.Fly and Fleet.Jump_Out in fleetscript.js): straight for a place at a height
// of their own, through whatever the game would steer around, and out of the battle by hyperspace.
const TAU = Math.PI * 2;
const SPOOL = 5; // seconds a leaving ship gathers way before it jumps
const SPOOL_PACE = 4; // and how much faster than its cruise it gets
const JUMP_TIME = 0.6; // seconds the jump itself is seen
const JUMP_SPEED = 9000;

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const turnTo = (from, to) => {
  const turn = (to - from) % TAU;
  return turn > Math.PI ? turn - TAU : turn < -Math.PI ? turn + TAU : turn;
};

// Whether a hit would take the last hardpoint of a ship that dies with it.
export function onLastHardpoint(ship, hit) {
  const part = hit?.route;
  return !!part?.destroyable && ship.hpDies && !ship.hardpoints.some(hardpoint => hardpoint !== part && hardpoint.destroyable && hardpoint.alive);
}

export function setCourse(ship, { x, y, z, speed }) {
  ship.scriptCourse = { x, y, z, speed, leaving: -1 };
}

// Sends a ship out of the battle. It is no loss for its side.
export function jumpOut(ship) {
  const course = (ship.scriptCourse ||= { x: ship.x, y: ship.y, z: ship.z, speed: ship.maxSpeed, leaving: -1 });
  if (course.leaving < 0) course.leaving = 0;
}

function leave(world, ship, course, dt) {
  course.leaving += dt;
  if (course.leaving < SPOOL) {
    ship.speed = course.speed * (1 + (SPOOL_PACE - 1) * (course.leaving / SPOOL));
    return true;
  }
  if (!course.gone) {
    course.gone = ship.invulnerable = true;
    ship.targetableUnit = false;
  }
  ship.speed = JUMP_SPEED;
  if (course.leaving < SPOOL + JUMP_TIME) return true;
  world.removeUnit(ship);
  world.recountPop();
  return false;
}

export function flyCourse(world, ship, dt) {
  const course = ship.scriptCourse,
    away = Math.hypot(course.x - ship.x, course.y - ship.y);
  let climb = 0;
  if (course.leaving >= 0) {
    if (!leave(world, ship, course, dt)) return;
  } else {
    if (away > 1) ship.heading += clamp(turnTo(ship.heading, Math.atan2(course.y - ship.y, course.x - ship.x)), -ship.turnRate * dt, ship.turnRate * dt);
    const wanted = away > Math.max(5, course.speed * dt) ? course.speed : 0;
    ship.speed += clamp(wanted - ship.speed, -ship.deceleration * dt, ship.accel * dt);
    // it reaches the height it was given as it reaches the place
    if (away > 1) climb = clamp(((course.z - ship.z) / away) * ship.speed, -ship.speed, ship.speed);
  }
  ship.going = ship.speed > 1;
  ship.x += Math.cos(ship.heading) * ship.speed * dt;
  ship.y += Math.sin(ship.heading) * ship.speed * dt;
  ship.z += climb * dt;
  if (!(course.leaving >= SPOOL)) {
    ship.x = clamp(ship.x, world.min.x, world.max.x);
    ship.y = clamp(ship.y, world.min.y, world.max.y);
  }
  ship.syncObj();
}
