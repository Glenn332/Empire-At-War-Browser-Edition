// Hero abilities in the Starfighter modes. A Hero craft (the faction table's `hero` kind, and every craft of its
// squadron) has the kinds sfherokits.js lists for it: its game's own, or ones made here. Each is held to one rule below,
// so none decides a dogfight alone: how long it lasts, how soon it comes back, and what it does. A pilot fires them with
// the Hero Ability key (the first one ready); an AI pilot by heroAiAbilities. Abilities of other craft, and every ability
// outside these modes, are as their game has them.
//
// The battle (the host's, or the page's own) only decides what an ability does. What is on is written on the Hero as
// `sfHeroOn` (sfmarks.js), which every page that shows the battle has, late joiners too: heroSync there puts the ability
// on its own copy of the craft, and sfherofx.js draws it and plays its sounds.
import { db, particleFile } from '../gamedata.js';
import { parseAbilities, useAbility, validTarget, inRange, addStatus, refreshMods, SF_CRIT_TORPEDOES } from './abilities.js';
import { heroKit, SPARE } from './sfherokits.js';
import { sfSource } from './sffactions.js';
import { stockOrdnance } from './sfordnance.js';
import { altWeapon } from './sfaltfire.js';
import { difficultyOf, skillOf } from './sfdifficulty.js';
import { simRandom } from './simrandom.js';

// kind: { dur: the most it lasts (s), rech: the least it takes to come back (s), ... }
//   INVULNERABILITY  (Plot Armor) no weapon damage at all; a crash still hurts (sfcrash.js takes hull directly)
//   POWER_TO_WEAPONS (Rapid Fire) the guns fire `gunRate` times as fast at their full damage
//   TURBO            (SLAM) `speed` times as fast, and a full afterburner for the pilot
//   STEALTH          hidden from the enemy past `near`; firing the guns, or the key again, ends it
//   HARMONIC_BOMB    (Seismic Charge) goes off `fuse` seconds after it is dropped at the most, then its ring runs
//                    out to `radius`, `wave` units a second, and does `damage` to each enemy it reaches, craft and ships
//                    alike, falling evenly to `edge` at the last of its reach
//   SENSOR_JAMMING   (jamming, flares) nothing near can be locked on or homed in on
//   CORRUPT_SYSTEMS  the locked target's shields drain and its guns weaken for as long as it is held
//   LUCKY_SHOT       (Lucky Shot, Critical Strike) `wait` seconds of aim, then one torpedo as hard as two, at the locked
//                    target within `range` (the RTS's reach is too short for a dogfight)
//   SF_TRACTOR       (Tractor Beam) the locked craft flies at `speed` and turns at `turn` of its own for as long as it is
//                    held; it still steers and fires
//                    (`hold`: these two end early once the target is past `breakRange`, or not in the `cone` ahead)
//   SF_FOCUS         (Concentrate Fire) the squadron turns on the locked target; `wait` seconds after the call the Hero and
//                    up to `mates` of its squadron within `range` who face it each fire one straight shot, `fast` times
//                    as fast as their others
//   SF_EVADE         (Evasive Maneuvers) turns `turn` times as fast, and flies no faster
//   SF_SHIELD        (Boost Shield Power, Overshield) shields filled at once, and `refill` of them back each second
//                    whatever hits them. Torpedoes go through them, as ever
//   SF_CLUSTER       (Cluster Missiles, Medusa Missiles) `count` light missiles at the craft ahead, in the `cone`, `each`
//                    at any one at most
//   SF_BUZZ          (Buzz Droids) one homing missile at the locked craft. If it gets there, droids cut its hull, `dps`
//                    for `dur`, until it has boosted for `shake` seconds
//   SF_CLOUD         (Particle Cloud) a cloud laid behind it for `dur` that hangs for `hang`: `dps` to an enemy craft
//                    in it, `most` at most to any one
export const SF_HERO_RULES = {
  INVULNERABILITY: { dur: 4, exact: true, rech: 90 },
  POWER_TO_WEAPONS: { dur: 8, rech: 60, gunRate: 1.6 },
  TURBO: { dur: 5, rech: 60, speed: 1.5 },
  STEALTH: { dur: 20, rech: 60, near: 160 },
  HARMONIC_BOMB: { rech: 60, damage: 150, edge: 60, radius: 400, fuse: 1.5, wave: 450 },
  SENSOR_JAMMING: { dur: 15, rech: 60, radius: 300 },
  CORRUPT_SYSTEMS: { dur: 8, rech: 60, range: 1100, hold: 'CORRUPT', breakRange: 1200, cone: Math.cos((60 * Math.PI) / 180), drain: 60, weak: 0.6 },
  LUCKY_SHOT: { rech: 60, range: 1500, wait: 0.5 },
  SF_TRACTOR: { dur: 3.5, rech: 75, range: 900, hold: 'SF_TRACTOR', breakRange: 1200, cone: Math.cos((35 * Math.PI) / 180), speed: 0.55, turn: 0.6 },
  SF_FOCUS: { rech: 60, range: 1500, wait: 0.8, mates: 5, craft: 18, ship: 24, fast: 1.8 },
  SF_EVADE: { dur: 6, rech: 60, turn: 1.6 },
  SF_SHIELD: { dur: 6, rech: 75, refill: 0.12 },
  SF_CLUSTER: { rech: 60, range: 1100, cone: Math.cos((40 * Math.PI) / 180), count: 8, targets: 4, each: 4, gap: 0.09, craft: 14, ship: 30 },
  SF_BUZZ: { rech: 75, range: 1100, dur: 8, craft: 4, dps: 6, shake: 1.5, flight: 7 },
  SF_CLOUD: { dur: 2.5, rech: 60, hang: 9, dps: 14, most: 60, size: 55, every: 0.5 }
};
const AIMED = new Set(['CORRUPT_SYSTEMS', 'LUCKY_SHOT', 'SF_TRACTOR', 'SF_FOCUS', 'SF_BUZZ']);
// (these go off at once, and their recharge starts then, whatever they leave behind them)
const AT_ONCE = new Set(['HARMONIC_BOMB', 'LUCKY_SHOT', 'SF_FOCUS', 'SF_CLUSTER', 'SF_BUZZ']);
// How often an AI Hero takes a chance to use an ability that it sees, at each half second it looks.
const AI_TAKES = { easy: 0.25, medium: 0.6, hard: 1, hardcore: 1 };

