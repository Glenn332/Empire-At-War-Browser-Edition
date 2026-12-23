import { db } from '../gamedata.js';
import { simRandom } from './simrandom.js';

// Fuel pods and explosive barrels release one of their listed blasts on destruction.
export function deathBlast(type) {
  const choices = (type._deathProjectiles ??= type.list('Death_Projectiles'));
  if (!choices.length) return null;
  const projectile = db.type(choices[Math.floor(simRandom() * choices.length)]);
  return projectile?.num('Projectile_Blast_Area_Range', 0) > 0 && projectile.num('Projectile_Blast_Area_Damage', 0) > 0 ? projectile : null;
}

export function projectileDamageDelay(projectile) {
  if (!projectile) return 0;
  const seconds = (projectile._damageDelay ??= projectile.num('Projectile_Damage_Delay_Secs', 0));
  return seconds > 0 ? seconds * (0.25 + 0.75 * simRandom()) : 0;
}
