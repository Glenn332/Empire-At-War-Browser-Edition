// How fast the guns of fighters and bombers shoot, for modes that ask for it (the rules Bolt_Pace, Bolt_Fastest,
// Bolt_Speed, Ion_Bolt_Speed and Slowed_Bolt_Size). The bolts of some games are so fast that nobody can dodge them. Whatever aims a gun
// asks here as well, so its aim fits the shot.
const LOGIC_FPS = 30;
const MISSILE = /MISSILE|TORPEDO|ROCKET|BOMB/i;
const ION = /(^|_)ION(_|$)/i;

const usualSpeed = proj => proj.num('Max_Speed', 20) * LOGIC_FPS;
const isBolt = (rules, craft, proj) => !!rules && !!craft?.isFighter && !MISSILE.test(proj.str('Projectile_Category'));
const isSlowed = (rules, proj) => rules.Bolt_Fastest > 0 && usualSpeed(proj) > rules.Bolt_Fastest;

// In units a second. rules: the values of the mode, or nothing.
export function boltSpeed(rules, craft, proj) {
  const usual = usualSpeed(proj);
  if (!isBolt(rules, craft, proj)) return usual;
  const slowed = isSlowed(rules, proj) ? (ION.test(proj.name || '') ? rules.Ion_Bolt_Speed : rules.Bolt_Speed) : 0;
  return (slowed || usual) * rules.Bolt_Pace;
}

// How many times its usual size such a shot is drawn: slower bolts can be larger, to be seen as well as before.
export function boltSize(rules, craft, proj) {
  return rules && rules.Slowed_Bolt_Size !== 1 && isBolt(rules, craft, proj) && isSlowed(rules, proj) ? rules.Slowed_Bolt_Size : 1;
}
