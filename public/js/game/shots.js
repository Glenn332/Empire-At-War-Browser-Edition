// Shots in flight keep what changes every step (where they are, where they are going, how long and how far they have
// flown) in columns of numbers, one row per shot (ours). A big battle has ten thousand shots in the air, nearly all of
// them plain bolts that fly straight until they hit something or run out: those are stepped from the columns alone,
// and the shot itself is only looked at when it ends. A Shot reads and writes its row through ordinary properties, so
// the rest of the game uses it as before.

// Kinds of shot the step can tell apart from the columns.
// anything with behaviour of its own: homing, a path, a point to reach, a delay, a bomb
export const SHOT_GENERAL = 0;
// flies straight and can hit
export const SHOT_PLAIN = 1;

// A row is not given to a new shot until this many steps after its shot ended, so that whatever still holds the
// ended shot for a moment (an effect following it, a frame being drawn) reads that shot's last place, not another's.
const STEPS_BEFORE_REUSE = 4;

// Where a shot was at the step before last (p), at the last step (c), and where it really is while a frame shows it
// between the two (t): x, y, z and age each.
// (and posedGen: the row's gen when they were last kept)
const POSE = ['px', 'py', 'pz', 'pa', 'cx', 'cy', 'cz', 'ca', 'tx', 'ty', 'tz', 'ta', 'posedGen'];

const SEARCH = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
// ?noshotcols: the starfighter modes keep those places on each shot as properties, as the other modes do.
// ?shotcheck: they keep both, and the frame places the two give are compared (shotCheck counts them).
export const SHOT_COLUMNS = !SEARCH?.has('noshotcols');
const CHECK = SHOT_COLUMNS && !!SEARCH?.has('shotcheck');
export const shotCheck = { checked: 0, mismatches: 0 };

export class ShotStore {
  constructor() {
    this.capacity = 0;
    this.used = 0;
    this.homing = 0;
    this.free = [];
    this.ended = [];
    this.endedAt = [];
    this.step = 0;
    // the rows presentShots moved, and how many (-1: none since the last settleShots)
    this.shownRows = new Int32Array(4096);
    // (and each one's gen then: a row given to a new shot before settleShots is not put back to the old one's place)
    this.shownGen = new Float64Array(4096);
    this.shownN = -1;
    this.grow(4096);
  }

  grow(capacity) {
    const numbers = name => {
      const column = new Float64Array(capacity);
      if (this[name]) column.set(this[name]);
      this[name] = column;
    };
    // (gen: how many shots the row has been given to)
    for (const name of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'age', 'flown', 'speed', 'reach', 'life', 'gen']) numbers(name);
    for (const name of ['kind', 'dead', 'hidden', 'homingFlag', 'lane', 'sought']) {
      const column = new Uint8Array(capacity);
      if (this[name]) column.set(this[name]);
      this[name] = column;
    }
    if (this.posed) for (const name of POSE) numbers(name);
    const ids = new Float64Array(capacity);
    if (this.id) ids.set(this.id);
    this.id = ids;
    this.team = this.team || [];
    this.capacity = capacity;
  }

  // The columns for where each shot is drawn between two steps (rememberShots and presentShots), made the first time
  // they are wanted.
  poseColumns() {
    if (!this.posed) {
      // (posed[row] is the shot the row's places were last kept for: a row given to a new shot is not one of them)
      this.posed = [];
      for (const name of POSE) this[name] = new Float64Array(this.capacity);
    }
    return this;
  }

  // A row for a new shot.
  take() {
    let row;
    if (this.free.length) row = this.free.pop();
    else {
      if (this.used === this.capacity) this.grow(this.capacity * 2);
      row = this.used++;
    }
    this.gen[row]++;
    return row;
  }

  // The shot of this row ended; the row comes back into use a few steps later.
  release(row) {
    if (this.homingFlag[row]) this.homing--;
    this.homingFlag[row] = 0;
    this.team[row] = null;
    this.ended.push(row);
    this.endedAt.push(this.step);
  }

  // Once a step: rows whose shots ended long enough ago are free again.
  nextStep() {
    this.step++;
    let given = 0;
    while (given < this.ended.length && this.step - this.endedAt[given] >= STEPS_BEFORE_REUSE) this.free.push(this.ended[given++]);
    if (given) {
      this.ended.splice(0, given);
      this.endedAt.splice(0, given);
    }
  }
}