const place = u => [u.x, u.y, u.z || 0];
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
const foes = (a, b) => b.player.id >= 0 && a.player.team !== b.player.team;
// How squarely `o` is ahead of `u` (1 dead ahead, -1 dead astern).
function ahead(u, o) {
  const cp = Math.cos(u.pitch || 0),
    d = apart(u, o) || 1;
  return ((o.x - u.x) * Math.cos(u.heading) * cp + (o.y - u.y) * Math.sin(u.heading) * cp + ((o.z || 0) - (u.z || 0)) * Math.sin(u.pitch || 0)) / d;
}

// What is on, on the Hero: { k: kind, l: look, at, till, to: whom it is on, x, y, z: where it was let go, ... }.
function mark(world, u, st, more = {}) {
  const def = st.def,
    e = { k: def.kind, l: def.sfLook || '', at: world.time, till: world.time + (def.duration || def.sfHero.wait || 1), ...more };
  u.sfHeroOn = [...(u.sfHeroOn || []).filter(x => x.k !== e.k), e];
  world.delayed(e.till - world.time + 0.1, u.x, u.y, u.z, () => unmark(u, e));
  return e;
}
// (an empty list, not none: a page is only ever told what a mark is)
function unmark(u, e) {
  if (u.sfHeroOn?.includes(e)) u.sfHeroOn = u.sfHeroOn.filter(x => x !== e);
}

