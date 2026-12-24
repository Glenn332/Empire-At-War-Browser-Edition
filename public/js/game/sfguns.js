import { db } from '../gamedata.js';
import { modeAllows, modeDelay, rechargeDelay } from './firemodes.js';
import { sfAltFire, ALT_FIRE, altWeapon, CHARGE_TIME } from './sfaltfire.js';
import { sfIonOnly } from './sfdefs.js';
import { skillOf, DIFFICULTY } from './sfdifficulty.js';
import { sfIsRemake } from './sffactions.js';
import { gunsLocked, isGun, gunsRest, heatShot, addHeat, heatOf } from './sfheat.js';
import { useHeroAbility, heroAbilityStep } from './sfheroabilities.js';
import { MISSILE_FIGHTER_DAMAGE, TORPEDO_MIN_RANGE, gunSpeed, stockOrdnance } from './sfordnance.js';
import { playerPhysicsForShip } from './sfplayerflight.js';
import { sfGunSound, sfGunReach, sfOrdnanceSound } from './sfvoice.js';
import { simRandom } from './simrandom.js';
import { fireSound, weaponFireSound } from './weaponswap.js';
import { wrapAngle } from './fighterflight.js';

// How a craft flown as a starfighter fires: a pilot's or an AI's guns, torpedoes, missiles and alternate fire, in the
// Starfighter modes and in a space battle with Squadron piloting. sim.js calls sfFireWeapons for each such craft every
// step (moveFighters); a plain RTS fighter keeps the engine's own fireFighterWeapons.

const LOGIC_FPS = 30;
const rand = (a, b) => a + simRandom() * (b - a);
const _p2 = { x: 0, y: 0, z: 0 },
  _p3 = { x: 0, y: 0, z: 0 };

// The seconds between a Y-wing's (and the other bombers') ion turret shots, and between the Falcon's laser turret's.
export const SF_ION_TURRET_EVERY = 8;
const SF_LASER_TURRET_EVERY = 0.8;
// How far, at least, the pilot hears their own guns at full volume (the base game's fighter guns' Volume_Saturation_Distance).
const OWN_GUN_REACH = 300;

// The cone an AI craft whose guns are hardpoints (a mod's) fires them in: its type's, as the base game's craft fire in
// theirs (20 degrees each side for most, 45 for the TIE Interceptor), and never wider than the widest of those.
const CRAFT_CONE_MOST = Math.PI / 4;
function craftConeOf(world, u) {
  const c = world.fireConeOf(u);
  return (u.craftCone ||= { yaw: Math.min(c.yaw, CRAFT_CONE_MOST), pitch: Math.min(c.pitch, CRAFT_CONE_MOST) });
}

// The muzzles a craft's linked shot fires from in the Starfighter modes: its guns' own, and for a craft whose model has
// one gun point (a Remake TIE Fighter, a TR TIE/gt) two points beside it, so its linked shot is two bolts as every other
// craft's is and its guns do what its profile says.
function linkedMuzzles(ms) {
  if (ms.length >= 2) return ms;
  if (!ms.length) return [{ x: 10, y: 2.2, z: 0 }, { x: 10, y: -2.2, z: 0 }];
  const m = ms[0];
  return [{ ...m, y: m.y + 1.2 }, { ...m, y: m.y - 1.2 }];
}