export class Shot {
  // made: the shot as World.launch and World.launchPoint describe it (see there for what each field means);
  // kind: SHOT_PLAIN when the step may fly it from the columns alone.
  constructor(store, made, kind) {
    const row = store.take();
    this.store = store;
    this.row = row;
    this.def = made.def;
    this.speed = made.speed;
    this.cat = made.cat;
    this.target = made.target;
    this.targetHp = made.targetHp;
    this.ox = made.ox;
    this.oy = made.oy;
    this.oz = made.oz;
    this.sx = made.sx;
    this.sy = made.sy;
    this.sz = made.sz;
    this.aim = made.aim;
    this.point = made.point;
    this.wait = made.wait;
    this.reach = made.reach;
    this.fall = made.fall;
    this.team = made.team;
    this.path = made.path;
    this.damage = made.damage;
    this.mult = made.mult;
    this.blastRange = made.blastRange;
    this.blastDamage = made.blastDamage;
    this.ion = made.ion;
    this.ionSpeed = made.ionSpeed;
    this.ionDelay = made.ionDelay;
    this.damageType = made.damageType;
    this.owner = made.owner;
    this.from = made.from;
    this.shields = made.shields;
    this.hull = made.hull;
    this.homing = made.homing;
    this.turn = made.turn;
    this.scan = made.scan;
    this.width = made.width;
    this.length = made.length;
    this.fx = made.fx;
    this.r = made.r;
    this.g = made.g;
    this.b = made.b;
    this.missile = made.missile;
    // (the starfighter modes: see sfordnance.js, sfhits.js and sfnet.js)
    this.cover = made.cover || false;
    // (how much bigger a fleet gun's shot and its effects are drawn: sfshipscale.js sfWeaponVfx)
    this.vfx = made.vfx || 1;
    this.guide = made.guide || 0;
    // (a Fleet Battle lane ship's bolt: World.shotStrike tests it only against fighters and the ship it was fired at)
    this.laneBolt = kind === SHOT_PLAIN && !!made.laneBolt;
    this.seek = made.seek || null;
    this.lag = made.lag || 0;
    store.lane[row] = this.laneBolt ? 1 : 0;
    // (one World.shotStrike tests against more than where things are now, or further from them)
    store.sought[row] = this.lag || this.seek ? 1 : 0;
    this.lockHp = made.lockHp || null;
    this.track = made.track || null;
    this.byHit = made.byHit || null;
    this.remote = made.remote || false;
    this.quiet = 0;
    this.life = made.life;
    this.end = made.end;
    this.fxs = null;
    this.fxSeen = 0;
    this.hitDone = false;
    store.id[row] = made.id;
    store.x[row] = made.x;
    store.y[row] = made.y;
    store.z[row] = made.z;
    store.vx[row] = made.vx;
    store.vy[row] = made.vy;
    store.vz[row] = made.vz;
    store.age[row] = 0;
    store.flown[row] = 0;
    store.speed[row] = made.speed;
    store.reach[row] = made.reach;
    store.life[row] = made.life > 0 ? made.life : 0;
    store.kind[row] = kind;
    store.dead[row] = 0;
    store.hidden[row] = 0;
    store.team[row] = made.team;
    store.homingFlag[row] = made.homing ? 1 : 0;
    if (made.homing) store.homing++;
  }

  get id() {
    return this.store.id[this.row];
  }
  get x() {
    return this.store.x[this.row];
  }
  set x(value) {
    this.store.x[this.row] = value;
  }
  get y() {
    return this.store.y[this.row];
  }
  set y(value) {
    this.store.y[this.row] = value;
  }
  get z() {
    return this.store.z[this.row];
  }
  set z(value) {
    this.store.z[this.row] = value;
  }
  get vx() {
    return this.store.vx[this.row];
  }
  set vx(value) {
    this.store.vx[this.row] = value;
  }
  get vy() {
    return this.store.vy[this.row];
  }
  set vy(value) {
    this.store.vy[this.row] = value;
  }
  get vz() {
    return this.store.vz[this.row];
  }
  set vz(value) {
    this.store.vz[this.row] = value;
  }
  get age() {
    return this.store.age[this.row];
  }
  set age(value) {
    this.store.age[this.row] = value;
  }
  get flown() {
    return this.store.flown[this.row];
  }
  set flown(value) {
    this.store.flown[this.row] = value;
  }
  get dead() {
    return this.store.dead[this.row] === 1;
  }
  set dead(value) {
    this.store.dead[this.row] = value ? 1 : 0;
  }
  get hidden() {
    return this.store.hidden[this.row] === 1;
  }
  set hidden(value) {
    this.store.hidden[this.row] = value ? 1 : 0;
  }
}

