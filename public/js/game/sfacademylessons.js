// Flight Academy's lessons: every part's (sfacademyparts.js), what each asks, and when it is done. The panel that shows
// them is sfacademyui.js; the battle they are flown in is sfacademy.js.

import { keysOf, keyName } from './keybinds.js';
import { heatOf } from './sfheat.js';
import { shipHasSFoils } from './sfplayerflight.js';
import { sfCraftFlight, starfighterCapabilities } from './sfdefs.js';
import { cruiseShare } from './sfcruise.js';
import { sfAltFire } from './sfaltfire.js';
import { heroAbilities } from './sfheroabilities.js';
import { SF_CRIT_TORPEDOES } from './abilities.js';

// Every control a lesson can hold back. The rest (pause, the controls list, HUD on and off, inverted pitch) always work.
export const LOCKABLE = new Set([
  'AIM',
  'FIRE',
  'ALT_FIRE',
  'FLIGHT_THROTTLE_UP',
  'FLIGHT_THROTTLE_DOWN',
  'FLIGHT_ROLL_LEFT',
  'FLIGHT_ROLL_RIGHT',
  'FLIGHT_BOOST',
  'FLIGHT_LEVEL',
  'FLIGHT_SFOILS',
  'FLIGHT_CAMERA',
  'FLIGHT_CINEMA',
  'FLIGHT_LOOK_BEHIND',
  'FLIGHT_TARGET',
  'FLIGHT_NEAREST',
  'FLIGHT_HARDPOINT',
  'FLIGHT_TARGET_ATTACKER',
  'FLIGHT_TARGET_CYCLE',
  'FLIGHT_WING_ATTACK',
  'FLIGHT_WING_COVER',
  'FLIGHT_WING_FORM',
  'FLIGHT_WING_SPACING',
  'FLIGHT_WING_FORMATION',
  'FLIGHT_SQUAD_PREV',
  'FLIGHT_SQUAD_NEXT'
]);

// The controller's names for the controls (sfplayerflight.js pollGamepad), and the mouse's.
const PAD = {
  AIM: 'THE RIGHT STICK',
  FIRE: 'RT',
  ALT_FIRE: 'RB',
  FLIGHT_THROTTLE_UP: 'LEFT STICK UP',
  FLIGHT_THROTTLE_DOWN: 'LEFT STICK DOWN',
  FLIGHT_ROLL_LEFT: 'LEFT STICK LEFT',
  FLIGHT_ROLL_RIGHT: 'LEFT STICK RIGHT',
  FLIGHT_BOOST: 'L3',
  FLIGHT_LEVEL: 'B',
  FLIGHT_SFOILS: 'X',
  FLIGHT_CAMERA: 'Y',
  FLIGHT_CINEMA: 'LB + D-PAD LEFT OR RIGHT',
  FLIGHT_LOOK_BEHIND: 'R3',
  FLIGHT_TARGET: 'LT',
  FLIGHT_NEAREST: 'LB + LT',
  FLIGHT_HARDPOINT: 'A',
  FLIGHT_WING_ATTACK: 'D-PAD UP',
  FLIGHT_WING_COVER: 'D-PAD DOWN',
  FLIGHT_WING_FORM: 'D-PAD LEFT',
  FLIGHT_WING_FORMATION: 'D-PAD RIGHT',
  FLIGHT_WING_SPACING: 'LB + D-PAD UP',
  FLIGHT_HERO_ABILITY: 'LB + RB',
  FLIGHT_CONTROLS: 'VIEW',
  PAUSE: 'MENU'
};
const MOUSE = { AIM: 'THE MOUSE', FIRE: 'LEFT MOUSE', ALT_FIRE: 'RIGHT MOUSE' };

// How a control reads in a lesson: the controller's button, else the mouse, else the pilot's own keys.
export function controlName(id, pad = false) {
  if (pad && PAD[id]) return PAD[id];
  if (MOUSE[id]) return MOUSE[id];
  const k = keysOf(id);
  // (the first of its keys: one name is enough to press it)
  return k.length ? keyName(k[0]).toUpperCase() : 'UNBOUND';
}

