// What flying feels like in the starfighter modes, for the pilot at this machine: the sound of their own engine, craft
// passing close by, the deep engines of big ships, the rush of skimming a big hull fast, hits, failing shields and
// hull alarms, the quiet inside the hyperspace tunnel, the strain of a long hard turn, and the shaking of the view that
// goes with them.
// Sound and view only. It reads the battle and never changes it, so it needs no part in a multiplayer game's lockstep.

import { db } from '../gamedata.js';
import { ionLeft } from './sfion.js';
import { slipOut } from './sfslip.js';
import { HEAT, gunsLocked, heatOf } from './sfheat.js';
import { sfCraftFlight, starfighterCapabilities } from './sfdefs.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const SND = {
  hull: 'SFX_Asteroid_Detonation',
  shield: 'SFX_Shield_Absorb_Detonation',
  shieldsDown: 'Unit_Shields_Go_Down',
  shieldsUp: 'Unit_Shields_Go_Back_Up',
  alarm: 'Structure_Orbital_LRS_Alarm',
  ion: 'SFX_Magnepulse_Detonation',
  // (the base game's, else the mods')
  hot: ['Unit_Katarn_Bomb_Beep_SFX', 'SFX_Bomb_Beep'],
  gunsOff: 'GUI_Toggle_Shields_Off',
  gunsOn: 'GUI_Weapon_Ready_SFX',
  boost: 'Unit_Turbo_Boost',
  dropOut: 'Unit_Ship_Hyperspace_Enter',
  tunnel: 'Unit_Star_Destroyer_Moving_Engine_Loop',
  engine: 'Unit_X_Wing_Cinematic_Engine_Loop'
};
// Seconds between the beeps of guns getting hot at most: a pilot who holds the trigger hears it once in a while, not
// every time.
const HOT_EVERY = 20;
// Hulls at least this long (half length) sound and feel like big ships.
const BIG = 90;
// A craft that will pass within FLY_BY of the pilot in the next FLY_BY_LEAD seconds is heard going by: the recordings
// build up to the pass themselves.
const FLY_BY = 190;
const FLY_BY_LEAD = 0.7;
const NEAR_ENGINES = 4;
// How hard a turn must be (a share of the craft's hardest) before it strains the craft and pilot, and how long the
// strain takes to build and to pass (seconds).
const STRAIN = { from: 0.55, build: 1.1, pass: 0.4 };
// Skimming a big hull: felt within `reach` of it (looking out each side of the craft, and above and below), from `from`
// times the craft's top speed and fully at `full` times (cruising), building and passing over `build` and `pass`
// seconds. `loud` is the rush's volume at its fullest, `low` and `high` its pitch (Hz) from faint to full.
export const SKIM = { reach: 260, from: 0.6, full: 1.6, build: 0.15, pass: 0.6, loud: 0.3, low: 320, high: 1500 };

// How hard the craft is turning, 0 to 1 of the hardest it can.
export function turnLoad(u) {
  const st = u?.fstate;
  if (!st || !(st.rotVelYaw || st.rotVelPitch)) return 0;
  const p = starfighterCapabilities(u).profile;
  return clamp(Math.hypot((st.rotVelYaw || 0) / p.yawRate, (st.rotVelPitch || 0) / p.pitchRate), 0, 1);
}

const velocity = (u, out) => {
  const p = u.pitch || 0,
    s = u.speed || 0;
  out.x = Math.cos(u.heading) * Math.cos(p) * s;
  out.y = Math.sin(u.heading) * Math.cos(p) * s;
  out.z = Math.sin(p) * s;
  return out;
};

// When two craft are nearest each other, in seconds from now, and how far apart they are then.
export function closestPass(a, b) {
  const va = velocity(a, {}),
    vb = velocity(b, {}),
    x = b.x - a.x,
    y = b.y - a.y,
    z = (b.z || 0) - (a.z || 0),
    vx = vb.x - va.x,
    vy = vb.y - va.y,
    vz = vb.z - va.z,
    v2 = vx * vx + vy * vy + vz * vz;
  if (v2 < 1) return { t: Infinity, gap: Infinity, speed: 0 };
  const t = -(x * vx + y * vy + z * vz) / v2;
  return { t, gap: Math.hypot(x + vx * t, y + vy * t, z + vz * t), speed: Math.sqrt(v2) };
}

