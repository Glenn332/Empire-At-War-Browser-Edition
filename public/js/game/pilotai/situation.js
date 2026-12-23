// What the pilot AI is told about a battle, and what it keeps between steps. Whoever runs a battle (the "host": for this
// engine, ../sfpilotadapter.js) fills these records in once a step and reads each craft's decision back. They are plain
// values, made once for each thing and filled again, and they name nothing of the host's but `ref`, which the AI only
// carries for it.
//
// Units are the game's: places in world units, times in seconds, angles in radians, speeds in units a second.

export const STATE = {
  FORMATION: 'formation',
  DASH: 'dash',
  INTERCEPT: 'intercept',
  EXTEND: 'extend',
  EVADE: 'evade',
  ATTACK_RUN: 'attack_run',
  RETREAT: 'retreat'
};

// A craft, a ship, a station or a rock. The host fills in all but the last group for a craft, and for anything else those
// down to `arriveH`.
export class Body {
  constructor(ref) {
    this.ref = ref;
    this.isSquad = false;
    this.isFighter = false;
    this.isStation = false;
    this.id = 0;
    this.team = undefined; // whose side it is on (undefined: nobody's)
    this.neutral = false; // on a side nobody fights
    this.dead = false;
    this.jumping = false; // in a jump, in or out
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.heading = 0;
    this.pitch = 0;
    this.roll = 0;
    this.speed = 0;
    this.hitRadius = 0;
    // A ship's hull box: half its length, beam and height, and how high its middle is.
    this.hitA = 0;
    this.hitB = 0;
    this.hitC = 0;
    this.hitZ = 0;
    // A ship jumping in: where it will be, and its heading there.
    this.arriving = false;
    this.arriveX = 0;
    this.arriveY = 0;
    this.arriveH = 0;

    // A craft: its squadron and place in it (`pilotable`: it can be given a pilot's state, `flown`: a person flies it).
    this.squad = null;
    this.member = 0;
    this.pilotable = false;
    this.flown = false;
    this.cloaked = false;
    this.withdrawing = false; // ordered out of the battle
    this.maxSpeed = 0;
    this.turnRate = 0;
    this.health = 0; // hull and shields together
    this.fullHealth = 1;
    this.hitAt = -99; // when it was last hit...
    this.hitBy = null; // ...and by which craft
    this.role = null; // how its kind of craft is flown (roles.js)
    this.skill = null; // its pilot's difficulty: a row of the host's table (for this engine sfdifficulty.js)...
    this.skillVsHuman = null; // ...and the row while it deals with a person's craft
    this.pace = 1; // the share of maxSpeed it really reaches, how fast it turns, and its afterburner's size
    this.yaw = 1;
    this.tank = 1;
    this.course = null; // where it is going, when that is not where its nose points (a direction)
    this.cruising = false;
    // Filled in for a craft about to decide (host.look).
    this.strafe = 0; // how near it passes a ship, and how near it follows a craft (0: the usual)
    this.follow = 0;
    this.torpsReady = false; // it has torpedoes to drop on this run
    this.pressHome = false; // it flies right up to the ship it was sent at from the first, not only once on its run
    this.boostBlend = 0; // how much its boost shows (0 to 1). The AI moves it on
    this.sector = null; // its wingman pair's own Sector, if it has one

    // The AI's own.
    this.fg = null; // its pilot's state (newPilot)
    this.partner = null; // the craft it fights (the host may keep and set it)
    this.partnerWas = null;
    this.aimPart = undefined; // the part of a ship it goes for (undefined: not at one)
    this.listed = 0; // its place in the order of the battle's squadrons (keepApart)
    this.odds = null;
    this.oddsAt = -1;
    this.callFrom = -1; // the craft (by id) whose call for help is due, and the call
    this.callDue = null;
  }
}

// A squadron. `order` is the kind of its order ('attack', 'guard', 'move', 'idle'...; null: none) and `orderTarget` what
// it is for; `target` is what it is fighting. Both are a Body or a Squad.
export class Squad {
  constructor(ref) {
    this.ref = ref;
    this.isSquad = true;
    this.id = 0;
    this.team = undefined;
    this.neutral = false;
    this.dead = false;
    this.fighters = [];
    this.mode = undefined; // 'move', 'combat' or 'idle'
    this.direct = false; // a person leads it
    this.order = null;
    this.orderTarget = null;
    this.target = null;
    // Points ({ x, y, z }), or null: where on its target it aims, where it goes, the middle of where it waits, and the
    // leash it fights inside (with `r`, how far out it reaches).
    this.aim = null;
    this.goal = null;
    this.about = null;
    this.leash = null;

    // The AI's own: its wingman pairs, the enemy craft it goes looking for, the part of a ship it attacks, and whether its
    // craft decide this step.
    this.pairs = null;
    this.pairKey = 0;
    this.pairsNew = false; // (they changed: for the host, which clears it)
    this.seek = null;
    this.seekUntil = undefined;
    this.seekWas = null;
    this.seekUntilWas = undefined;
    this.strikeShip = null;
    this.strikePart = null;
    this.strikeNew = false; // it has just chosen its part, and may yet find another squadron got it
    this.strikeShipWas = null;
    this.strikePartWas = null;
    this.thinkAt = NaN;
    this.thinks = true;
  }
}