// What each kind does as it starts, beyond its time and its mods: (world, u, st, target, rule).
const START = {
  HARMONIC_BOMB(world, u, st, target, R) {
    const { x, y } = u,
      z = u.z || 0,
      fuse = st.def.sfFuse;
    mark(world, u, st, { till: world.time + fuse, x, y, z });
    world.delayed(fuse, x, y, z, () => seismic(world, u, x, y, z, R, st.def.blast));
  },
  CORRUPT_SYSTEMS(world, u, st, t, R) {
    const spec = st.def.spec,
      dur = st.def.duration;
    addStatus(world, t, { kind: 'CORRUPT', source: u, dur, shieldDps: spec ? spec.num('Shield_Drain_Per_Second', R.drain) : R.drain, damageDealt: R.weak });
    mark(world, u, st, { till: world.time + dur, to: [t] });
  },
  LUCKY_SHOT(world, u, st, t, R) {
    mark(world, u, st, { till: world.time + R.wait, to: [t] });
    world.delayed(R.wait, u.x, u.y, u.z, () => luckyShot(world, u, st, t));
  },
  SF_TRACTOR(world, u, st, t, R) {
    addStatus(world, t, { kind: 'SF_TRACTOR', source: u, dur: R.dur, speed: R.speed, turn: R.turn });
    mark(world, u, st, { to: [t] });
  },
  SF_FOCUS(world, u, st, t, R) {
    const fits = f => !f.dead && !f.hyper && apart(f, t) < R.range && ahead(f, t) > 0,
      mates = (u.squad?.fighters || [])
        .filter(f => f !== u && fits(f))
        .sort((a, b) => apart(a, t) - apart(b, t))
        .slice(0, R.mates);
    if (u.squad) u.squad.target = t.squad || t;
    mark(world, u, st, { till: world.time + R.wait, to: [t, ...mates] });
    [u, ...mates].forEach((f, i) =>
      world.delayed(R.wait + i * 0.05, f.x, f.y, f.z, () => {
        if (f.dead || t.dead || (f !== u && !fits(f))) return;
        const g = altWeapon(f, 'linked');
        if (g) world.launch(g.proj, f, t, null, ...place(f), g.damageType, new Map(), { alt: 'linked', altShare: 1, damage: R.craft, byHit: { craft: R.craft, ship: R.ship, turret: R.ship }, range: 2100, speedMult: R.fast });
      })
    );
  },
  SF_SHIELD(world, u, st) {
    if (u.maxShield > 0) u.shield = Math.max(u.shield, u.maxShield);
    mark(world, u, st);
  },
  SF_CLUSTER(world, u, st, target, R) {
    const at = clusterMarks(world, u),
      own = u.hardpoints?.find(h => h.isWeapon && h.proj && /MISSILE|TORPEDO/i.test(h.proj.name))?.proj,
      proj = stockOrdnance('missile', own);
    mark(world, u, st, { till: world.time + R.count * R.gap, to: at });
    if (!proj || !at.length) return;
    for (let i = 0; i < Math.min(R.count, at.length * R.each); i++)
      world.delayed(i * R.gap, u.x, u.y, u.z, () => {
        const t = at[i % at.length];
        if (u.dead || t.dead) return;
        // (they fan out as they leave, then turn in on their marks)
        const d = apart(u, t) || 1,
          a = Math.atan2(t.y - u.y, t.x - u.x) + (i % 2 ? 1 : -1) * (0.08 + 0.05 * (i >> 1)),
          p = Math.asin(((t.z || 0) - (u.z || 0)) / d) + (i % 3 === 1 ? 0.12 : 0.03);
        world.launch(proj, u, t, null, ...place(u), proj.str('Damage_Type'), new Map(), {
          forward: a,
          aimDir: { x: Math.cos(a) * Math.cos(p), y: Math.sin(a) * Math.cos(p), z: Math.sin(p) },
          vfx: 0.45, // (eight at once: each head's glow is smaller than one missile's)
          damage: R.craft,
          byHit: { craft: R.craft, ship: R.ship, turret: R.ship },
          salvo: true
        });
      });
  },
  SF_BUZZ(world, u, st, t, R) {
    const own = u.hardpoints?.find(h => h.isWeapon && h.proj && /MISSILE|TORPEDO/i.test(h.proj.name))?.proj,
      proj = stockOrdnance('missile', own),
      seen = new Set(world.projectiles);
    if (!proj || !world.launch(proj, u, t, null, ...place(u), proj.str('Damage_Type'), new Map(), { damage: R.craft, byHit: { craft: R.craft, ship: R.craft, turret: R.craft }, salvo: true })) return void (st.cooldown = 0);
    const e = mark(world, u, st, { till: world.time + R.flight, to: [t] }),
      shot = [...world.projectiles].find(p => !seen.has(p) && p.from === u && p.missile),
      fly = () => {
        const flying = shot && world.projectiles.includes(shot);
        if (flying && world.time < e.till) return world.delayed(1 / 30, 0, 0, 0, fly);
        unmark(u, e);
        if (shot && !flying && !t.dead && Math.hypot(shot.x - t.x, shot.y - t.y, shot.z - (t.z || 0)) < (t.hitRadius || 8) + 30) buzz(world, u, st, t, R);
      };
    fly();
  },
  SF_CLOUD(world, u, st, target, R) {
    const e = mark(world, u, st, { till: world.time + R.dur + R.hang, at2: [] }),
      took = new Map(),
      step = 0.25;
    let next = world.time;
    const go = () => {
      const now = world.time;
      if (now >= next && now < e.at + R.dur && !u.dead) {
        next += R.every;
        // (a new list each time: the mark is sent as it changes)
        e.at2 = [...e.at2, [Math.round(u.x), Math.round(u.y), Math.round(u.z || 0)]];
        u.sfHeroOn = [...u.sfHeroOn];
      }
      for (const o of world.units) {
        if (!o.isFighter || o.dead || o.hyper || !foes(u, o)) continue;
        if (!e.at2.some((c, i) => now < e.at + i * R.every + R.hang && Math.hypot(o.x - c[0], o.y - c[1], (o.z || 0) - c[2]) < R.size + (o.hitRadius || 0))) continue;
        const d = Math.min(R.dps * step, R.most - (took.get(o) || 0));
        if (d <= 0) continue;
        took.set(o, (took.get(o) || 0) + d);
        world.damage(o, d, { damageType: 'Damage_Default', attacker: u.player, from: u });
      }
      if (now < e.till) world.delayed(step, 0, 0, 0, go);
    };
    go();
  }
};