// Fills a lesson's {CONTROL} places, each name marked (KEY_OPEN, KEY_CLOSE) to be shown in bold. {=WORDS} marks
// words that name a control as they are (the controller's sticks).
export const KEY_OPEN = '',
  KEY_CLOSE = '';
export const lessonText = (text, pad = false) =>
  text.replace(/\{(=[^}]+|[A-Z_]+)\}/g, (_, id) => KEY_OPEN + (id[0] === '=' ? id.slice(1) : controlName(id, pad)) + KEY_CLOSE);

// A lesson's text for this craft and input: `padText` where the controller works differently (sticks, a shared
// target button), else `text`; either may be a function of the lesson's context.
export function lessonTextFor(L, c, pad) {
  const t = pad && L.padText ? L.padText : L.text;
  return lessonText(typeof t === 'function' ? t(c) : t, pad);
}

// How far (radians) the steering lesson wants the craft turned each way: left, right, up and down.
const STEER_EACH = 0.4;
// The cruising lesson: how far into its cruising speed the craft must get, and how near the target ship it must then be.
const CRUISE_SHARE = 0.6,
  CRUISE_NEAR = 1800;
const isMissile = c => starfighterCapabilities(c.lead).ordnanceKind === 'missile';
const deadHardpoints = t => (t?.hardpoints || []).filter(h => !h.alive).length;
// (how many of a ship's hardpoints can still be shot off)
const guns = t => (t?.hardpoints || []).filter(h => h.alive && h.destroyable && h.targetable).length;
// The drones of Fighter Types: as fast as their craft is, and a little slower.
const DRONE_FAST = 1,
  DRONE_EVEN = 0.8;
// Said the same way in every lesson that needs it.
const AT_RING = 'FIRE AT THE RING AHEAD OF IT';
const AIM_SWITCH = 'AIM AT THE DRONE AND PRESS {FLIGHT_TARGET} · THEN DO THE SAME WITH THE SHIP';
const SHIP_HARDPOINT = 'TARGET THE SHIP WITH {FLIGHT_TARGET} · PICK ONE WITH {FLIGHT_HARDPOINT}';
const hasWingmen = c => !!c.lead.squad?.fighters.some(f => f !== c.lead && !f.dead);

// Whether the pilot can give every control lesson `L` needs, with the keys (or the controller) they have.
const reachable = (id, pad) => (pad && !!PAD[id]) || !!MOUSE[id] || keysOf(id).length > 0;
export const canDo = (L, pad = false) => (L.uses || []).every(id => (Array.isArray(id) ? id.some(k => reachable(k, pad)) : reachable(id, pad)));

