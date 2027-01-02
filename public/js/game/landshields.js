// Shields of land units and structures, by the same rules as in space: a SHIELDED type gets Shield_Refresh_Rate points
// back every ShieldRechargeIntervalInSecs, a POWERED one pays for them with energy, and a shield shot down to nothing
// stays down for Depleted_Shield_Disable_Time.
import { db } from '../gamedata.js';
import { LOGIC_FPS } from './fighterdecide.js';

const constant = (name, fallback) => db.constants.num(name, fallback);

function hasShieldBehavior(type) {
  return type
    .list('Behavior')
    .concat(type.list('LandBehavior'))
    .some(behavior => behavior.toUpperCase() === 'SHIELDED');
}

function rechargesShield(unit) {
  return unit.maxShield > 0 && (unit.shielded ??= hasShieldBehavior(unit.type));
}

// Takes what the shield stops out of it and returns that amount.
export function absorbWithShield(world, unit, amount) {
  if (!rechargesShield(unit)) {
    const stopped = Math.min(unit.shield, amount);
    unit.shield -= stopped;
    return stopped;
  }
  if (!(amount > 0)) return 0;
  const downFor = constant('Depleted_Shield_Disable_Time', 5);
  if (unit.shieldDownUntil > world.time) {
    const longer = Math.trunc(LOGIC_FPS * constant('Depleted_Shield_Damage_Increment', 0.25)) / LOGIC_FPS;
    if (longer > 0) unit.shieldDownUntil = Math.min(world.time + downFor, unit.shieldDownUntil + longer);
    return 0;
  }
  const stopped = Math.min(unit.shield, amount);
  unit.shield -= stopped;
  if (unit.shield <= 0) {
    unit.shield = 0;
    unit.shieldDownUntil = world.time + downFor;
  }
  return stopped;
}

export function rechargeShield(world, unit, dt) {
  if (!rechargesShield(unit)) return;
  const interval = Math.max(1 / LOGIC_FPS, constant('ShieldRechargeIntervalInSecs', 3) * (unit.mod?.shieldInterval ?? 1));
  unit.shieldTick = (unit.shieldTick || 0) + dt;
  if (unit.shieldTick < interval) return;
  unit.shieldTick -= interval;
  const points = (unit.shieldRefresh ??= unit.type.num('Shield_Refresh_Rate', 0)) * (unit.mod?.shieldRegen ?? 1);
  let next = Math.max(0, Math.min(unit.maxShield, unit.shield + points));
  if (unit.shieldDownUntil > world.time) next = Math.min(next, constant('Depleted_Shield_Regen_Cap', 0.25));
  const gain = next - unit.shield,
    energy = gain > 0 ? world.energyOf(unit) : null;
  if (energy) {
    const cost = gain * constant('EnergyToShieldExchangeRate', 5);
    if (cost > energy.value) return;
    energy.value -= cost;
  }
  unit.shield = next;
}

// The running times of a shield for a saved game: since the last recharge, and how long it stays down.
export function savedShieldTimes(world, unit) {
  const down = Math.max(0, (unit.shieldDownUntil || 0) - world.time);
  return unit.shieldTick || down ? { st: [+(unit.shieldTick || 0).toFixed(3), +down.toFixed(3)] } : {};
}

export function restoreShieldTimes(world, unit, times) {
  if (!times) return;
  unit.shieldTick = times[0] || 0;
  unit.shieldDownUntil = times[1] > 0 ? world.time + times[1] : 0;
}