// A wingman pair's own part of the battle: its leash, and the enemy it is to go after.
export class Sector {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.r = 0;
    this.foe = null;
    this.seek = null;
    this.seekUntil = undefined;
  }
}

// A part of a ship that can be shot at: a hardpoint. `worth` ranks them, and `objective` is one that has to go.
export class Part {
  constructor(ref) {
    this.ref = ref;
    this.alive = true;
    this.worth = 1;
    this.objective = false;
    // The AI's own: the squadron attacking it, and the one whose claim to it is due.
    this.claimedBy = null;
    this.claimDue = null;
  }
}

// A guided shot at a craft. `homing` ones follow it, `tracking` ones only while it is ahead of them, and one that
// `loses` its target for good is thrown off by `shaken`, which the AI sets.
export class Shot {
  constructor() {
    this.ref = null;
    this.id = 0;
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.vx = 0;
    this.vy = 0;
    this.speed = 0;
    this.homing = false;
    this.tracking = false;
    this.loses = false;
    this.shaken = false;
  }
}

// The battle at one step.
//   starfighter   whether every craft flies by the Starfighter modes' rules: wingman pairs, plans of defence, leashes,
//                 cruising. If not, the squadrons follow an RTS player's orders and the AI only flies them
//   squads        every live squadron (`listed`: false when the host does not know them all, and only names targets)
//   ships, rocks  the large ones, in a fixed order (hitRadius 55 or more, and every station)
//   pilots        where the people flying are, and the `craft` each flies now (null: none)
//   solids        whether there is scenery host.solidAhead knows
//   boostRegen    how fast an afterburner refills
// and `host`, what it asks for only when it needs it:
//   sees(u, e)                whether craft u's side can see craft e
//   look(u, task)             fills in what only a craft about to decide needs: Body's last group, and task.shots
//   newPilot(u)               u.fg was just made
//   shotSpeed(u)              how fast the shots it aims fly
//   gunsAllRound(u)           whether its guns bear on a craft behind it
//   parts(ship)               its Parts, up to date
//   partPlace(part, out)      where one is; false when that is not known
//   solidAhead(u, probe)      how far along the probe's rays (0 to 1) solid scenery is, and which way it faces (n)
//   floorAt(x, y)             the lowest a craft may fly there
//   floorAhead(u, x, y)       the same on its way from where it is to there (-Infinity: nothing but floorAt says)
//   takeCover(u, by, fg, o)   turns the course o toward cover from `by`, where there is any (none of this and the next two:
//                             craft always keep to floorAt)
//   isLow(u)                  whether it is below floorAt
//   clearLow(u, o)            whether it can take course o below floorAt
//   cruiseSpeed(u, top)       the fastest it can cruise (0: it cannot)
//   cruise(u, dt, top, ready, load, boosting, firing)   one step of its cruising: the speed that gives it, or 0
//   note(what, u, a, b)       something for a log
export class Battle {
  constructor(host) {
    this.host = host;
    this.time = 0;
    this.starfighter = false;
    this.zMin = -520;
    this.zMax = 520;
    this.minX = -Infinity;
    this.minY = -Infinity;
    this.maxX = Infinity;
    this.maxY = Infinity;
    this.boostRegen = 1;
    this.listed = true;
    this.squads = [];
    this.ships = [];
    this.rocks = [];
    this.pilots = [];
    this.solids = false;
    // The AI's own: which filling of the battle its lists are of (host: one more each time), what they are, and what the
    // craft deciding ask of others.
    this.filled = 0;
    this.lists = {
      places: new Map(),
      craft: new Map(),
      craftAt: -1,
      hulls: [],
      hullsAt: -1,
      box: new Float64Array(256),
      cells: new Map(),
      near: new Map(),
      nearUsed: [],
      nearAt: -1,
      oddsAt: NaN,
      oddsNo: 0,
      oddsPlaces: new Float64Array(768)
    };
    this.deciding = false;
    this.claims = [];
    this.calls = [];
  }
}