// The lessons, in order. `unlock`: the controls it teaches (they stay unlocked). `needs`: whether this craft has what it
// teaches. `start`: what happens as it begins. `done`: whether its task is done (`s` is the lesson's own state). `wait`:
// a lesson with no task moves on after this many seconds. A title or text can depend on the craft (a function of `c`).
// `uses`: the controls its task cannot be done without (an array in it: any one of these); with a key taken off one,
// and no controller in use, the lesson is passed over.
// `padText`: the text when the pilot flies with a controller, where it works differently from the keys.
export const LESSONS = [
  {
    id: 'welcome',
    title: 'WELCOME TO FLIGHT ACADEMY',
    text: '',
    wait: 4
  },
  {
    id: 'hud',
    title: 'READ YOUR HUD',
    text: 'THE TOP BAR SHOWS WHICH SIDE IS WINNING · YOUR CRAFT IS BOTTOM RIGHT',
    wait: 9
  },
  {
    id: 'aim',
    title: 'STEER',
    text: 'TURN LEFT, RIGHT, UP AND DOWN WITH {AIM}',
    unlock: ['AIM'],
    // (each of the four ways, this far)
    done: (c, s) => ['yawL', 'yawR', 'up', 'down'].every(k => (s[k] || 0) > STEER_EACH)
  },
  {
    id: 'throttle',
    title: 'CHANGE SPEED',
    text: 'HOLD {FLIGHT_THROTTLE_UP} FOR FULL THROTTLE · THEN HOLD {FLIGHT_THROTTLE_DOWN} TO DROP TO 33%',
    padText: 'PUSH THE {=LEFT STICK} UP FOR FULL THROTTLE · THEN PULL IT DOWN TO DROP TO 33%',
    unlock: ['FLIGHT_THROTTLE_UP', 'FLIGHT_THROTTLE_DOWN'],
    uses: ['FLIGHT_THROTTLE_UP', 'FLIGHT_THROTTLE_DOWN'],
    done: (c, s) => {
      if (c.fi.throttle > 0.95) s.full = true;
      return !!s.full && c.fi.throttle < 0.34;
    }
  },
  {
    id: 'roll',
    title: 'ROLL',
    text: 'ROLL LEFT WITH {FLIGHT_ROLL_LEFT} AND RIGHT WITH {FLIGHT_ROLL_RIGHT} · LEVEL OUT WITH {FLIGHT_LEVEL}',
    padText: 'ROLL LEFT AND RIGHT WITH THE {=LEFT STICK} · LEVEL OUT WITH {FLIGHT_LEVEL}',
    unlock: ['FLIGHT_ROLL_LEFT', 'FLIGHT_ROLL_RIGHT', 'FLIGHT_LEVEL'],
    uses: ['FLIGHT_ROLL_LEFT', 'FLIGHT_ROLL_RIGHT', 'FLIGHT_LEVEL'],
    done: (c, s) => (s.left || 0) > 0.5 && (s.right || 0) > 0.5 && !!s.levelled
  },
  {
    id: 'boost',
    title: 'BOOST',
    text: 'HOLD {FLIGHT_BOOST} · THE BOOST BAR REFILLS WHEN YOU LET GO',
    unlock: ['FLIGHT_BOOST'],
    uses: ['FLIGHT_BOOST'],
    done: (c, s) => (s.boost || 0) > 1.5
  },
  {
    id: 'sfoils',
    title: 'CLOSE YOUR S-FOILS',
    text: 'PRESS {FLIGHT_SFOILS} TO FLY FASTER · PRESS IT AGAIN TO FIRE',
    unlock: ['FLIGHT_SFOILS'],
    uses: ['FLIGHT_SFOILS'],
    needs: c => shipHasSFoils(c.lead),
    done: (c, s) => {
      if (c.fi.sFoils === false) s.closed = true;
      return !!s.closed && c.fi.sFoils !== false;
    }
  },
  {
    id: 'cruise',
    title: 'CRUISE',
    text: 'FLY STRAIGHT AT THE SHIP ON FULL THROTTLE · FIRING OR A HARD TURN ENDS THE CRUISE',
    // (done once the craft has cruised and is near the ship, where the next lessons are flown)
    done: (c, s) => {
      if (cruiseShare(c.lead, c.lead.maxSpeed * sfCraftFlight(c.lead.type).pace) > CRUISE_SHARE) s.cruised = true;
      return !!s.cruised && !!c.target && Math.hypot(c.lead.x - c.target.x, c.lead.y - c.target.y) < CRUISE_NEAR + (c.target.hitA || 0);
    }
  },
  {
    id: 'fire',
    title: 'FIRE YOUR BLASTERS',
    text: 'AIM AT THE SHIP AND HOLD {FIRE} · STOP BEFORE THEY OVERHEAT',
    unlock: ['FIRE'],
    done: c => heatOf(c.lead, c.world.time) > 0.5
  },
  {
    id: 'target',
    title: 'TARGET THE SHIP',
    text: 'AIM AT IT AND PRESS {FLIGHT_TARGET} · {FLIGHT_NEAREST} TARGETS THE NEAREST ENEMY',
    unlock: ['FLIGHT_TARGET', 'FLIGHT_NEAREST'],
    uses: [['FLIGHT_TARGET', 'FLIGHT_NEAREST']],
    done: c => !!c.target && c.ui.battlefrontTarget === c.target
  },
  {
    id: 'hardpoint',
    title: 'DESTROY A HARDPOINT',
    text: 'PICK ONE WITH {FLIGHT_HARDPOINT} · AIM AT IT AND FIRE',
    unlock: ['FLIGHT_HARDPOINT'],
    start: (c, s) => (s.lost = deadHardpoints(c.target)),
    done: (c, s) => !guns(c.target) || deadHardpoints(c.target) > s.lost
  },
  {
    id: 'torpedo',
    // (a missile does not lock: it tracks the pilot's target while that is nearly dead ahead, sfordnance.js TRACK)
    title: c => (isMissile(c) ? 'FIRE A MISSILE' : 'FIRE A TORPEDO'),
    text: c => (isMissile(c) ? 'AIM AT THE SHIP AND PRESS {ALT_FIRE} · MISSILES FOLLOW WHAT IS DEAD AHEAD' : 'AIM AT THE SHIP UNTIL THE TORPEDO LOCKS · THEN PRESS {ALT_FIRE}'),
    unlock: ['ALT_FIRE'],
    needs: c => starfighterCapabilities(c.lead).canTorp,
    start: (c, s) => (s.ammo = c.ui.torpAmmo ?? 0),
    // (a torpedo only counts fired with a lock; a missile has none. One fired without is given back, so there is always
    // another to try with.)
    done: (c, s) => {
      if ((c.ui.torpAmmo ?? 0) < s.ammo && (isMissile(c) || s.locked)) s.fired = true;
      c.mode.academyRearm(c.ui);
      s.ammo = c.ui.torpAmmo ?? 0;
      return !!s.fired;
    }
  },
  {
    id: 'alt',
    title: c => (sfAltFire(c.lead) === 'ion' ? 'FIRE AN ION SHOT' : 'FIRE A LINKED SHOT'),
    text: 'HOLD {ALT_FIRE} TO CHARGE IT · LET GO TO FIRE',
    unlock: ['ALT_FIRE'],
    needs: c => !starfighterCapabilities(c.lead).canTorp && !!c.ui.altFire(c.lead),
    done: c => (c.lead.fstate?.altCd || 0) > 0
  },
  {
    id: 'views',
    title: 'CHANGE YOUR VIEW',
    text: 'PRESS {FLIGHT_CAMERA} FOR COCKPIT OR CHASE · HOLD {FLIGHT_LOOK_BEHIND} TO LOOK BEHIND',
    unlock: ['FLIGHT_CAMERA', 'FLIGHT_LOOK_BEHIND'],
    uses: ['FLIGHT_CAMERA', 'FLIGHT_LOOK_BEHIND'],
    start: (c, s) => (s.from = c.fi.cameraMode),
    done: (c, s) => {
      if (c.fi.cameraMode !== s.from) s.switched = true;
      if (c.ui.r?.chase?.lookBehind) s.behind = true;
      return !!s.switched && !!s.behind;
    }
  },
  {
    id: 'cinema',
    title: 'USE A CINEMATIC CAMERA',
    text: 'HOLD {FLIGHT_CINEMA} AND PRESS 3 TO 9 · {FLIGHT_CAMERA} BRINGS BACK YOUR VIEW',
    padText: 'PRESS {FLIGHT_CINEMA} · {FLIGHT_CAMERA} BRINGS BACK YOUR VIEW',
    unlock: ['FLIGHT_CINEMA'],
    uses: ['FLIGHT_CINEMA'],
    // (done on the first cinematic camera chosen: with 1 and 2 the key gives the chase and cockpit views)
    start: (c, s) => (s.from = c.fi.cameraMode),
    done: (c, s) => {
      const m = c.fi.cameraMode;
      return m !== s.from && (m.startsWith('cine') || m === 'hull');
    }
  },
  {
    id: 'cycle',
    title: 'SWITCH TARGETS',
    text: () => (keysOf('FLIGHT_TARGET_CYCLE').length ? 'TARGET THE DRONE WITH {FLIGHT_TARGET_CYCLE} · PRESS IT AGAIN FOR THE SHIP' : AIM_SWITCH),
    padText: AIM_SWITCH,
    unlock: ['FLIGHT_TARGET_CYCLE'],
    uses: [['FLIGHT_TARGET', 'FLIGHT_NEAREST', 'FLIGHT_TARGET_CYCLE']],
    start: c => c.mode.academySpawnDrone(),
    done: (c, s) => {
      // (a drone shot down before it was targeted is sent again)
      if (!s.drone && !c.mode.academyDrone) c.mode.academySpawnDrone();
      const t = c.ui.battlefrontTarget;
      if (t && t === c.target) s.ship = (s.ship || 0) + 1;
      if (t && t === c.mode.academyDrone) s.drone = true;
      return !!s.drone && (s.ship || 0) > 0;
    }
  },
  {
    id: 'drone',
    title: 'SHOOT DOWN THE DRONE',
    text: AT_RING,
    start: c => c.mode.academySpawnDrone(),
    done: (c, s) => {
      if (c.mode.academyDrone) s.seen = true;
      return !!s.seen && !c.mode.academyDrone;
    }
  },
  {
    id: 'wingmen',
    title: 'ORDER YOUR WINGMEN',
    text: '{FLIGHT_WING_ATTACK} TO ATTACK YOUR TARGET, {FLIGHT_WING_COVER} TO COVER YOU, {FLIGHT_WING_FORM} TO FORM UP',
    unlock: ['FLIGHT_WING_ATTACK', 'FLIGHT_WING_COVER', 'FLIGHT_WING_FORM'],
    uses: [['FLIGHT_WING_ATTACK', 'FLIGHT_WING_COVER', 'FLIGHT_WING_FORM']],
    needs: hasWingmen,
    start: (c, s) => {
      c.mode.academyWingsFree = true;
      s.order = c.ui.wingmanDirective || 'ENGAGE AT WILL';
    },
    done: (c, s) => (c.ui.wingmanDirective || 'ENGAGE AT WILL') !== s.order
  },
  {
    id: 'formation',
    title: 'CHANGE FORMATION',
    text: 'CHANGE ITS SHAPE WITH {FLIGHT_WING_FORMATION} · CHANGE ITS SPACING WITH {FLIGHT_WING_SPACING}',
    unlock: ['FLIGHT_WING_SPACING', 'FLIGHT_WING_FORMATION'],
    uses: ['FLIGHT_WING_SPACING', 'FLIGHT_WING_FORMATION'],
    needs: hasWingmen,
    start: (c, s) => {
      s.fm = c.ui.ctl?.wingmanFormation;
      s.sp = c.ui.ctl?.wingmanSpacing;
    },
    // (each counts once it has been changed at all: a press that cycles back round to where it began still counts)
    done: (c, s) => {
      if (c.ui.ctl?.wingmanFormation !== s.fm) s.fmDone = true;
      if (c.ui.ctl?.wingmanSpacing !== s.sp) s.spDone = true;
      return !!s.fmDone && !!s.spDone;
    }
  },
  {
    id: 'pause',
    title: 'PAUSE',
    text: 'PRESS {PAUSE} · PRESS IT AGAIN TO CARRY ON',
    uses: ['PAUSE'],
    done: (c, s) => {
      if (c.ui.game.paused) s.paused = true;
      return !!s.paused && !c.ui.game.paused;
    }
  },
  {
    id: 'end',
    title: 'TRAINING COMPLETE',
    text: 'PRESS {FLIGHT_CONTROLS} IN ANY BATTLE TO SEE THE CONTROLS',
    unlock: [...LOCKABLE],
    wait: 4,
    finish: c => c.mode.academyFinish()
  }
];