// The engines of a big ship: where they are (its stern), and how deep, loud and far-reaching they sound for its size.
export function shipEngine(u) {
  const a = u.hitA || BIG,
    p = u.pitch || 0,
    back = a * 0.85;
  return {
    x: u.x - Math.cos(u.heading) * Math.cos(p) * back,
    y: u.y - Math.sin(u.heading) * Math.cos(p) * back,
    z: (u.z || 0) - Math.sin(p) * back,
    volume: clamp(0.75 + a / 1400, 0.75, 1.8),
    rate: clamp(1.12 - Math.log2(a / BIG) * 0.1, 0.5, 1.12),
    reach: clamp(a / 320, 1, 5)
  };
}

// The base game's own weather loops, for a craft low over a land map (sflandkick.js KINDS).
const LAND_WIND = { dust: 'Weather_Ambient_Light_Medium_Sandstorm_Loop', snow: 'Weather_Ambient_Medium_Snow_Loop', water: 'Ambient_Waterfall_Loop' };

export class FlightFeel {
  constructor(audio) {
    this.audio = audio;
    this.heard = new Map();
    this.forget(0);
  }

  // A new craft starts from how it is now, so its first reading never sounds like a change.
  forget(id) {
    this.id = id;
    this.down = null;
    this.alarm = null;
    this.ion = null;
    this.guns = 0;
    this.boosting = false;
    this.cruising = false;
    this.cruiseK = this.spoolDip = 0;
  }

  // Plays `name`, or the first of a list of names this game has.
  say(name, volume = 1) {
    if (Array.isArray(name)) name = name.find(n => db.sfx.has(n.toUpperCase())) || name.at(-1);
    if (!name) return;
    this.audio.boostNext = volume;
    this.audio.play(name);
  }

  // The pilot's craft has been hit: `d.dmg` is how hard, `d.shield` whether its shields took it.
  damaged(d, chase) {
    const now = performance.now(),
      hard = clamp((d?.dmg || 1) / 30, 0, 1);
    chase?.addShake(d?.shield ? 0.08 + 0.14 * hard : 0.18 + 0.3 * hard);
    if (now - (this.lastHit || 0) < 110) return;
    this.lastHit = now;
    this.say(d?.shield ? SND.shield : SND.hull, d?.shield ? 0.4 + 0.3 * hard : 0.75 + 0.6 * hard);
  }

  // Every frame: `lead` is the pilot's craft, if they have one.
  update(world, lead, input, chase) {
    const riding = !!lead?.hyper && !lead.hyper.fly && !world.winner && !slipOut(lead);
    // In hyperspace the battle cannot be heard; coming out of it, all of it can at once.
    if (riding !== !!this.riding) {
      this.riding = riding;
      this.audio.sealed = riding;
      if (!riding && lead && !lead.dead && lead.id === this.ridingId) this.say(SND.dropOut, 0.9);
      this.ridingId = riding ? lead.id : 0;
    }
    if (chase) chase.rumble = 0;
    const at = performance.now(),
      dt = clamp((at - (this.strainAt || at)) / 1000, 0, 0.1);
    this.strainAt = at;
    if (!lead || lead.dead || riding || world.winner) {
      this.strain = this.skim = 0;
      if (chase) chase.strain = chase.skim = 0;
      this.rush(0);
      this.forget(0);
      return;
    }
    if (lead.id !== this.id) this.forget(lead.id);
    this.warnings(lead, chase);
    if (input?.boosting && !this.boosting) this.say(SND.boost, 0.55);
    this.boosting = !!input?.boosting;
    // Cruising lifts the engine's note; when it ends the note sinks with the speed, after a brief sag (sfcruise.js)
    const cr = lead.fstate?.cruise,
      cruising = cr?.speed > 0;
    if (this.cruising && !cruising && cr?.drop > 0) this.spoolDip = 1;
    this.cruising = cruising;
    this.cruiseK = (this.cruiseK || 0) + ((cruising ? 1 : 0) - (this.cruiseK || 0)) * (1 - Math.exp(-dt / (cruising ? 1.5 : 0.5)));
    this.spoolDip = Math.max(0, (this.spoolDip || 0) - dt / 0.7);
    this.flyBys(world, lead);
    const load = Math.max(0, (turnLoad(lead) - STRAIN.from) / (1 - STRAIN.from));
    this.strain = (this.strain || 0) + (load - (this.strain || 0)) * (1 - Math.exp(-dt / (load > (this.strain || 0) ? STRAIN.build : STRAIN.pass)));
    const skim = this.skimOf(world, lead);
    this.skim = (this.skim || 0) + (skim - (this.skim || 0)) * (1 - Math.exp(-dt / (skim > (this.skim || 0) ? SKIM.build : SKIM.pass)));
    this.rush(this.skim);
    if (chase) {
      chase.strain = this.strain;
      chase.skim = this.skim;
      // A hard turn rumbles the view, except from the hull camera, where it reads as the craft jittering.
      chase.rumble = Math.max(this.wake(world, lead), this.strain * 0.8 * (1 - Math.min(1, chase.hullBlend || 0)));
    }
  }

