// How fast the guns of fighters and bombers shoot, for modes that ask for it (the rules Bolt_Pace, Bolt_Fastest,
// Bolt_Speed and Ion_Bolt_Speed). The bolts of some games are so fast that nobody can dodge them. Whatever aims a gun
// asks here as well, so its aim fits the shot.
const LOGIC_FPS = 30;
const MISSILE = /MISSILE|TORPEDO|ROCKET|BOMB/i;
const ION = /(^|_)ION(_|$)/i;

// In units a second. rules: the values of the mode, or nothing.
export function boltSpeed(rules, craft, proj) {
  const usual = proj.num('Max_Speed', 20) * LOGIC_FPS;
  if (!rules || !craft?.isFighter || MISSILE.test(proj.str('Projectile_Category'))) return usual;
  const slowed = rules.Bolt_Fastest && usual > rules.Bolt_Fastest ? (ION.test(proj.name || '') ? rules.Ion_Bolt_Speed : rules.Bolt_Speed) : 0;
  return (slowed || usual) * rules.Bolt_Pace;
}