// What one craft is asked to decide, filled in by the host.
//   mode          its squadron's ('idle' for a lone craft)
//   tgt           what it is sent at: a Squad, a ship or a craft
//   top, low      its fastest and slowest, and gzBase the height it keeps by itself
//   protectUnit   a craft it guards, and exactTarget one it is told to fight
//   shots         the enemy's guided shots at it (the first `shotCount` of them)
export class Task {
  constructor() {
    this.squad = null;
    this.lead = null;
    this.mode = 'idle';
    this.tgt = null;
    this.top = 0;
    this.low = 0;
    this.gzBase = 0;
    this.protectUnit = null;
    this.exactTarget = null;
    this.shots = [];
    this.shotCount = 0;
    // What every stage of the decision asks for, worked out as it starts (decide.js readTask).
    //   profile, bomber, skill  how it flies: its kind of craft, whether that is a bomber, and its difficulty
    //   idx                     its place in its squadron
    //   leash                   the leash it fights inside
    //   dashTo                  the ship a bomber is still on its way to
    //   doScan                  whether it looks round this step
    //   canBurst                whether its bursts let it fire now
    this.profile = null;
    this.bomber = false;
    this.skill = null;
    this.idx = 0;
    this.leash = null;
    this.dashTo = null;
    this.doScan = false;
    this.canBurst = false;
  }
}

// A decision: the point a craft steers for, how fast, how hard it turns (a share of its hardest), what it fires at, and
// whether it may loop. `modeTag` is 'attack', 'break' (it holds its fire) or 'form'. `cruise` and `follow` are asked of
// governSpeed. Each craft has one, filled again at each decision.
class Order {
  constructor() {
    this.gx = 0;
    this.gy = 0;
    this.gz = 0;
    this.want = 0;
    this.turnFactor = 0;
    this.fireAt = null;
    this.loopAllowed = false;
    this.modeTag = 'form';
    this.cruise = false;
    this.follow = false;
  }
}

// A craft's pilot: what it remembers between steps. Every field is here from the start, so all of them have one shape.
export function pilotOf(B, u) {
  if (u.fg) return u.fg;
  u.fg = {
    state: STATE.FORMATION,
    evadeTimer: 0,
    evadeCooldown: 0,
    evadeHeading: u.heading,
    evadeZ: u.z,
    extendTimer: 0,
    extendHeading: u.heading,
    extendZ: u.z,
    engageTimer: 0,
    isGetAway: true,
    evadeDir: 1,
    evadePitch: 1,
    evadeMode: 'jink',
    evadePhase: 0,
    evadePhaseTimer: 0,
    evadeThreat: null,
    coverAt: 0, // until when it goes by its last thought of cover (decide.js hugGround)...
    covers: false, // ...which was to look for some
    coverLook: 0,
    coverTo: null,
    runPhase: 'approach',
    runTimer: 0,
    lastHealth: u.health,
    damageAccum: 0,
    checkTimer: 0,
    stalemateTimer: 0,
    aimTimer: 0,
    burstTimer: (u.id % 7) * 0.15,
    cachedLeadX: u.x,
    cachedLeadY: u.y,
    cachedLeadZ: u.z,
    smoothGx: null,
    smoothGy: null,
    smoothGz: null,
    // Set later: here so every pilot has one shape (a JavaScript engine keeps the decision code optimised only while it
    // sees one).
    aheadAt: undefined,
    boostCd: undefined,
    boostLeft: undefined,
    breakYaw: undefined,
    dragCall: undefined,
    dragMate: undefined,
    ignoredMissileId: undefined,
    lastScanAt: undefined,
    retreatCd: undefined,
    retreatTimer: undefined,
    retreatTo: undefined,
    runThreat: undefined,
    scanTimer: undefined,
    shookId: undefined,
    sixThreat: undefined,
    sixTime: undefined,
    smoothFor: undefined,
    solution: undefined,
    solutionOn: undefined,
    // Starfighter modes: the defence being flown (an index into PLANS) and how it is going, ...
    plan: -1,
    planAt: 0,
    planSeq: 0,
    planGap: 0,
    planFail: 0,
    planClear: 0,
    planTried: 0,
    defendedAt: undefined,
    fleeCd: 0,
    sixSeen: -99,
    spiked: false,
    weaveAt: 0,
    weaveDir: 0,
    weaveOff: 0,
    extendFrom: null,
    extendTurn: 0,
    // ... the pilot chasing it (awareness.js chasedBy), and the slow turns it leads them through (defence.js slowTurns), ...
    chaser: null,
    chaserSeen: -99,
    curve: 0,
    curveTo: 0,
    curveUp: 0,
    curveUpTo: 0,
    curveAt: 0,
    // ... its pair and its wingman's attacker, and its target, leash and travel.
    pair: null,
    pairNo: 0,
    mateBy: null,
    mateAt: 0,
    mateSeen: 0,
    assist: null,
    assistUntil: 0,
    targetAt: 0,
    chaseAt: 0,
    chaseGap: 0,
    leashBack: false,
    freeAt: -99,
    // What its flying is held to: its turn and its acceleration against a person's craft (shares of its own; the host's
    // flight model applies them).
    turnScale: undefined,
    accelScale: undefined,
    // Steering round solid scenery (steering.js avoidScenery).
    strutUntil: 0,
    strutSide: 0,
    strutZDir: 0,
    strutSx: 0,
    strutSy: 0,
    strutSz: 0,
    // Its state and evasion as the step began (beginStep).
    stateWas: undefined,
    evadeWas: undefined,
    // Its last decision, still flown, and how long ago that was.
    order: null,
    held: null,
    thinkDt: 0
  };
  B.host.newPilot(u);
  return u.fg;
}