  // How hard the pilot is skimming a big hull, 0 to 1: how near it is, out to SKIM.reach, by how fast they fly.
  skimOf(world, lead) {
    const top = (lead.maxSpeed || 1) * sfCraftFlight(lead.type).pace,
      fast = clamp(((lead.speed || 0) / top - SKIM.from) / (SKIM.full - SKIM.from), 0, 1);
    if (!fast) return 0;
    const R = SKIM.reach,
      x = lead.x,
      y = lead.y,
      z = lead.z || 0,
      ch = Math.cos(lead.heading),
      sh = Math.sin(lead.heading),
      cp = Math.cos(lead.pitch || 0),
      sp = Math.sin(lead.pitch || 0),
      // (right, left, up and down from the craft's path)
      dirs = [sh, -ch, 0, -sh, ch, 0, -ch * sp, -sh * sp, cp, ch * sp, sh * sp, -cp];
    let near = R;
    for (const u of world.units) {
      if (u.isFighter || u.dead || u.hyper || !(u.hitA >= BIG)) continue;
      const r = Math.max(u.hitA || 0, u.hitB || 0, u.hitC || 0, u.visualRadius || 0) + R;
      if (Math.abs(u.x - x) > r || Math.abs(u.y - y) > r || Math.abs((u.z || 0) - z) > r) continue;
      for (let i = 0; i < 12; i += 3) {
        const t = world.meshStepNormal(u, x, y, z, x + dirs[i] * R, y + dirs[i + 1] * R, z + dirs[i + 2] * R, null);
        if (t >= 0 && t * R < near) near = t * R;
      }
    }
    const close = 1 - near / R;
    return close * close * (3 - 2 * close) * fast;
  }

  // The rush of air that is not there, `k` from 0 to 1: noise, louder and higher the harder the pilot skims.
  rush(k) {
    const a = this.audio,
      ctx = a?.ctx;
    if (!ctx || !a.master) return;
    if (!this.rushGain) {
      if (!(k > 0.01)) return;
      const len = Math.floor(ctx.sampleRate * 2),
        buf = ctx.createBuffer(1, len, ctx.sampleRate),
        data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(),
        band = ctx.createBiquadFilter(),
        gain = ctx.createGain();
      src.buffer = buf;
      src.loop = true;
      band.type = 'bandpass';
      band.Q.value = 0.7;
      gain.gain.value = 0;
      src.connect(band).connect(gain).connect(a.master);
      src.start();
      this.rushSource = src;
      this.rushGain = gain;
      this.rushBand = band;
    }
    const now = ctx.currentTime,
      level = a.sealed ? 0 : a.ducked(a.sfxVolume) * SKIM.loud * k * k;
    this.rushGain.gain.setTargetAtTime(level, now, 0.12);
    this.rushBand.frequency.setTargetAtTime(SKIM.low + (SKIM.high - SKIM.low) * k, now, 0.15);
  }