// Buzz droids on the hull of `t`: they cut it until their time is up, or its pilot has boosted long enough to lose them.
function buzz(world, u, st, t, R) {
  const status = { kind: 'SF_BUZZ', source: u, dur: R.dur, dps: R.dps, owner: u.player };
  addStatus(world, t, status);
  const e = mark(world, u, st, { till: world.time + R.dur, to: [t], on: true });
  let run = 0,
    at = world.time;
  const go = () => {
    if ((t.fstate?.boostBlend || 0) > 0.5) run += world.time - at;
    at = world.time;
    if (t.dead || !t.statuses.includes(status)) return unmark(u, e);
    if (run < R.shake) return world.delayed(1 / 30, 0, 0, 0, go);
    t.statuses = t.statuses.filter(s => s !== status);
    unmark(u, e);
  };
  go();
}

// What a kind does each step it is on (world, u, st, rule), and as it ends (world, u, st).
const TICK = {
  hold(world, u, st, R) {
    const t = st.data.target;
    if (!t || t.dead || t.cloaked || t.hyper || apart(u, t) > R.breakRange + (t.hitRadius || 0) || ahead(u, t) < R.cone) useAbility(world, u, st.def.kind, false);
  },
  SF_SHIELD(world, u, st, R, dt) {
    if (u.maxShield > 0) u.shield = Math.min(u.maxShield, u.shield + u.maxShield * R.refill * dt);
  }
};
const STOP = {
  hold(world, u, st, R) {
    const t = st.data?.target;
    if (!t) return;
    t.statuses = t.statuses.filter(s => !(s.kind === R.hold && s.source === u));
    refreshMods(t);
  }
};

// Whom Cluster Missiles go for: the nearest enemy craft ahead, as many as it has marks.
function clusterMarks(world, u) {
  const R = SF_HERO_RULES.SF_CLUSTER;
  return world.units
    .filter(o => o.isFighter && !o.dead && !o.hyper && !o.cloaked && foes(u, o) && !world.jammed(o) && apart(u, o) < R.range && ahead(u, o) > R.cone)
    .sort((a, b) => apart(u, a) - apart(u, b))
    .slice(0, R.targets);
}

// The Hero's Lucky Shot, once aimed: its game's torpedo, as hard as SF_CRIT_TORPEDOES of anyone's at a ship or a craft. One
// that cannot go (its target is gone) costs nothing.
function luckyShot(world, u, st, t) {
  if (u.dead) return;
  const proj = db.type(st.def.node.val('Projectile_Types_Override')) || stockOrdnance('torpedo'),
    ship = SF_CRIT_TORPEDOES * (db.type('Proj_Ship_Proton_Torpedo')?.num('Projectile_Damage', 72) || 72),
    craft = SF_CRIT_TORPEDOES * skillOf(world, u).torpFighterDamage;
  if (!proj || t.dead || t.cloaked || !world.launch(proj, u, t, null, ...place(u), proj.str('Damage_Type'), new Map(), { damage: ship, byHit: { craft, ship, turret: ship }, salvo: true })) st.cooldown = 0;
}

const NO_NODE = { num: (k, d = 0) => d, val: () => '', str: () => '', bool: () => false, all: () => [], children: [] };
// An ability of ours, for a Hero whose game gives it none of its kind.
const madeDef = (k, label) => ({
  kind: k,
  mods: new Map(),
  noDiminish: false,
  node: { ...NO_NODE, num: (n, d = 0) => (n === 'Effective_Radius' ? SF_HERO_RULES[k].radius || d : d) },
  spec: null,
  blast: null,
  target: AIMED.has(k) ? 'unit' : 'none',
  duration: 0,
  mustBuy: false,
  gui: '',
  recharge: 0,
  byDefault: false,
  toggle: false,
  range: 0,
  immobile: false,
  icon: '',
  sfxOn: '',
  sfxOff: '',
  sfxTarget: '',
  autofire: false,
  ownerParticle: '',
  ownerParticleBones: [],
  label,
  description: ''
});