const SEC = n => `${Math.round(n)} SECONDS`;

// What each kind of Hero ability does, for the pilot who has it and for one who meets it (sfheroabilities.js
// SF_HERO_RULES). `d`: the ability as its game defines it, held to those rules; `n`: its name.
const ABILITY = {
  INVULNERABILITY: { mine: d => `SHOTS DO NOT HURT YOU FOR ${SEC(d.duration)}`, foe: (n, d) => `BREAK OFF WHEN IT USES ${n} · IT LASTS ${SEC(d.duration)}` },
  POWER_TO_WEAPONS: { mine: d => `YOUR BLASTERS FIRE FASTER FOR ${SEC(d.duration)}`, foe: n => `STAY OUT OF ITS SIGHTS · ${n} OVERHEATS ITS BLASTERS SOONER` },
  TURBO: { mine: d => `YOU FLY FASTER FOR ${SEC(d.duration)}`, foe: n => `CUT INSIDE ITS TURN · ${n} MAKES IT NO MORE AGILE` },
  STEALTH: { mine: () => 'YOU ARE HIDDEN UNTIL YOU FIRE', foe: n => `WATCH FOR A GLINT · ${n} ENDS WHEN IT FIRES` },
  HARMONIC_BOMB: { mine: () => 'IT DAMAGES EVERY ENEMY NEAR IT', foe: n => `TURN AWAY WHEN IT DROPS A ${n}` },
  SENSOR_JAMMING: { mine: d => `NOTHING CAN LOCK ON TO YOU FOR ${SEC(d.duration)}`, foe: n => `USE YOUR BLASTERS · ${n} STOPS LOCKS` },
  CORRUPT_SYSTEMS: { mine: () => 'KEEP YOUR TARGET AHEAD TO DRAIN ITS SHIELDS', foe: n => `GET BEHIND IT · ${n} ONLY WORKS ON WHAT IS AHEAD` },
  LUCKY_SHOT: { mine: () => `IT HITS LIKE ${SF_CRIT_TORPEDOES} TORPEDOES`, foe: n => `TURN HARD · ${n} HITS LIKE ${SF_CRIT_TORPEDOES} TORPEDOES` },
  SF_CLUSTER: { mine: () => 'IT FIRES MISSILES AT EVERY ENEMY CRAFT AHEAD', foe: n => `TURN HARD · IT FIRES ${n}` },
  SF_TRACTOR: { mine: () => 'KEEP YOUR TARGET AHEAD TO SLOW IT', foe: n => `GET BEHIND IT · THE ${n} ONLY HOLDS WHAT IS AHEAD` },
  SF_FOCUS: { mine: () => 'YOUR SQUADRON FIRES ON YOUR TARGET', foe: n => `TURN HARD WHEN YOU ARE MARKED · IT USES ${n}` },
  SF_EVADE: { mine: d => `YOU TURN FASTER FOR ${SEC(d.duration)}`, foe: n => `BOOST CLEAR · ${n} MAKES IT NO FASTER` },
  SF_SHIELD: { mine: d => `YOUR SHIELDS KEEP FILLING FOR ${SEC(d.duration)}`, foe: n => `USE TORPEDOES · THEY GO THROUGH ITS ${n}` },
  SF_BUZZ: { mine: () => 'THEY CUT THE HULL OF YOUR TARGET', foe: n => `BOOST TO THROW OFF ITS ${n}` },
  SF_CLOUD: { mine: () => 'IT HURTS ENEMY CRAFT THAT FOLLOW YOU THROUGH IT', foe: n => `FLY ROUND ITS ${n}` }
};
// (a kind with no text here still has a card)
const abilityText = st => ABILITY[st.def.kind] || { mine: () => 'IT RECHARGES AFTER YOU USE IT', foe: n => `${AT_RING} · IT USES ${n}` };
const abilityName = st => String(st.def.label || st.def.kind).toUpperCase();