// A step's decisions read what other squadrons' craft decided as it was when the step began, never what one decided
// earlier in the same pass: so no squadron's decisions depend on the order squadrons are decided in (and they can be
// split over threads). beginStep keeps those values; a craft's own and its squadmates' are read as they are. Claims on a
// ship's parts and calls for help made in the pass are applied after it, in endStep. (Only by the Starfighter rules: an
// RTS squadron's are applied as they are made.)
export function beginStep(B) {
  if (!B.starfighter) return;
  B.deciding = true;
  for (const q of B.squads) {
    q.seekWas = q.seek;
    q.seekUntilWas = q.seekUntil;
    q.strikeShipWas = q.strikeShip;
    q.strikePartWas = q.strikePart;
    for (const u of q.fighters) keepWas(u);
  }
  B.claims.length = 0;
  B.calls.length = 0;
}

function keepWas(u) {
  if (u.dead) return;
  u.partnerWas = u.partner;
  if (u.fg) {
    u.fg.stateWas = u.fg.state;
    u.fg.evadeWas = u.fg.evadeTimer;
  }
}

// Where two asked the same of one (two squadrons claiming one part, two craft calling one friend onto their pursuers), the
// lowest id has it, whatever order they were decided in.
export function endStep(B) {
  B.deciding = false;
  const { claims, calls } = B;
  for (let i = 0; i < claims.length; i += 2) {
    const part = claims[i],
      squad = claims[i + 1];
    if (!part.claimDue || squad.id < part.claimDue.id) part.claimDue = squad;
  }
  for (let i = 0; i < claims.length; i += 2) {
    const part = claims[i];
    if (part.claimDue) part.claimedBy = part.claimDue;
    part.claimDue = null;
  }
  claims.length = 0;
  for (let i = 0; i < calls.length; i += 3) {
    const u = calls[i],
      f = calls[i + 1];
    if (f.callDue && u.id >= f.callFrom) continue;
    f.callFrom = u.id;
    f.callDue = calls[i + 2];
  }
  for (let i = 0; i < calls.length; i += 3) {
    const f = calls[i + 1];
    if (f.callDue) pilotOf(B, f).dragCall = f.callDue;
    f.callDue = null;
  }
  calls.length = 0;
}

// Squadron `squad` attacks `part` of a ship (after the pass: endStep).
export function claimPart(B, part, squad) {
  if (!part) return;
  if (B.deciding) B.claims.push(part, squad);
  else part.claimedBy = squad;
}

// Craft u asks friend f to take the shot at its pursuer (after the pass: endStep).
export function callDrag(B, u, f, call) {
  if (B.deciding) B.calls.push(u, f, call);
  else pilotOf(B, f).dragCall = call;
}

// Fills in craft u's order.
export function steer(fg, gx, gy, gz, want, turnFactor, fireAt, loopAllowed, modeTag) {
  const o = (fg.order ||= new Order());
  o.gx = gx;
  o.gy = gy;
  o.gz = gz;
  o.want = want;
  o.turnFactor = turnFactor;
  o.fireAt = fireAt;
  o.loopAllowed = loopAllowed;
  o.modeTag = modeTag;
  o.cruise = o.follow = false;
  return o;
}