const bounded = new WeakMap(),
  made0 = new Map();
// The Starfighter modes' copy of an ability (`own`: its game's, or null): SF_HERO_RULES' limits on its time, its return
// and its effects, and the kit's name and look.
function boundDef({ k, label, look }, own) {
  let made = own ? bounded.get(own) : made0;
  if (!made) bounded.set(own, (made = new Map()));
  const key = `${k}|${label}|${look}`;
  let out = made.get(key);
  if (out) return out;
  const tick = SF_HERO_RULES[k].hold ? TICK.hold : TICK[k],
    def = own || madeDef(k, label || k),
    rule = SF_HERO_RULES[k],
    mods = new Map(def.mods);
  // (fire rate, speed and damage are SF_HERO_RULES' alone: the game's own would stack on them, or do nothing in these modes)
  for (const m of ['WEAPON_DELAY_MULTIPLIER', 'FIRE_RATE_MULTIPLIER', 'CAUSE_DAMAGE_MULTIPLIER']) mods.delete(m);
  if (rule.gunRate) mods.set('SF_GUN_RATE', rule.gunRate);
  if (rule.speed && k === 'TURBO') mods.set('SPEED_MULTIPLIER', rule.speed);
  if (rule.turn && k === 'SF_EVADE') mods.set('SF_TURN', rule.turn);
  const time = def.duration > 0 ? def.duration : (k === 'CORRUPT_SYSTEMS' && def.spec?.num('Duration_In_Seconds', 0)) || rule.dur || 0;
  out = {
    ...def,
    mods,
    label: label || def.label,
    toggle: false,
    target: AIMED.has(k) ? 'unit' : 'none',
    duration: !rule.dur || AT_ONCE.has(k) ? 0 : rule.exact ? rule.dur : Math.min(time, rule.dur),
    recharge: Math.max(def.recharge || 0, rule.rech),
    range: rule.range || def.range,
    sfHero: rule,
    sfLook: look || '',
    sfFuse: k === 'HARMONIC_BOMB' ? Math.min(def.node.num('Bomb_Countdown_Seconds', 1.5), rule.fuse) : 0,
    sfStart: (world, u, st, target) => (START[k] ? START[k](world, u, st, target, rule) : mark(world, u, st)),
    sfTick: tick ? (world, u, st, dt) => tick(world, u, st, rule, dt) : null,
    sfStop(world, u, st) {
      (rule.hold ? STOP.hold : STOP[k])?.(world, u, st, rule);
      const e = u.sfHeroOn?.find(x => x.k === k);
      if (e && k !== 'SF_CLOUD') unmark(u, e);
    },
    // (its game's own effect and sounds, which each page plays: sfherofx.js)
    sfOwn: { particle: def.ownerParticle, bones: def.ownerParticleBones, on: def.sfxOn, off: def.sfxOff, target: def.sfxTarget },
    ownerParticle: '',
    sfxOn: '',
    sfxOff: '',
    sfxTarget: ''
  };
  made.set(key, out);
  return out;
}

// The abilities of the Hero whose roster key is `key`, of those its game gives it (`own`).
function kitDefs(key, own) {
  const kit = (heroKit(sfSource(), key) || own.filter(d => SF_HERO_RULES[d.kind]).map(d => ({ k: d.kind }))).filter(e => e.label || own.some(d => d.kind === e.k));
  return (kit.length ? kit : [SPARE]).map(e => boundDef(e, own.find(d => d.kind === e.k) || null));
}

// A Seismic Charge going off: its rule's damage to every enemy in reach, the same to a craft as to a ship, as its ring
// comes to it. One that is past `radius` before the ring is there is not hurt.
export function seismic(world, u, x, y, z, rule, proj) {
  const from = world.time,
    hit = new Set(),
    go = () => {
      const r = Math.min(rule.radius, (world.time - from) * rule.wave);
      for (const o of world.units.slice()) {
        if (hit.has(o) || o.dead || o.hyper || o.player.id < 0 || o.player.team === u.player.team || !o.targetableUnit) continue;
        const d = Math.max(0, Math.hypot(o.x - x, o.y - y, (o.z || 0) - z) - (o.hitRadius || 0));
        if (d > r) continue;
        hit.add(o);
        world.damage(o, rule.damage + (rule.edge - rule.damage) * (d / rule.radius), { damageType: 'Damage_Default', attacker: u.player, from: u });
      }
      if (r < rule.radius) world.delayed(1 / 30, x, y, z, go);
    };
  // (told to every page that shows this battle: sfnetwire.js FORWARD, sfnetclient.js; and to this one)
  const blast = { x, y, z, radius: rule.radius, wave: rule.wave, proj: proj?.name || '' };
  showSeismic(world, blast);
  world.onEvent?.('sfSeismic', blast);
  go();
}