// A lesson on the pilot's Hero's `n`th ability (they are used in the order the key tries them: the first one ready). One
// that is aimed gets a drone to aim it at.
const onDrone = st => st.def.target === 'unit' || st.def.kind === 'SF_CLUSTER';
const abilityLesson = n => ({
  id: 'ability' + (n + 1),
  title: c => `USE ${abilityName(heroAbilities(c.lead)[n])}`,
  text: c => {
    const st = heroAbilities(c.lead)[n];
    return `${st.def.target === 'unit' ? 'TARGET THE DRONE, GET CLOSE AND PRESS' : onDrone(st) ? 'FACE THE DRONE, GET CLOSE AND PRESS' : 'PRESS'} {FLIGHT_HERO_ABILITY}${n ? ' AGAIN' : ''} · ${abilityText(st).mine(st.def)}`;
  },
  uses: ['FLIGHT_HERO_ABILITY'],
  needs: c => !!heroAbilities(c.lead)[n],
  start: c => {
    const st = heroAbilities(c.lead)[n];
    if (onDrone(st)) c.mode.academySpawnDrone();
  },
  // (it counts once it is used in its lesson: one still on from before runs out first, and is ready again then)
  done: (c, s) => {
    const st = heroAbilities(c.lead)[n];
    if (!st) return true;
    if (!s.ready) {
      if (st.active) return false;
      s.ready = true;
      st.cooldown = 0;
    }
    if (onDrone(st) && !c.mode.academyDrone) c.mode.academySpawnDrone();
    return st.active || st.cooldown > 0;
  }
});