// The methods World gets (sim.js). `leadOf` is its lead prediction.
export const gunMethods = ({ leadOf }) => ({
  sfFireWeapons(u, dt) {
    const st = u.fstate;
    let fireAt = st.fireAt;
    st.fireAt = null;
    const alt = this.starfighterMode ? sfAltFire(u) : null;
    if (st.altCd > 0) st.altCd = Math.max(0, st.altCd - dt);
    // (in the Starfighter modes an AI craft told to hold its fire fires nothing: guns, torpedoes, missiles; Flight
    // Academy's wingmen until the lesson on orders)
    if (this.starfighterMode && u.holdFire && !this.isPossessed(u)) return;
    if (this.isPossessed(u)) {
      if (st.torpCd > 0) st.torpCd = Math.max(0, st.torpCd - dt);
      const D = u.squad ? u.squad.direct : u.direct;
      const phys = playerPhysicsForShip(u.type);
      // (a Hero's ability key, once for each press, and its Stealth ended by firing: sfheroabilities.js)
      if (this.starfighterMode && D?.battlefront && !this.netCopy) {
        if (D.heroAbility && !st.heroAbilityHeld) useHeroAbility(this, u, D.target && D.target !== D.spot ? D.target : null);
        st.heroAbilityHeld = !!D.heroAbility;
        heroAbilityStep(this, u, D.firing);
      }
      if (phys.hasAutoTurret && !u.cloaked) this.updatePlayerAutoTurret(u, dt, st, phys);
      const torpHp = u.hardpoints?.find(h => h.isWeapon && h.alive && h.proj && /TORPEDO|MISSILE/i.test(h.proj.name));
      const ionAlt = !!this.starfighterMode && sfIonOnly(u);
      // (in the Starfighter modes a craft carries torpedoes or missiles only as the base craft of its role does: a mod's model
      // with an ordnance hardpoint does not give them to a craft whose role has none)
      const canCarryTorp = !ionAlt && !!(this.starfighterMode ? phys.canTorp : torpHp || phys.canTorp);
      if (st.torpAmmo === undefined) st.torpAmmo = canCarryTorp ? phys.torpMax || 6 : 0;
      const sFoilsClosed = !!(u.abilities?.some(a => a.def.kind === 'SPOILER_LOCK') && D?.sFoils === false);
      // (a craft with no torpedoes or missiles: the same button fires its alternate fire)
      if (alt && D?.battlefront && D.fireTorp && !this.netCopy && !u.cloaked && !sFoilsClosed && !(st.altCd > 0) && !gunsLocked(u, this.time)) {
        const at = D.target && !D.target.dead ? D.target : D.spot;
        if (at && this.fireAlt(u, alt, at, ALT_FIRE[alt].every, D.altCharge ?? 1)) {
          if ((u.spawnProtectUntil || 0) > this.time) u.spawnProtectUntil = 0;
          D.fireTorp = false;
        }
      }
      if (
        D &&
        D.battlefront &&
        D.fireTorp &&
        !this.netCopy && // (on a joined pilot's page it is the host that fires it)
        !u.cloaked &&
        !sFoilsClosed &&
        !(st.torpCd > 0) &&
        canCarryTorp &&
        st.torpAmmo > 0 &&
        (D.torpDumbfire || (D.target && !D.target.dead && !D.target.free))
      ) {
        const isMissileShip = phys.ordnanceKind === 'missile';
        const matchedHp = torpHp && (isMissileShip ? /MISSILE/i.test(torpHp.proj.name) : /TORPEDO/i.test(torpHp.proj.name)) ? torpHp : null;
        const torpProj = isMissileShip
          ? matchedHp?.proj || stockOrdnance('missile', torpHp?.proj)
          : matchedHp?.proj || stockOrdnance('torpedo', torpHp?.proj);
        if (torpProj) {
          const c = Math.cos(u.heading),
            s = Math.sin(u.heading),
            p = u.pitch || 0;
          const x = u.x + c * Math.cos(p) * 12,
            y = u.y + s * Math.cos(p) * 12,
            z = (u.z || 0) + Math.sin(p) * 12 - 0.6;
          // All concussion missiles are fast, straight unguided dumbfire ordnance (resupply at Hangar).
          let isDumb = isMissileShip || !!D.torpDumbfire || !D.target || D.target.dead || D.target.free;
          let tgt = isDumb ? D.spot : D.target.isSquad ? this.nearestOf(D.target, u) : D.target;
          if (!tgt) {
            isDumb = true;
            tgt = D.spot;
          }
          const hp = !isDumb && D.targetHp && D.targetHp.alive && D.targetHp.unit === tgt ? D.targetHp : null;
          const isTurretPad = tgt && !tgt.isFighter && (!tgt.hardpoints || !tgt.hardpoints.length);
          const torpDmg = isMissileShip
            ? tgt && tgt.isFighter
              ? MISSILE_FIGHTER_DAMAGE
              : phys.torpCapDmg || 60
            : tgt && tgt.isFighter
              ? skillOf(this, u).torpFighterDamage // (the same as an AI pilot's)
              : isTurretPad
                ? 220
                : phys.torpCapDmg || 140;
          const launchOpts = isDumb
            ? {
                range: 2400,
                damage: torpDmg,
                forward: u.heading,
                pitch: p,
                dumbfire: true,
                // (fired at no craft, so what it does goes by what it hits)
                byHit: this.starfighterMode
                  ? isMissileShip
                    ? { craft: MISSILE_FIGHTER_DAMAGE, ship: phys.torpCapDmg || 60, turret: phys.torpCapDmg || 60 }
                    : { craft: skillOf(this, u).torpFighterDamage, ship: phys.torpCapDmg || 140, turret: 220 }
                  : null,
                ...(isMissileShip
                  ? {
                      minSpeed: 540,
                      lockHp: this.starfighterMode && D.targetHp?.alive ? D.targetHp : null,
                      // (it tracks the pilot's locked target while that is in its small cone: sfordnance.js TRACK)
                      trackAt: D.target && D.target !== D.spot && !D.target.dead && !D.target.free ? (D.target.isSquad ? this.nearestOf(D.target, u) : D.target) : null
                    }
                  : {})
              }
            : { range: 2400, damage: torpDmg };
          if (tgt && this.launch(torpProj, u, tgt, hp, x, y, z, torpProj.str('Damage_Type'), null, launchOpts)) {
            if ((u.spawnProtectUntil || 0) > this.time) u.spawnProtectUntil = 0;
            st.torpAmmo--;
            st.torpCd = phys.torpReload || 7.0;
            D.fireTorp = false;
            D.torpDumbfire = false;
            if (this.viewerSees(u)) this.audio.play(sfOrdnanceSound(u.type, torpProj, matchedHp), x, y, undefined, u.z);
            this.pilotNote(u, 'sbfTorp', { ammo: st.torpAmmo, reload: st.torpCd });
          }
        }
      }
    } else if (this.fotgAI !== false && !u.cloaked && fireAt && st.mode !== 'break') {
      if (alt) this.aiAltFire(u, alt, fireAt, st);
      // AI starfighters equipped with torpedoes/missiles fire them when lined up (cadence scales with difficulty)
      if (st.aiTorpCd === undefined) st.aiTorpCd = 3.5 + (u.id % 5) * 0.9;
      if (st.aiTorpCd > 0) st.aiTorpCd = Math.max(0, st.aiTorpCd - dt);
      else {
        const phys = playerPhysicsForShip(u.type);
        const torpHp = u.hardpoints?.find(h => h.isWeapon && h.alive && h.proj && /TORPEDO|MISSILE/i.test(h.proj.name));
        // (ion-only craft carry no torpedoes or missiles in the Starfighter modes)
        if ((this.starfighterMode ? phys.canTorp : torpHp || phys.canTorp) && !(this.starfighterMode && sfIonOnly(u))) {
          const tgt = fireAt.isSquad ? this.nearestOf(fireAt, u) : fireAt;
          if (tgt && !tgt.dead && !tgt.free && (!tgt.cloaked || tgt.player === u.player)) {
            const d = Math.hypot(tgt.x - u.x, tgt.y - u.y, (tgt.z || 0) - (u.z || 0));
            const sk = skillOf(this, u);
            const isBomber = /BOMBER|Y[-_ ]?WING|B[-_ ]?WING|SKIPRAY/i.test(u.type?.name || '') || !!u.type?.categories?.().has('BOMBER');
            // Bombers conserve torpedoes for capital ships & structures; player's own AI wingmen only torpedo capitals (not fighters off your nose).
            const isPlayerWingman = !!(u.squad?.direct?.battlefront && !this.isPossessed(u));
            const isMissileShip = phys.ordnanceKind === 'missile';
            const remakeTorp = this.starfighterMode && !isMissileShip && sfIsRemake();
            const fighterChance = remakeTorp ? sk.torpFighterChance * 0.35 : sk.torpFighterChance;
            const canFireAtFighter = !tgt.isFighter
              ? true
              : isPlayerWingman
                ? false
                : isBomber
                  ? simRandom() < sk.torpBomberFighterChance
                  : fighterChance >= 1 || (fighterChance > 0 && simRandom() < fighterChance);
            const near = this.starfighterMode && tgt.isFighter && !isMissileShip ? TORPEDO_MIN_RANGE : 220;
            // (a Deep Strike strike against a hull so big that its bombers turn away from it before its middle is in range:
            // they fire from that much further out, as far as its hull box's corners)
            const past = u.sfLoad !== undefined && !tgt.isFighter ? Math.max(0, Math.max(tgt.hitRadius || 0, Math.hypot(tgt.hitA || 0, tgt.hitB || 0)) + 525 - 1650) : 0,
              far = 1650 + past;
            if (canFireAtFighter && d > near && d < far && this.inCone(u, tgt.x, tgt.y, tgt.z || 0, 0.26, 0.26, far * far)) {
              const matchedHp = torpHp && (isMissileShip ? /MISSILE/i.test(torpHp.proj.name) : /TORPEDO/i.test(torpHp.proj.name)) ? torpHp : null;
              const torpProj = isMissileShip
                ? matchedHp?.proj || stockOrdnance('missile', torpHp?.proj)
                : matchedHp?.proj || stockOrdnance('torpedo', torpHp?.proj);
              if (torpProj) {
                const hp = st.aimHp && st.aimHp.alive && st.aimHp.unit === tgt ? st.aimHp : null;
                const c = Math.cos(u.heading),
                  s = Math.sin(u.heading),
                  p = u.pitch || 0;
                const tx = u.x + c * Math.cos(p) * 10,
                  ty = u.y + s * Math.cos(p) * 10,
                  tz = (u.z || 0) + Math.sin(p) * 10 - 2;
                // (its missile does a fighter the player's damage in the Starfighter modes)
                const atFighter = this.starfighterMode && isMissileShip ? MISSILE_FIGHTER_DAMAGE : sk.torpFighterDamage;
                const dmg = tgt.isFighter ? atFighter : phys.torpCapDmg || 125;
                const aiOpts = isMissileShip
                  ? { range: 2100 + past, damage: dmg, dumbfire: true, minSpeed: 460 }
                  : { range: 2100 + past, damage: dmg };
                if (this.launch(torpProj, u, tgt, hp, tx, ty, tz, torpProj.str('Damage_Type'), null, aiOpts)) {
                  const baseReload = (phys.torpReload || 8.0) * (remakeTorp && tgt.isFighter ? 1.8 : 1.0);
                  const diffCd = sk.torpCooldownScale;
                  const conserveMult = isBomber && tgt.isFighter ? 2.5 : 1.0;
                  st.aiTorpCd = baseReload * diffCd * conserveMult + simRandom() * 3.0;
                  // (heard as a joined player hears it: sfnetclient.js)
                  const sfx = this.starfighterMode && this.viewerSees(u) ? sfOrdnanceSound(u.type, torpProj, matchedHp) : '';
                  if (sfx) this.audio.play(sfx, tx, ty, undefined, { z: tz, reach: sfGunReach(sfx) });
                }
              }
            } else {
              st.aiTorpCd = isBomber && tgt.isFighter ? 3.5 : 1.2;
            }
          }
        }
      }
    }
    let w = u.weapon;
    if (this.isPossessed(u) && u.weapons?.length > 1) {
      w = u.weapons.find(g => g && isGun(g.proj)) || w;
    }
    // (guns too hot to fire hold it; its torpedoes and missiles do not: sfheat.js)
    const hot = !!this.starfighterMode && gunsRest(u, this.time, this.isPossessed(u) ? null : skillOf(this, u).heatCare);
    if (hot && (w ? isGun(w.proj) : this.isPossessed(u))) fireAt = null;
    if (u.cloaked) return;
    if (!w) {
      if (u.hasWeapons) {
        if (this.isPossessed(u)) {
          this.firePlayerHardpointLasers(u, dt, fireAt, st);
        } else if (this.starfighterMode) {
          // (a craft whose guns are hardpoints, as mod craft are: its guns fire as a player's would, its torpedoes and
          // missiles as before)
          const at = fireAt && fireAt.isSquad ? this.nearestOf(fireAt, u) : fireAt;
          this.fireAiHardpointLasers(u, dt, at, st, hot);
          this.sfFighterHardpoints(u, dt, at, st, hot, true);
        } else {
          this.sfFighterHardpoints(u, dt, fireAt && fireAt.isSquad ? this.nearestOf(fireAt, u) : fireAt, st, hot);
        }
      }
      return;
    }
    if (w.pulsesLeft > 0) {
      w.pulseTimer -= dt;
      if (w.pulseTimer > 0) return;
      if (!fireAt || fireAt.dead || (fireAt.isSquad && !fireAt.fighters.length)) {
        w.pulsesLeft = 0;
        return;
      }
      if (this.canShoot(u, w) && this.sfFireFighter(u, w, fireAt, false)) this.sfPulseDone(u, w);
      return;
    }
    w.cooldown -= dt;
    const isPlayerFighter = this.isPossessed(u);
    if (isPlayerFighter) {
      const maxPlayerCd = (playerPhysicsForShip(u.type).fireCd || 0.145) / (u.mods.gunRate || 1);
      if (w.cooldown > maxPlayerCd) w.cooldown = maxPlayerCd;
    }
    if (w.cooldown > 0 || !fireAt || (!isPlayerFighter && st.mode === 'break')) return;
    let near = fireAt.isSquad ? this.nearestOf(fireAt, u) : fireAt;
    if (!near || near.dead) {
      if (!isPlayerFighter) return;
      const Dp = u.squad ? u.squad.direct : u.direct;
      near = Dp?.spot;
      if (!near) return;
    }
    if (!isPlayerFighter) {
      const dx = near.x - u.x,
        dy = near.y - u.y;
      const reach = w.range + near.hitRadius;
      if (!near.free && dx * dx + dy * dy > reach * reach) return;
    }
    if (!this.canShoot(u, w)) return;
    w.pulsesLeft = w.pulses;
    if (this.sfFireFighter(u, w, isPlayerFighter || this.fotgAI || this.starfighterMode ? near : fireAt, true)) this.sfPulseDone(u, w);
    else w.pulsesLeft = 0;
  },

  sfPulseDone(u, w) {
    if (this.isPossessed(u)) {
      // Per-ship-class fire cadence (paced so player & AI starfighters trade fair, punchy volleys).
      const phys = playerPhysicsForShip(u.type);
      w.pulsesLeft = 0;
      w.cooldown = ((phys.fireCd || 0.15) * 1.25) / (u.mods.gunRate || 1);
      return;
    }
    if (this.starfighterMode && u.isFighter && isGun(w.proj)) {
      w.pulsesLeft = 0;
      w.cooldown = this.sfAiGunWait(u);
      return;
    }
    w.pulsesLeft--;
    if (w.pulsesLeft > 0) w.pulseTimer = this.fotgAI !== false ? Math.min(w.pulseDelay, 0.15) : w.pulseDelay;
    else {
      const D = u.squad ? u.squad.direct : u.direct;
      const foilMod = D && D.battlefront ? (D.sFoils === false ? 1.25 : 0.85) : 1;
      let aiFireScale = 1.0;
      if (this.fotgAI !== false) aiFireScale = skillOf(this, u).fireScale;
      const cd = ((((w.recharge + Math.floor(simRandom() * 11) / LOGIC_FPS) * u.mods.weaponDelay) / u.bonus.fireRate) * foilMod) * aiFireScale;
      w.cooldown = this.fotgAI !== false ? Math.max(0.16, cd) : cd;
    }
  },

  sfFighterHardpoints(u, dt, target, st, hot = false, noGuns = false) {
    if (u.holdFire) return;
    for (const hp of u.hardpoints) {
      if (!hp.isWeapon || !hp.alive || !modeAllows(hp.modes, (u.squad || u).abilities)) continue;
      if (noGuns && isGun(hp.proj)) continue;
      // In Starfighter modes, aiTorpCd already governs fighter-vs-fighter torpedoes and missiles; skip duplicate
      // ordnance hardpoint firing against fighters (bombs and anti-ship salvos still fire normally at ships).
      const dupOrd = noGuns && hp.proj && /TORPEDO|MISSILE/i.test(hp.proj.name);
      if (dupOrd && (target?.isFighter || hp.target?.isFighter)) {
        hp.pulsesLeft = 0;
        hp.target = null;
        hp.cooldown -= dt;
        continue;
      }
      if (hot && isGun(hp.proj)) {
        hp.pulsesLeft = 0;
        hp.cooldown -= dt;
        continue;
      }
      if (hp.pulsesLeft > 0) {
        hp.pulseTimer -= dt;
        if (hp.pulseTimer <= 0) {
          if (hp.target && !hp.target.dead && this.fireHardpoint(u, hp)) heatShot(this, u, hp.proj);
          hp.pulsesLeft--;
          hp.pulseTimer = hp.pulseDelay * modeDelay(hp, (u.squad || u).abilities);
          if (hp.pulsesLeft === 0)
            hp.cooldown = (rand(hp.rechargeMin, hp.rechargeMax) * u.mods.weaponDelay * rechargeDelay(hp, (u.squad || u).abilities)) / u.bonus.fireRate;
        }
        continue;
      }
      hp.cooldown -= dt;
      if (hp.cooldown > 0 || !target || target.dead || st.mode === 'break' || this.restricted(hp, target)) continue;
      const dx = target.x - u.x,
        dy = target.y - u.y,
        reach = hp.range + target.hitRadius;
      if (!target.free && dx * dx + dy * dy > reach * reach) continue;
      if (hp.minRange > 0 && dx * dx + dy * dy < hp.minRange * hp.minRange) continue;
      if (Math.abs(wrapAngle(Math.atan2(dy, dx) - u.heading)) > Math.max(hp.coneHalf, 0.4)) continue;
      hp.target = target;
      hp.targetHp = null;
      hp.pulsesLeft = hp.pulses;
      hp.pulseTimer = 0;
    }
  },

  updatePlayerAutoTurret(u, dt, st, phys) {
    if (st.autoTurretCd > 0) st.autoTurretCd = Math.max(0, st.autoTurretCd - dt);
    if (st.autoTurretCd > 0) return;
    const isFalcon = phys.id === 'falcon';
    const range = isFalcon ? 700 : 600;
    let best = null,
      bd2 = range * range;
    for (const e of this.units) {
      if (e.dead || e.cloaked || e.sfInvincible || e.player.id < 0 || e.player.team === u.player.team) continue;
      if ((e.spawnProtectUntil || 0) > this.time) continue;
      if (e.isPad && !(e.maxHealth > 0)) continue;
      if (e.type && (e.type.bool('Is_Nebula') || e.type.bool('Is_Ion_Storm') || e.type.bool('Is_Asteroid_Field'))) continue;
      if (this.canSee && !this.canSee(u.player, e)) continue;
      const d2 = (e.x - u.x) ** 2 + (e.y - u.y) ** 2 + ((e.z || 0) - (u.z || 0)) ** 2;
      if (d2 < bd2) {
        bd2 = d2;
        best = e;
      }
    }
    if (!best) return;
    const turretProj = isFalcon
      ? u.weapon?.proj || db.type('Proj_Ship_Medium_Laser_Cannon_Red') || db.type('Proj_Ship_Small_Laser_Cannon_Red')
      : db.type('Proj_Ship_Ion_Cannon_Small') || db.type('Proj_Ship_Ion_Cannon_Medium') || u.hardpoints?.[0]?.proj;
    const zOff = isFalcon ? (simRandom() < 0.5 ? 4.2 : -4.2) : 3.5;
    if (
      turretProj &&
      this.launch(turretProj, u, best, null, u.x, u.y, (u.z || 0) + zOff, turretProj.str('Damage_Type'), null, {
        range: range + 60,
        damage: isFalcon ? 10 : 11
      })
    ) {
      st.autoTurretCd = isFalcon ? SF_LASER_TURRET_EVERY : SF_ION_TURRET_EVERY;
      const sfx = sfGunSound(fireSound(u.type, turretProj), turretProj);
      if (sfx && this.viewerSees(u)) this.audio.play(sfx, u.x, u.y, undefined, u.z);
    }
  },

  // The guns of an AI fighter whose guns are hardpoints (mod craft), in the Starfighter modes: the craft's lasers fire
  // linked pairs with a player's damage, reach and bolt speed (fireFighterSingle), when its target is within the guns'
  // own range and ahead. How often: a player's rate in that craft on Hard, less often the less able the pilot
  // (fireScale against Hard's).
  fireAiHardpointLasers(u, dt, target, st, hot) {
    if (u.sfGunCd > 0) u.sfGunCd = Math.max(0, u.sfGunCd - dt);
    if (hot || u.holdFire || u.sfGunCd > 0 || !target || target.dead || st.mode === 'break') return;
    if (!u.hardpoints) return;
    // (the first of its lasers, or of its other guns, says whether it can fire at all)
    const abilities = (u.squad || u).abilities,
      ready = h => h.isWeapon && h.alive && h.proj && isGun(h.proj) && modeAllows(h.modes, abilities),
      laser = h => !/ION/i.test(h.proj.name);
    let hp = null,
      lasers = false;
    for (const h of u.hardpoints) {
      if (!ready(h)) continue;
      hp ||= h;
      if (laser(h)) {
        hp = h;
        lasers = true;
        break;
      }
    }
    if (!hp || this.restricted(hp, target)) return;
    const dx = target.x - u.x,
      dy = target.y - u.y,
      reach = hp.range + target.hitRadius;
    if (!target.free && dx * dx + dy * dy > reach * reach) return;
    if (hp.minRange > 0 && dx * dx + dy * dy < hp.minRange * hp.minRange) return;
    if (Math.abs(wrapAngle(Math.atan2(dy, dx) - u.heading)) > Math.max(hp.coneHalf, 0.4)) return;
    // (an ion-only craft fires lasers: its ion cannons are its alternate fire)
    const mainLaser = !lasers ? this.sfMainLaser(u) : null,
      muzzles = [];
    if (!u.sfGun)
      for (const h of u.hardpoints)
        if (ready(h) && (!lasers || laser(h)))
          for (const m of h.fireLocal || []) if (!muzzles.some(e => Math.hypot(e.x - m.x, e.y - m.y, e.z - m.z) < 0.35)) muzzles.push(m);
    const w = (u.sfGun ||= {
      proj: hp.proj,
      range: hp.range || 600,
      damageType: hp.damageType || hp.proj.str('Damage_Type'),
      damage: hp.projDamage,
      inaccuracy: hp.inaccuracy,
      fireSfx: hp.fireSfx,
      muzzles: linkedMuzzles(muzzles),
      fixed: -1,
      muzzleIndex: 0,
      forward: true
    });
    w.proj = mainLaser || hp.proj;
    w.damageType = mainLaser ? 'Damage_Fighter' : hp.damageType || hp.proj.str('Damage_Type');
    w.fireSfx = mainLaser ? this.sfMainLaserSound(u) || hp.fireSfx : hp.fireSfx;
    if (!this.sfFireFighter(u, w, target, true)) return;
    u.sfGunCd = this.sfAiGunWait(u);
  },

  // How long an AI fighter's guns wait between linked shots in the Starfighter modes: a player's rate in that craft on
  // Hard, longer the less able the pilot (its fireScale against Hard's), and up to 3 steps more so a squadron's guns
  // do not fire in step.
  sfAiGunWait(u) {
    const sk = skillOf(this, u),
      hard = DIFFICULTY.hard?.fireScale || sk.fireScale || 1;
    return ((playerPhysicsForShip(u.type).fireCd || 0.34) * 1.25 * ((sk.fireScale || hard) / hard) + Math.floor(simRandom() * 4) / LOGIC_FPS) / (u.mods.gunRate || 1);
  },

  // The laser an ion-only craft (sfIonOnly) fires as its main guns in the Starfighter modes: the gun its type lists, if
  // that is not an ion cannon, else the small green laser cannon of the base game's TIEs.
  sfMainLaser(u) {
    if (u.sfLaserProj !== undefined) return u.sfLaserProj;
    const listed = u.type.list('Projectile_Types').map(n => db.type(n)).find(p => p && isGun(p) && !/ION/i.test(p.name));
    return (u.sfLaserProj = listed || db.type('Proj_Ship_Small_Laser_Cannon_Green') || db.type('Proj_Ship_Small_Laser_Cannon') || null);
  },

  // Its sound: the type's own (the TIE Defender's a TIE's), not its ion cannon's hardpoint's, a torpedo's in the base game.
  sfMainLaserSound(u) {
    return sfGunSound(fireSound(u.type, this.sfMainLaser(u)), this.sfMainLaser(u));
  },

  firePlayerHardpointLasers(u, dt, fireAt, st) {
    const phys = playerPhysicsForShip(u.type);
    if (st.hpLaserCd > 0) st.hpLaserCd = Math.max(0, st.hpLaserCd - dt);
    // (a craft whose alternate fire is its ion cannons fires only lasers as its main guns, even when it has no others)
    const ionOnly = !!this.starfighterMode && sfIonOnly(u),
      ionAlt = !!this.starfighterMode && sfAltFire(u) === 'ion';
    if (!fireAt || st.hpLaserCd > 0) return;
    const laserHps = u.hardpoints?.filter(h => h.isWeapon && h.alive && isGun(h.proj)) || [];
    if (!laserHps.length) return;
    // Prefer non-ion laser hardpoints when multiple weapon types exist, but include all matching barrels across left/right pods.
    const pureLasers = laserHps.filter(h => !/ION/i.test(h.proj.name));
    const useHps = pureLasers.length >= (ionAlt ? 1 : 2) ? pureLasers : laserHps;
    const laserHp = useHps[0];
    const muzzles = [];
    for (const h of useHps) {
      for (const m of h.fireLocal || []) {
        if (!muzzles.some(e => Math.hypot(e.x - m.x, e.y - m.y, e.z - m.z) < 0.35)) muzzles.push(m);
      }
    }
    const Dp = u.squad ? u.squad.direct : u.direct;
    let tgt = fireAt ? (fireAt.isSquad ? this.nearestOf(fireAt, u) : fireAt) : null;
    if (!tgt || tgt.dead) tgt = Dp?.spot;
    if (!tgt) return;
    const mainLaser = ionOnly ? this.sfMainLaser(u) : null;
    const fakeW = {
      proj: mainLaser || laserHp.proj,
      range: Math.max(laserHp.range || 600, 2100),
      damageType: mainLaser ? 'Damage_Fighter' : laserHp.damageType || laserHp.proj.str('Damage_Type'),
      damage: laserHp.projDamage,
      inaccuracy: laserHp.inaccuracy,
      fireSfx: mainLaser ? this.sfMainLaserSound(u) || laserHp.fireSfx : laserHp.fireSfx,
      muzzles: this.starfighterMode ? linkedMuzzles(muzzles) : muzzles.length ? muzzles : [{ x: 10, y: 2.2, z: 0 }, { x: 10, y: -2.2, z: 0 }],
      fixed: -1,
      muzzleIndex: st.hpMuzzleIdx || 0,
      forward: true
    };
    const ok1 = this.fireFighterSingle(u, fakeW, tgt, true);
    const ok2 = fakeW.muzzles.length >= 2 ? this.fireFighterSingle(u, fakeW, tgt, false) : false;
    st.hpMuzzleIdx = fakeW.muzzleIndex;
    if (ok1 || ok2) {
      if ((u.spawnProtectUntil || 0) > this.time) u.spawnProtectUntil = 0;
      st.hpLaserCd = ((phys.fireCd || 0.34) * 1.25) / (u.mods.gunRate || 1);
    }
  },

  sfFireFighter(u, w, target, first) {
    const isHardAiDual = this.fotgAI !== false && !this.isPossessed(u) && skillOf(this, u).dualFire;
    if ((this.isPossessed(u) || isHardAiDual) && w.muzzles.length >= 2 && first) {
      if (this.isPossessed(u) && (u.spawnProtectUntil || 0) > this.time) u.spawnProtectUntil = 0;
      // Fire dual-linked wingtip cannons (diagonal pair on 4-gun X-Wing, twin guns on 2-gun fighters).
      const ok1 = this.fireFighterSingle(u, w, target, first);
      const ok2 = this.fireFighterSingle(u, w, target, false);
      return ok1 || ok2;
    }
    if (this.isPossessed(u) && (u.spawnProtectUntil || 0) > this.time) u.spawnProtectUntil = 0;
    return this.fireFighterSingle(u, w, target, first);
  },

  // Fires `u`'s alternate fire (sfaltfire.js) at `target`, charged `charge` (0 to 1): a bolt from each muzzle at once. It
  // is ready again in `wait` seconds, and its heat is the guns' own. Returns whether it fired.
  fireAlt(u, kind, target, wait, charge = 1) {
    const w = altWeapon(u, kind, charge);
    if (!w) return false;
    let fired = false;
    for (let i = 0; i < w.muzzles.length; i++) fired = this.fireFighterSingle(u, w, target, i === 0) || fired;
    if (!fired) return false;
    const heat = ALT_FIRE[kind].heat * w.altShare;
    u.fstate.altCd = wait;
    this.pilotNote(u, 'sbfAlt', { wait, heat });
    if (heat && addHeat(u, this.time, heat)) this.pilotNote(u, 'sbfGunsHot', {});
    return true;
  },

  // An AI pilot's alternate fire: at a target close and ahead, an ion shot only at shields or a ship, and a linked one
  // only when its heat leaves the guns as cool as the pilot keeps them (heatCare). How soon again goes by its skill, as
  // its torpedoes would.
  aiAltFire(u, kind, fireAt, st) {
    if (this.netCopy || u.holdFire) return;
    st.altCd ??= 2 + (u.id % 5) * 0.8;
    if (st.altCd > 0) return;
    const A = ALT_FIRE[kind],
      sk = skillOf(this, u),
      t = fireAt.isSquad ? this.nearestOf(fireAt, u) : fireAt;
    if (!t || t.dead || t.free || (t.cloaked && t.player !== u.player)) return;
    if (gunsRest(u, this.time, sk.heatCare) || (sk.heatCare < 1 && heatOf(u, this.time) + A.heat > sk.heatCare)) return;
    if (kind === 'ion' && t.isFighter && !(t.shield > 0)) return;
    if (Math.hypot(t.x - u.x, t.y - u.y, (t.z || 0) - (u.z || 0)) > A.reach + (t.hitRadius || 0)) return;
    const w = altWeapon(u, kind);
    if (!w) return;
    // (charged as a player's is: begun once it has a shot, let go after its own share of CHARGE_TIME, or when the shot
    // is gone after some of it; a charge left too long lapses)
    if (st.altFrom != null && this.time - st.altFrom > CHARGE_TIME + 2) st.altFrom = null;
    const L = leadOf(_p3, u.x, u.y, u.z || 0, t, t.x, t.y, t.z || 0, gunSpeed(u, w.proj) * LOGIC_FPS * 1.55) || t;
    const lined = this.inCone(u, L.x, L.y, L.z || 0, 0.12, 0.12, Infinity);
    if (st.altFrom == null) {
      if (!lined) return;
      st.altFrom = this.time;
      st.altFor = CHARGE_TIME * (0.6 + 0.4 * simRandom());
      return;
    }
    const held = this.time - st.altFrom;
    if (lined ? held < st.altFor : held < CHARGE_TIME * 0.4) return;
    if (!lined && !this.inCone(u, L.x, L.y, L.z || 0, 0.25, 0.25, Infinity)) return;
    st.altFrom = null;
    this.fireAlt(u, kind, t, A.every * sk.torpCooldownScale + simRandom() * 2, held / CHARGE_TIME);
  },

  fireFighterSingle(u, w, target, first) {
    const m = (w.fixed >= 0 ? w.muzzles[w.fixed] : w.muzzles.length ? w.muzzles[w.muzzleIndex++ % w.muzzles.length] : null) || {
      x: 8,
      y: 0,
      z: 0
    };
    // (a craft flown as a starfighter fires from its guns as it banks and along its pitch; an RTS fighter as upstream)
    const flown = !!(this.fotgAI || this.starfighterMode) || this.isPossessed(u);
    const c = Math.cos(u.heading),
      s = Math.sin(u.heading),
      p = u.pitch || 0,
      r = flown ? u.roll || 0 : 0,
      cr = Math.cos(r),
      sr = Math.sin(r),
      ry = m.y * cr + m.z * sr,
      rz = m.z * cr - m.y * sr,
      fx = m.x * Math.cos(p) - rz * Math.sin(p),
      fz = m.x * Math.sin(p) + rz * Math.cos(p);
    const x = u.x + c * fx - s * ry,
      y = u.y + s * fx + c * ry,
      z = u.z + fz;
    if (target.isSquad) {
      let best = null,
        bd = Infinity;
      for (const f of target.fighters) {
        if (f.dead) continue;
        const d = (f.x - x) ** 2 + (f.y - y) ** 2 + (f.z - z) ** 2;
        if (d < bd) {
          bd = d;
          best = f;
        }
      }
      if (!best) return false;
      target = best;
    }
    const sq = u.squad,
      D = sq ? sq.direct : u.direct,
      hp =
        D && D.targetHp && D.targetHp.alive && D.targetHp.unit === target
          ? D.targetHp
          : sq && sq.aimHp && sq.target === target && sq.aimHp.alive
            ? sq.aimHp
            : null;
    const isPlayer = this.isPossessed(u);
    let aimDir = null;
    if (isPlayer) {
      const cp = Math.cos(p),
        fx = c * cp,
        fy = s * cp,
        fz = Math.sin(p);
      const ps = gunSpeed(u, w.proj) * LOGIC_FPS * 1.55;
      let assisted = false;
      const tryConverge = (cand, candHp) => {
        if (!cand || cand.free || cand.dead || cand.cloaked) return false;
        if (this.canSee && !this.canSee(u.player, cand)) return false;
        const pt = candHp && candHp.alive && candHp.unit === cand ? candHp.worldPos(_p2) : { x: cand.x, y: cand.y, z: cand.z || 0 };
        const L = leadOf(_p3, x, y, z, cand, pt.x, pt.y, pt.z, ps) || pt;
        // Tight Battlefront soft aim-assist cone (~4.3 deg) so shots never yank off-axis below the reticle
        if (this.inCone(u, L.x, L.y, L.z, 0.075, 0.075, 2200 * 2200)) {
          const ax = L.x - x,
            ay = L.y - y,
            az = L.z - z;
          const al = Math.hypot(ax, ay, az) || 1;
          aimDir = { x: ax / al, y: ay / al, z: az / al };
          return true;
        }
        return false;
      };
      assisted = tryConverge(target, hp);
      if (!assisted) {
        // Also converge onto an unlocked enemy right under the crosshairs (~5 deg cone)
        let bestCand = null,
          bestScore = Infinity;
        for (const cand of this.units) {
          if (cand.dead || cand.cloaked || cand.player.id < 0 || cand.player.team === u.player.team) continue;
          if (cand.isPad && !(cand.maxHealth > 0)) continue;
          if (cand.type && (cand.type.bool('Is_Nebula') || cand.type.bool('Is_Ion_Storm') || cand.type.bool('Is_Asteroid_Field'))) continue;
          if (this.canSee && !this.canSee(u.player, cand)) continue;
          const dx = cand.x - u.x,
            dy = cand.y - u.y,
            dz = (cand.z || 0) - (u.z || 0);
          const d = Math.hypot(dx, dy, dz);
          if (d < 10 || d > 2200) continue;
          const dot = (dx * fx + dy * fy + dz * fz) / d;
          if (dot < 0.996) continue; // ~5.1 deg cone
          const sc = (1 - dot) * 2000 + d * 0.2;
          if (sc < bestScore) {
            bestScore = sc;
            bestCand = cand;
          }
        }
        if (bestCand) assisted = tryConverge(bestCand, null);
      }
      if (!assisted) {
        // Wingtip convergence 600 units ahead of the nose
        const ax = u.x + fx * 600 - x,
          ay = u.y + fy * 600 - y,
          az = (u.z || 0) + fz * 600 - z;
        const al = Math.hypot(ax, ay, az) || 1;
        aimDir = { x: ax / al, y: ay / al, z: az / al };
      }
    }
    // (an AI craft whose guns are hardpoints, as a mod's are, converges them on the point 600 units ahead of its nose as a
    // pilot's do: guns out on the wings would otherwise fire parallel bolts that pass either side of a target ahead)
    else if (this.starfighterMode && u.isFighter && u.sfGun === w) {
      const cp = Math.cos(p);
      const ax = u.x + c * cp * 600 - x,
        ay = u.y + s * cp * 600 - y,
        az = (u.z || 0) + Math.sin(p) * 600 - z;
      const al = Math.hypot(ax, ay, az) || 1;
      aimDir = { x: ax / al, y: ay / al, z: az / al };
    }
    // (in the Starfighter modes an AI fighter's guns reach and hit as a player's in the same craft do)
    const asPlayer = isPlayer || (!!this.starfighterMode && u.isFighter && isGun(w.proj));
    const shotRange = asPlayer ? Math.max(w.range, 2100) : w.range;
    const shotDmg = asPlayer && !w.alt ? playerPhysicsForShip(u.type).laserDmg || w.damage : w.damage;
    // (the A-wing's own damage type doubles its hits on craft hulls; in the Starfighter modes it hits as other fighters do)
    const shotType = this.starfighterMode && u.isFighter && /^Damage_AWing$/i.test(w.damageType || '') ? 'Damage_Fighter' : w.damageType;
    // (in the Starfighter modes an AI pilot whose guns are hardpoints, as a mod's are, aims its guns and its alternate
    // fire at its lead as the base game's craft do, within its type's cone: craftConeOf)
    const aimed = !isPlayer && !!this.starfighterMode && u.isFighter && (u.sfGun === w || !!w.alt);
    const ok = this.launch(
      w.proj,
      u,
      target,
      hp,
      x,
      y,
      z,
      shotType,
      w.inaccuracy,
      isPlayer || (!aimed && (w.forward ??= u.type.bool('Fires_Forward')))
        ? { range: shotRange, forward: u.heading, pitch: flown ? p : undefined, aimDir, damage: shotDmg, alt: w.alt, altShare: w.altShare }
        : { range: shotRange, cone: aimed ? craftConeOf(this, u) : this.fireConeOf(u), aimDir, damage: shotDmg, alt: w.alt, altShare: w.altShare }
    );
    if (!ok) return false;
    if (!w.alt && heatShot(this, u, w.proj)) this.pilotNote(u, 'sbfGunsHot', {});
    if (!isPlayer) this.spendShot(u, w);
    // (a craft whose guns are hardpoints, as most of a mod's are, is heard by its hardpoint's sound)
    const sfx = sfGunSound(weaponFireSound(u.type, w), w.proj);
    if (sfx && first && this.viewerSees(u)) {
      // The pilot's own guns are heard from the camera behind them at least as far as the base game's fighter guns are
      // (a mod's may fade within a few lengths of the craft).
      if (u.id === this.possessedEntityId) {
        const sat = db.sfx.get(sfx.trim().toUpperCase())?.num('Volume_Saturation_Distance', OWN_GUN_REACH) || OWN_GUN_REACH;
        this.audio.playHigh(sfx, x, y, u.z, Math.max(1, OWN_GUN_REACH / sat));
      } else {
        this.audio.play(sfx, x, y, undefined, { z: u.z, reach: sfGunReach(sfx) });
      }
    }
    return true;
  }
});