// A Seismic Charge's blast, for this page to draw and sound (sfherofx.js).
export function showSeismic(world, blast) {
  if (world.modelOpts?.headless) return;
  (world.seismicBlasts ||= []).push({ ...blast, at: heroNow(world) });
}

export const isHeroCraft = u => u?.type?._sfKind === 'hero';

// A Hero craft's abilities: its kit's in place of its game's of those kinds (sfstats.js calls it for each Hero craft it
// readies, on the host and on every page).
const kitted = new WeakMap();
export function boundHeroAbilities(u) {
  if (!isHeroCraft(u) || !u.abilities || kitted.get(u) === u.abilities) return;
  const own = u.abilities.map(st => st.def),
    key = [u.squad?.type?.name, u.type?.name].find(n => n && heroKit(sfSource(), n)) || u.squad?.type?.name || u.type?.name,
    defs = kitDefs(key, own);
  u.abilities = [...u.abilities.filter(st => !SF_HERO_RULES[st.def.kind]), ...defs.map(def => ({ def, active: false, timer: 0, cooldown: 0, data: null, acc: 0, auto: false, pend: false }))];
  u.tickedAbilities = u.passives?.length ? u.abilities.concat(u.passives) : u.abilities;
  kitted.set(u, u.abilities);
}

// The Hero abilities a Hero squadron's leader brings: their names (the Hangar's briefing), and their kinds.
function leadAbilities(key) {
  const t = db.type(key),
    lead = db.type(t?.list?.('Squadron_Units')?.[0] || '') || t;
  return lead ? kitDefs(key, parseAbilities(lead)) : [];
}
export const heroAbilityNames = key => leadAbilities(key).map(d => String(d.label || d.kind).toUpperCase());
export const heroAbilityKinds = key => leadAbilities(key).map(d => d.kind);

// The abilities the Hero Ability key fires, in the order it tries them.
// Only the Hero itself has them: its squadron's leader (sfstats.js heroLead), not its wingmen.
export function heroAbilities(u) {
  if (!u?.abilities?.length) return [];
  const lead = u.squad?.heroLead;
  if (lead && (u.member ?? 0) !== lead.member) return [];
  return u.abilities.filter(st => st.def.sfHero);
}

// The time in the battle its marks go by: a joined page's own clock starts when it comes in (sfnetclient.js sets how far
// the host's is ahead of it).
export const heroNow = world => world.time + (world.sfAhead || 0);

// On a page that shows another's battle: what the marks say is on is put on this page's copies, so a craft flown here
// has its Rapid Fire, its speed and its turn, one held flies slowed, and a hidden one is hidden (sfnetclient.js, each step).
export function heroSync(world) {
  const me = world.units.find(u => u.id === world.possessedEntityId),
    now = heroNow(world),
    held = [];
  for (const u of world.units) {
    const list = u.sfHeroOn;
    if (!list || u.dead) continue;
    let changed = false;
    for (const st of u.abilities) {
      const def = st.def;
      if (!def.sfHero || !(def.duration > 0)) continue;
      const e = list.find(x => x.k === def.kind),
        on = !!e && now < e.at + def.duration;
      if (on !== st.active) changed = true;
      st.active = on;
      if (!on) continue;
      st.timer = Math.min(def.duration, e.at + def.duration - now);
      st.data = { t: now - e.at, target: e.to?.[0] };
      if (def.kind === 'SENSOR_JAMMING') jam(world, u, def);
    }
    if (changed) refreshMods(u);
    if (me) for (const e of list) if (now < e.till && e.to?.includes(me)) held.push([u, e]);
  }
  if (!me) return;
  const kindOf = e => (e.k === 'SF_BUZZ' ? (e.on ? 'SF_BUZZ' : null) : SF_HERO_RULES[e.k].hold),
    had = me.statuses.length;
  me.statuses = me.statuses.filter(s => !s.sfPage || held.some(([u, e]) => s.source === u && kindOf(e) === s.kind));
  let changed = me.statuses.length !== had;
  for (const [u, e] of held) {
    const kind = kindOf(e);
    if (!kind || me.statuses.some(s => s.kind === kind && s.source === u)) continue;
    const R = SF_HERO_RULES[e.k];
    me.statuses.push({ kind, source: u, sfPage: true, dur: e.till - e.at, until: e.till - (world.sfAhead || 0), ...(kind === 'SF_TRACTOR' ? { speed: R.speed, turn: R.turn } : {}) });
    changed = true;
  }
  if (changed) refreshMods(me);
}
function jam(world, u, def) {
  const r = def.node.num('Effective_Radius', 0);
  for (const o of world.units) if (!o.dead && o.isMobile && o.player.team === u.player.team && apart(o, u) <= r) o.jammedAt = world.time;
}