  warnings(lead, chase) {
    if (lead.maxShield > 0) {
      const k = lead.shield / lead.maxShield;
      if (this.down === null) this.down = k <= 0;
      else if (!this.down && k <= 0) {
        this.down = true;
        this.say(SND.shieldsDown, 0.8);
        chase?.addShake(0.35);
      } else if (this.down && k >= 0.25) {
        this.down = false;
        this.say(SND.shieldsUp, 0.5);
      }
    }
    // One alarm as the hull passes 30%, another at 15%, and neither again until it has been repaired.
    const hull = lead.maxHealth > 0 ? lead.health / lead.maxHealth : 1,
      level = hull <= 0.15 ? 2 : hull <= 0.3 ? 1 : 0;
    if (this.alarm === null) this.alarm = level;
    else if (level > this.alarm) {
      this.alarm = level;
      this.say(SND.alarm, 0.6);
    } else if (hull > 0.4) this.alarm = 0;
    // Guns: a beep as they get hot, another sound as they overheat, and one when they can fire again.
    const now = lead.world?.time ?? 0,
      heat = heatOf(lead, now),
      guns = gunsLocked(lead, now) ? 2 : heat >= HEAT.warn || (this.guns === 1 && heat > HEAT.warn - 0.2) ? 1 : 0;
    if (guns === 2 && this.guns !== 2) this.say(SND.gunsOff, 0.8);
    else if (guns === 1 && !this.guns && now - (this.hotAt ?? -99) > HOT_EVERY) {
      this.hotAt = now;
      this.say(SND.hot, 0.5);
    }
    else if (this.guns === 2 && guns !== 2) this.say(SND.gunsOn, 0.6);
    this.guns = guns;
    const ion = ionLeft(lead) > 0;
    if (ion && this.ion === false) {
      this.say(SND.ion, 0.6);
      chase?.addShake(0.5);
    }
    this.ion = ion;
  }

  flyBys(world, lead) {
    const now = world.time;
    if (now < (this.nextFlyBy || 0)) {
      // A new battle starts its clock again.
      if (this.nextFlyBy - now > 1) this.nextFlyBy = 0;
      return;
    }
    const bit = world.viewer ? world.viewer.bit : 0;
    for (const u of world.units) {
      if (!u.isFighter || u.dead || u.hyper || u === lead || (bit && !(u.seenBy & bit))) continue;
      if (Math.abs(u.x - lead.x) > 700 || Math.abs(u.y - lead.y) > 700 || Math.abs((u.z || 0) - (lead.z || 0)) > 700) continue;
      if (Math.abs(now - (this.heard.get(u.id) ?? -99)) < 5) continue;
      const name = u.type.str('SFXEvent_Ambient_Moving');
      if (!name) continue;
      const pass = closestPass(lead, u);
      if (!(pass.t > 0 && pass.t < FLY_BY_LEAD && pass.gap < FLY_BY && pass.speed > 90)) continue;
      if (this.heard.size > 200) this.heard.clear();
      this.heard.set(u.id, now);
      this.nextFlyBy = now + 0.5;
      this.audio.boostNext = 1.2;
      this.audio.playFrom(u, name, u.x, u.y, u.z);
      return;
    }
  }

  // How much the view trembles in the wake of the nearest big ship's engines, 0 to 1.
  wake(world, lead) {
    let most = 0;
    for (const u of world.units) {
      if (u.isFighter || u.dead || u.hyper || !(u.hitA >= BIG) || !(u.speed > 2) || !u.type.str('SFXEvent_Engine_Moving_Loop')) continue;
      const range = 260 + u.hitA * 0.45;
      if (Math.abs(u.x - lead.x) > u.hitA + range || Math.abs(u.y - lead.y) > u.hitA + range) continue;
      const e = shipEngine(u),
        d = Math.hypot(e.x - lead.x, e.y - lead.y, e.z - (lead.z || 0));
      if (d < range) most = Math.max(most, (1 - d / range) * clamp(u.hitA / 700, 0.3, 1));
    }
    return most;
  }