// A frame's places for the shots of the starfighter modes (main.js remember, present and settle; sfcopylink.js), kept in
// the store's columns. They are the same numbers as the properties the other modes keep on each shot.

// After a step: where each shot was becomes its previous place, where it is now its current one.
export function rememberShots(store, list) {
  if (!SHOT_COLUMNS) {
    for (let i = 0; i < list.length; i++) rememberProps(list[i]);
    return;
  }
  const { x, y, z, age, px, py, pz, pa, cx, cy, cz, ca, posed, posedGen, gen } = store.poseColumns();
  for (let i = 0; i < list.length; i++) {
    const p = list[i],
      r = p.row;
    if (CHECK) rememberProps(p);
    if (posed[r] !== p) {
      posed[r] = p;
      posedGen[r] = gen[r];
      px[r] = x[r];
      py[r] = y[r];
      pz[r] = z[r];
      pa[r] = age[r];
    } else {
      px[r] = cx[r];
      py[r] = cy[r];
      pz[r] = cz[r];
      pa[r] = ca[r];
    }
    cx[r] = x[r];
    cy[r] = y[r];
    cz[r] = z[r];
    ca[r] = age[r];
  }
}

function rememberProps(p) {
  if (p.cx === undefined) {
    p.px = p.x;
    p.py = p.y;
    p.pz = p.z;
    p.pa = p.age;
  } else {
    p.px = p.cx;
    p.py = p.cy;
    p.pz = p.cz;
    p.pa = p.ca;
  }
  p.cx = p.x;
  p.cy = p.y;
  p.cz = p.z;
  p.ca = p.age;
}

// Each living shot that has been through a step is put k of the way from its previous place to its current one, and
// added to `shown`; settleShots puts them back.
export function presentShots(store, list, k, shown) {
  if (!SHOT_COLUMNS) {
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.dead || p.cx === undefined) continue;
      showProps(p, k);
      shown.push(p);
    }
    return;
  }
  const S = store.poseColumns(),
    { x, y, z, age, dead, px, py, pz, pa, cx, cy, cz, ca, tx, ty, tz, ta, posed, posedGen, gen } = S;
  if (!CHECK) {
    // By rows, from the columns alone, never looking at a shot itself: a row whose places were kept for the shot it
    // holds now (posedGen) and that is not dead. (A row may also be that of a shot no longer in the list but not yet
    // ended: it is moved and put back with the rest, and nothing draws it.)
    if (store.shownRows.length < store.used) {
      store.shownRows = new Int32Array(store.capacity);
      store.shownGen = new Float64Array(store.capacity);
    }
    const rows = store.shownRows,
      gens = store.shownGen;
    let n = 0;
    for (let r = 0, used = store.used; r < used; r++) {
      if (dead[r] === 1 || posedGen[r] !== gen[r] || posed[r] === undefined) continue;
      tx[r] = x[r];
      ty[r] = y[r];
      tz[r] = z[r];
      ta[r] = age[r];
      x[r] = px[r] + (cx[r] - px[r]) * k;
      y[r] = py[r] + (cy[r] - py[r]) * k;
      z[r] = pz[r] + (cz[r] - pz[r]) * k;
      age[r] = pa[r] + (ca[r] - pa[r]) * k;
      gens[n] = gen[r];
      rows[n++] = r;
    }
    store.shownN = n;
    return;
  }
  for (let i = 0; i < list.length; i++) {
    const p = list[i],
      r = p.row;
    if (dead[r] === 1 || posed[r] !== p) {
      if (CHECK && !(p.dead || p.cx === undefined)) shotCheck.mismatches++;
      continue;
    }
    tx[r] = x[r];
    ty[r] = y[r];
    tz[r] = z[r];
    ta[r] = age[r];
    x[r] = px[r] + (cx[r] - px[r]) * k;
    y[r] = py[r] + (cy[r] - py[r]) * k;
    z[r] = pz[r] + (cz[r] - pz[r]) * k;
    age[r] = pa[r] + (ca[r] - pa[r]) * k;
    if (CHECK) checkProps(p, k, S, r);
    shown.push(p);
  }
}

function showProps(p, k) {
  p.tx = p.x;
  p.ty = p.y;
  p.tz = p.z;
  p.ta = p.age;
  p.x = p.px + (p.cx - p.px) * k;
  p.y = p.py + (p.cy - p.py) * k;
  p.z = p.pz + (p.cz - p.pz) * k;
  if (p.ca !== undefined && p.pa !== undefined) p.age = p.pa + (p.ca - p.pa) * k;
}