// Fighter Types: one craft of each role, launched as its lesson starts.
const ROLE_WORDS = {
  interceptor: { title: 'FLY AN INTERCEPTOR', text: 'FAST, FOR SHOOTING DOWN CRAFT' },
  multirole: { title: 'FLY A MULTIROLE FIGHTER', text: 'FOR CRAFT AND SHIPS ALIKE' },
  bomber: { title: 'FLY A BOMBER', text: 'SLOW, FOR DESTROYING SHIPS' }
};
const flyRole = role => ({
  id: role,
  title: ROLE_WORDS[role].title,
  text: c => `${c.mode.academyCraftName()} · ${ROLE_WORDS[role].text}`,
  needs: c => !!c.mode.academyRole(role),
  start: c => c.mode.academyFly(c.mode.academyRole(role)),
  wait: 7
});
const withRole = (role, lesson) => ({ ...lesson, needs: c => !!c.mode.academyRole(role) && (!lesson.needs || lesson.needs(c)) });

const droneDown = {
  done: (c, s) => {
    if (c.mode.academyDrone) s.seen = true;
    return !!s.seen && !c.mode.academyDrone;
  }
};
const countTorpedoes = (c, s) => {
  const n = c.ui.torpAmmo ?? 0;
  if (n < (s.ammo ?? n)) s.fired = true;
  s.ammo = n;
};