// What an enemy Hero is doing to the craft `u`, for its pilot's HUD: { kind, left (s), label, by }, or null. `kind` is
// that of the ability; `left` is how long until it lands or lets go.
export function heroThreat(world, u) {
  let worst = null;
  for (const o of world.units) {
    if (!o.sfHeroOn?.length || o.dead || !foes(u, o)) continue;
    for (const e of o.sfHeroOn) {
      const left = e.till - heroNow(world);
      if (left <= 0) continue;
      const near = e.k === 'HARMONIC_BOMB' && Math.hypot(e.x - u.x, e.y - u.y, e.z - (u.z || 0));
      if (near !== false ? near > SF_HERO_RULES.HARMONIC_BOMB.radius * 1.15 : !(e.to?.[0] === u) || (e.k === 'SF_BUZZ' && !e.on) || e.k === 'SF_CLUSTER') continue;
      if (worst && worst.left < left) continue;
      const def = o.abilities?.find(st => st.def.kind === e.k)?.def;
      worst = { kind: e.k, left, label: String(def?.label || '').toUpperCase(), by: o, far: near === false ? null : Math.round(near) };
    }
  }
  return worst;
}

// What the pilot's HUD shows of each: [kind, label, seconds left active (0 when not), seconds to wait, its whole wait].
export function heroAbilityView(u) {
  return heroAbilities(u).map(st => [
    st.def.kind,
    String(st.def.label || st.def.kind).toUpperCase(),
    st.active ? Math.max(0, st.timer || 0) : 0,
    st.active ? 0 : Math.max(0, st.cooldown || 0),
    st.def.recharge || 0
  ]);
}

// Why the ability `kind` of `u`, aimed at a target, cannot go off at `target` now ('' when it can, or is not aimed): the
// pilot's HUD shows it in place of READY, and the key passes over it (useHeroAbility).
export function heroAbilityBlock(u, kind, target) {
  const st = u?.abilities?.find(s => s.def.kind === kind);
  // (none works in a nebula, nor for a few seconds after, as in the strategy game)
  if (st && (u.abilityLock || 0) > (u.world?.time ?? 0)) return 'BLOCKED BY NEBULA';
  if (st && kind === 'SF_CLUSTER') return clusterMarks(u.world, u).length ? '' : 'NO CRAFT AHEAD';
  if (!st || st.def.target !== 'unit') return '';
  const t = target?.isSquad ? target.fighters.find(f => !f.dead) : target;
  if (!t || t.dead || t.free || !t.type || t.x === undefined || !t.player || t.player.id < 0 || t.player.team === u.player.team) return 'LOCK A TARGET';
  if (!validTarget(st.def, t)) return 'WRONG TARGET';
  const R = SF_HERO_RULES[kind],
    range = R?.range ?? st.def.range;
  if ((kind === 'SF_TRACTOR' || kind === 'SF_BUZZ') && !t.isFighter) return 'WRONG TARGET';
  if (range && !inRange(u, t, range)) return 'OUT OF RANGE';
  return R?.cone && ahead(u, t) < R.cone ? 'AIM AT IT' : '';
}

// A pilot's Hero Ability key: stops a Stealth that is on, else fires the first ability ready. `target` is the pilot's
// locked target, for the abilities aimed at one. Returns the ability fired (or stopped), or null.
export function useHeroAbility(world, u, target = null) {
  const list = heroAbilities(u);
  const hidden = list.find(st => st.active && st.def.kind === 'STEALTH');
  if (hidden) {
    useAbility(world, u, 'STEALTH', false);
    return hidden.def.kind;
  }
  for (const st of list) {
    if (st.active || st.cooldown > 0) continue;
    const aimed = st.def.target === 'unit';
    const t = aimed ? (target?.isSquad ? target.fighters.find(f => !f.dead) : target) : null;
    if (heroAbilityBlock(u, st.def.kind, t)) continue;
    if (!useAbility(world, u, st.def.kind, true, t)) return st.def.kind;
  }
  return null;
}