  // The engine sounds for this moment, from the battle's own list of them (World.loopEmitters).
  loops(world, lead, input, list) {
    const ear = this.audio.ear,
      own = lead && !lead.dead && !world.winner ? lead.type.str('SFXEvent_Engine_Cinematic_Focus_Loop') || SND.engine : '';
    if (this.riding && own) {
      list.length = 0;
      list.push({ id: 'tunnel', event: SND.tunnel, x: ear.x, y: ear.y, z: ear.z, volume: 1.3, rate: 0.6 });
      list.push({ id: 'own', event: own, x: ear.x, y: ear.y, z: ear.z, volume: 0.9, rate: 1.25, most: 4 });
      return list;
    }
    let n = 0;
    for (const c of list) {
      const u = c.unit;
      if (own && u === lead) continue; // its own loop is below
      if (u && !u.isFighter && u.hitA >= BIG && u.type.str('SFXEvent_Engine_Moving_Loop')) {
        const e = shipEngine(u);
        c.x = e.x;
        c.y = e.y;
        c.z = e.z;
        c.volume = e.volume;
        c.rate = e.rate;
        c.reach = e.reach;
        c.unit = null;
      }
      list[n++] = c;
    }
    list.length = n;
    if (!own) return list;
    const bit = world.viewer ? world.viewer.bit : 0,
      near = [];
    for (const u of world.units) {
      if (!u.isFighter || u.dead || u.hyper || u === lead || (bit && !(u.seenBy & bit))) continue;
      const d = (u.x - lead.x) ** 2 + (u.y - lead.y) ** 2 + ((u.z || 0) - (lead.z || 0)) ** 2;
      if (d < 600 * 600) near.push({ u, d });
    }
    near.sort((a, b) => a.d - b.d);
    // (a craft heard close by has this in place of its own engine loop, not on top of it)
    const close = new Set();
    for (const { u } of near.slice(0, NEAR_ENGINES)) {
      const event = u.type.str('SFXEvent_Engine_Cinematic_Focus_Loop');
      if (!event) continue;
      list.push({ id: 'near' + u.id, event, x: u.x, y: u.y, unit: u, volume: 0.55, rate: 0.94 + (u.id % 7) * 0.02, reach: 0.4, most: 4 });
      close.add(u.id);
    }
    if (close.size) {
      let k = 0;
      for (const e of list) if (!close.has(e.id)) list[k++] = e;
      list.length = k;
    }
    // (low over a planet, the wind off its ground or the spray off its water: sflandkick.js)
    // (and its weather: sflanddress.js)
    if (world.sfLand?.weatherLoop) list.push({ id: 'weather', event: world.sfLand.weatherLoop, x: ear.x, y: ear.y, z: ear.z });
    const low = world.sfLand?.under;
    if (low?.k > 0.03) list.push({ id: 'ground', event: LAND_WIND[low.kind] || LAND_WIND.dust, x: ear.x, y: ear.y, z: ear.z, volume: 0.75 * low.k });
    const pace = clamp((lead.speed || 0) / Math.max(1, lead.maxSpeed || 1), 0, 1.4),
      boost = input?.boosting ? 1 : 0,
      strain = this.strain || 0,
      dead = ionLeft(lead) > 0;
    list.push({
      id: 'own',
      event: own,
      x: ear.x,
      y: ear.y,
      z: ear.z,
      volume: (0.4 + 0.3 * pace + 0.3 * boost + 0.15 * strain + 0.1 * (this.cruiseK || 0)) * (dead ? 0.6 : 1),
      rate: (0.8 + 0.25 * pace + 0.18 * boost - 0.07 * strain + 0.12 * (this.cruiseK || 0) - 0.14 * (this.spoolDip || 0)) * (dead ? 0.6 : 1),
      most: 4
    });
    return list;
  }

  // The battle is left: the page's one Audio goes on to the next screen, so nothing of this may play on there.
  stop() {
    this.riding = false;
    this.audio.sealed = false;
    this.rushSource?.stop();
    this.rushGain?.disconnect();
    this.rushSource = this.rushGain = this.rushBand = null;
  }
}