// Every part's lessons (sfacademyparts.js).
export const PART_LESSONS = {
  basic: LESSONS,
  heroes: [
    {
      id: 'heroes',
      title: 'HEROES AND VILLAINS',
      text: c => `YOUR CRAFT: ${c.mode.academyCraftName()} · ${c.mode.academyHeroHull()} TIMES A FIGHTER'S HULL`,
      wait: 7
    },
    {
      id: 'cost',
      title: 'EARN YOUR HERO',
      text: c => `SCORE ${c.mode.academyHeroCost()} BATTLE POINTS (BP) · THEN PICK A HERO IN THE HANGAR`,
      wait: 10
    },
    abilityLesson(0),
    abilityLesson(1),
    abilityLesson(2),
    {
      id: 'recharge',
      title: 'LET IT RECHARGE',
      // (where the HUD shows it, in either view, and its colours: sfhud.js)
      text: c =>
        `READY AGAIN IN ${[...new Set(heroAbilities(c.lead).map(st => Math.round(st.def.recharge)))].join(' AND ')} SECONDS · ${c.fi.cameraMode === 'cockpit' ? 'UNDER YOUR RETICLE' : 'BOTTOM RIGHT'}: GOLD IS READY, BLUE IN USE, GREY RECHARGING`,
      needs: c => !!heroAbilities(c.lead)[0],
      wait: 10
    },
    {
      id: 'villain',
      title: 'TARGET THE ENEMY HERO',
      text: 'AIM AT IT AND PRESS {FLIGHT_TARGET}',
      uses: [['FLIGHT_TARGET', 'FLIGHT_NEAREST', 'FLIGHT_TARGET_CYCLE']],
      needs: c => c.mode.academyHasFoe(),
      start: c => c.mode.academySpawnFoe(),
      done: c => !c.mode.academyFoe || c.ui.battlefrontTarget === c.mode.academyFoe
    },
    {
      id: 'duel',
      title: 'SHOOT DOWN THE HERO',
      text: c => {
        const st = c.mode.academyFoeAbility;
        return st ? abilityText(st).foe(abilityName(st), st.def) : `${AT_RING} · STOP BEFORE YOUR BLASTERS OVERHEAT`;
      },
      needs: c => c.mode.academyHasFoe(),
      start: c => {
        c.mode.academySpawnFoe();
        c.mode.academyDuel();
      },
      done: c => !c.mode.academyFoe
    },
    // (a side with no Hero to meet: a drone)
    { id: 'drone', title: 'SHOOT DOWN THE DRONE', text: AT_RING, needs: c => !c.mode.academyHasFoe(), start: c => c.mode.academySpawnDrone(), ...droneDown },
    { id: 'end', title: 'TRAINING COMPLETE', text: 'SAVE YOUR BP FOR A HERO', wait: 5, finish: c => c.mode.academyFinish() }
  ],
  types: [
    flyRole('interceptor'),
    withRole('interceptor', {
      id: 'catch',
      title: 'SHOOT DOWN THE DRONE',
      text: `HOLD {FLIGHT_BOOST} TO CATCH UP · ${AT_RING}`,
      start: c => c.mode.academySpawnDrone(DRONE_FAST),
      ...droneDown
    }),
    flyRole('multirole'),
    withRole('multirole', {
      id: 'fighter',
      title: 'SHOOT DOWN THE DRONE',
      text: AT_RING,
      start: c => c.mode.academySpawnDrone(DRONE_EVEN),
      ...droneDown
    }),
    withRole('multirole', {
      id: 'strike',
      title: 'DESTROY A HARDPOINT',
      text: SHIP_HARDPOINT,
      start: (c, s) => (s.lost = deadHardpoints(c.target)),
      done: (c, s) => !guns(c.target) || deadHardpoints(c.target) > s.lost
    }),
    flyRole('bomber'),
    withRole('bomber', {
      id: 'run',
      title: 'DESTROY TWO HARDPOINTS',
      text: c =>
        isMissile(c)
          ? 'PICK ONE WITH {FLIGHT_HARDPOINT} · AIM AT IT AND PRESS {ALT_FIRE}'
          : 'PICK ONE WITH {FLIGHT_HARDPOINT} · AIM AT IT UNTIL THE TORPEDO LOCKS, THEN PRESS {ALT_FIRE}',
      needs: c => starfighterCapabilities(c.lead).canTorp,
      start: (c, s) => {
        s.lost = deadHardpoints(c.target);
        s.want = Math.min(2, guns(c.target));
      },
      done: (c, s) => {
        countTorpedoes(c, s);
        c.mode.academyRearm(c.ui);
        return !guns(c.target) || (!!s.fired && deadHardpoints(c.target) >= s.lost + s.want);
      }
    }),
    // (a bomber with neither torpedoes nor missiles)
    withRole('bomber', {
      id: 'bombard',
      title: 'DESTROY A HARDPOINT',
      text: SHIP_HARDPOINT,
      needs: c => !starfighterCapabilities(c.lead).canTorp,
      start: (c, s) => (s.lost = deadHardpoints(c.target)),
      done: (c, s) => !guns(c.target) || deadHardpoints(c.target) > s.lost
    }),
    { id: 'end', title: 'TRAINING COMPLETE', text: 'PICK THE RIGHT CRAFT IN THE HANGAR', wait: 5, finish: c => c.mode.academyFinish() }
  ],
  practice: [
    { id: 'practice', title: 'SHOOT DOWN THE DRONES', text: 'GREEN IS EASY, YELLOW MEDIUM, ORANGE HARD, RED HARDCORE', wait: 8 },
    {
      id: 'tally',
      title: 'QUIT WHEN YOU ARE DONE',
      text: 'OPEN THE MENU WITH {=ESC} AND PICK QUIT · YOUR KILLS ARE AT THE TOP',
      padText: 'OPEN THE MENU WITH {=LB + MENU} AND PICK QUIT · YOUR KILLS ARE AT THE TOP',
      wait: 9
    }
  ]
};