// (?shotcheck: the previous and current places the properties hold, and where they put the shot, against the columns)
function checkProps(p, k, S, r) {
  shotCheck.checked++;
  const same = (a, b) => a === b || (a !== a && b !== b);
  if (
    p.cx === undefined ||
    !same(p.px, S.px[r]) ||
    !same(p.py, S.py[r]) ||
    !same(p.pz, S.pz[r]) ||
    !same(p.pa, S.pa[r]) ||
    !same(p.cx, S.cx[r]) ||
    !same(p.cy, S.cy[r]) ||
    !same(p.cz, S.cz[r]) ||
    !same(p.ca, S.ca[r]) ||
    !same(S.x[r], p.px + (p.cx - p.px) * k) ||
    !same(S.y[r], p.py + (p.cy - p.py) * k) ||
    !same(S.z[r], p.pz + (p.cz - p.pz) * k) ||
    !same(S.age[r], p.pa + (p.ca - p.pa) * k)
  )
    shotCheck.mismatches++;
}

// What a frame moved goes back to where it really is.
export function settleShots(store, shown) {
  if (!SHOT_COLUMNS) {
    for (let i = 0; i < shown.length; i++) {
      const p = shown[i];
      p.x = p.tx;
      p.y = p.ty;
      p.z = p.tz;
      p.age = p.ta;
    }
    return;
  }
  const { x, y, z, age, tx, ty, tz, ta, gen } = store.poseColumns();
  if (store.shownN >= 0) {
    const rows = store.shownRows,
      gens = store.shownGen;
    for (let i = 0, n = store.shownN; i < n; i++) {
      const r = rows[i];
      // (a shot made since the frame was shown, in a row an ended one gave back (a copy of the battle makes its own
      // and the host's shots between frames), keeps its own place: putting the old shot's back sent it far off)
      if (gen[r] !== gens[i]) continue;
      x[r] = tx[r];
      y[r] = ty[r];
      z[r] = tz[r];
      age[r] = ta[r];
    }
    store.shownN = -1;
    return;
  }
  for (let i = 0; i < shown.length; i++) {
    const r = shown[i].row;
    x[r] = tx[r];
    y[r] = ty[r];
    z[r] = tz[r];
    age[r] = ta[r];
  }
}

// Whether the shot has been through a step (rememberShots).
export function shotPosed(p) {
  return SHOT_COLUMNS ? p.store.poseColumns().posed[p.row] === p : p.cx !== undefined;
}

// A shot put where it is after a step outside rememberShots (sfcopylink.js), when it has been through one before:
// `stepped` when this is a new step (its current place becomes its previous one), else only its current place moves.
export function shotMoved(p, stepped) {
  if (!SHOT_COLUMNS || CHECK) {
    if (stepped) {
      p.px = p.cx;
      p.py = p.cy;
      p.pz = p.cz;
      p.pa = p.ca;
    }
    p.cx = p.x;
    p.cy = p.y;
    p.cz = p.z;
    p.ca = p.age;
    if (!SHOT_COLUMNS) return;
  }
  const S = p.store.poseColumns(),
    r = p.row;
  if (stepped) {
    S.px[r] = S.cx[r];
    S.py[r] = S.cy[r];
    S.pz[r] = S.cz[r];
    S.pa[r] = S.ca[r];
  }
  S.cx[r] = S.x[r];
  S.cy[r] = S.y[r];
  S.cz[r] = S.z[r];
  S.ca[r] = S.age[r];
}

// A shot already in the frame's shown list put k of the way between its last two places, as presentShots puts it.
export function shotShownAt(p, k) {
  if (!SHOT_COLUMNS) return showProps(p, k);
  const S = p.store.poseColumns(),
    r = p.row;
  S.tx[r] = S.x[r];
  S.ty[r] = S.y[r];
  S.tz[r] = S.z[r];
  S.ta[r] = S.age[r];
  S.x[r] = S.px[r] + (S.cx[r] - S.px[r]) * k;
  S.y[r] = S.py[r] + (S.cy[r] - S.py[r]) * k;
  S.z[r] = S.pz[r] + (S.cz[r] - S.pz[r]) * k;
  S.age[r] = S.pa[r] + (S.ca[r] - S.pa[r]) * k;
  if (CHECK) checkProps(p, k, S, r);
}
