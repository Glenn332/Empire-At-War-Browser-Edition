import { ARMOR_REDUCED_HIT, db } from '../gamedata.js';
import { scorch } from './landdecals.js';
import { surfaceAt, SURFACES } from './landsurface.js';

function showImpact(name, shot, detail, burst, ground = false) {
  const type = name && db.type(name);
  if (!type) return false;
  if (type.bool('Is_Decoration') && ((ground && detail <= 0.6) || detail <= type.num('No_Particle_Below_Detail_Level', 0))) return false;
  const file = type.str('Land_Model_Name') || type.str('Space_Model_Name');
  return file && burst(file, shot.ax, shot.ay, shot.z);
}

function showGroundImpact(shot, detail, decals, audio, burst) {
  const projectile = shot.w.proj;
  const name = projectile.str('Projectile_Ground_Detonation_Particle');
  if (showImpact(name, shot, detail, burst, true)) scorch(decals, name, shot.ax, shot.ay);
  const surface = projectile.str('Projectile_Ground_Detonation_SurfaceFX');
  if (!surface || detail <= 0.6) return;
  const kind = SURFACES[surfaceAt(decals.world.terrain, shot.ax, shot.ay)] || 'default';
  const entry = decals.surface(surface, shot.ax, shot.ay, 0, kind);
  if (entry?.sound) audio.play(entry.sound, shot.ax, shot.ay);
  if (entry?.particle) showImpact(entry.particle, shot, detail, burst, true);
}

export function landImpact(shot, detail, decals, audio, burst) {
  const projectile = shot.w.proj;
  let sound = projectile.str('Projectile_SFXEvent_Detonate');
  if (shot.expired) {
    if (!showImpact(projectile.str('Projectile_Lifetime_Detonation_Particle'), shot, detail, burst)) return;
  } else if (shot.ground) {
    showGroundImpact(shot, detail, decals, audio, burst);
  } else {
    const shield = shot.shieldAbsorbed;
    const reduced = !shield && shot.armorShare <= ARMOR_REDUCED_HIT;
    const normal = shield ? 'Projectile_Absorbed_By_Shields_Particle' : 'Projectile_Object_Detonation_Particle';
    const effect = (reduced && projectile.str('Projectile_Object_Armor_Reduced_Detonation_Particle')) || projectile.str(normal);
    showImpact(effect, shot, detail, burst);
    if (reduced) sound = projectile.str('Projectile_SFXEvent_Detonate_Reduced_By_Armor') || sound;
    const target = shot.struck?.type;
    if (target) {
      const choices = shield
        ? (target._landShieldHits ??= target.list('Shield_Hit_Particles'))
        : (target._landDamageHits ??= target.list('Damage_Hit_Particles'));
      if (choices.length) showImpact(choices[Math.floor(Math.random() * choices.length)], shot, detail, burst);
    }
  }
  if (sound) audio.play(sound, shot.ax, shot.ay);
}