// Each step for a Hero craft with abilities: a Stealth ends as its pilot fires.
export function heroAbilityStep(world, u, firing) {
  if (firing && u.cloaked && u.abilities?.some(st => st.active && st.def.kind === 'STEALTH' && st.def.sfHero)) useAbility(world, u, 'STEALTH', false);
}

// An AI Hero pilot's use of its abilities (every half second): each when it helps, by the craft's state and its target.
export function heroAiAbilities(world, u) {
  const list = heroAbilities(u);
  if (!list.length || (u.abilityLock || 0) > world.time) return;
  const shield = u.maxShield > 0 ? u.shield / u.maxShield : 0,
    pools = (u.health + (u.shield || 0)) / Math.max(1, u.maxHealth + (u.maxShield || 0)),
    hurt = pools < 0.5 && shield < 0.3,
    // (its own target, its squadron's, or what its guns are on)
    raw = [u.target, u.squad?.target, u.fstate?.fireAt].find(t => t && !t.dead && t.type),
    tgt = raw ? (raw.isSquad ? raw.fighters.find(f => !f.dead) : raw) : null,
    d = tgt ? Math.hypot(tgt.x - u.x, tgt.y - u.y, (tgt.z || 0) - (u.z || 0)) : Infinity,
    near = d < 1200;
  // (hidden, it comes out to fight again once its shields are back and a target is near)
  const hid = list.find(st => st.active && st.def.kind === 'STEALTH');
  if (hid && shield > 0.5 && near) useAbility(world, u, 'STEALTH', false);
  const takes = AI_TAKES[difficultyOf(world, u)] ?? 1;
  for (const st of list) {
    if (st.active || st.cooldown > 0) continue;
    const k = st.def.kind,
      craft = tgt?.isFighter && foes(u, tgt),
      aim = tgt ? ahead(u, tgt) : -1;
    let want = false;
    if (k === 'INVULNERABILITY' || k === 'STEALTH') want = hurt;
    else if (k === 'SENSOR_JAMMING') want = hurt || homingOn(world, u);
    else if (k === 'POWER_TO_WEAPONS') want = near;
    else if (k === 'TURBO') want = hurt || (tgt && d > 2500);
    else if (k === 'HARMONIC_BOMB' || k === 'SF_CLOUD') want = enemyBehind(world, u);
    else if (k === 'LUCKY_SHOT') want = !!tgt && d < (st.def.range || 1200) && foes(u, tgt);
    else if (k === 'CORRUPT_SYSTEMS') want = !!tgt && foes(u, tgt) && d < 800 && aim > 0.75;
    else if (k === 'SF_TRACTOR') want = craft && d < 800 && aim > 0.9;
    else if (k === 'SF_BUZZ') want = craft && d < 900 && d > 200 && aim > 0.8;
    else if (k === 'SF_FOCUS') want = !!tgt && foes(u, tgt) && d < 1100 && aim > 0.8;
    else if (k === 'SF_EVADE') want = enemyBehind(world, u) || (craft && d < 900 && aim < 0.75);
    else if (k === 'SF_SHIELD') want = shield < 0.35 && near;
    else if (k === 'SF_CLUSTER') want = clusterMarks(world, u).filter(o => apart(u, o) < 900).length >= (d < 700 ? 1 : 2);
    if (!want || (takes < 1 && simRandom() > takes)) continue;
    if (st.def.target === 'unit' && heroAbilityBlock(u, k, tgt)) continue;
    if (!useAbility(world, u, k, true, st.def.target === 'unit' ? tgt : null)) return;
  }
}

// Whether a homing shot of the enemy's is flying at `u`.
function homingOn(world, u) {
  for (const s of world.projectiles || []) if (!s.dead && s.homing && s.target === u && s.team !== u.player.team) return true;
  return false;
}

// Whether an enemy craft is close behind `u` (a Seismic Charge's mark).
function enemyBehind(world, u) {
  const cp = Math.cos(u.pitch || 0),
    fx = Math.cos(u.heading) * cp,
    fy = Math.sin(u.heading) * cp,
    fz = Math.sin(u.pitch || 0);
  for (const o of world.units) {
    if (o.dead || !o.isFighter || o.player.id < 0 || o.player.team === u.player.team) continue;
    const dx = o.x - u.x,
      dy = o.y - u.y,
      dz = (o.z || 0) - (u.z || 0),
      d = Math.hypot(dx, dy, dz);
    if (d < 350 && d > 1 && (dx * fx + dy * fy + dz * fz) / d < -0.5) return true;
  }
  return false;
}
