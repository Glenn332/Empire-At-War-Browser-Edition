// What kind of craft a pilot flies, and how it flies it: how fast and how hard it turns, how near it passes, how long it
// breaks away for, its bursts, and how much damage it takes before it breaks off.

export const SHIP_ROLE = {
  INTERCEPTOR: 'interceptor',
  FIGHTER: 'fighter',
  BOMBER: 'bomber'
};

export const ROLE_PROFILES = {
  [SHIP_ROLE.INTERCEPTOR]: {
    role: SHIP_ROLE.INTERCEPTOR,
    speedScale: 1.04,
    turnMaxRad: 1.22,
    slashDist: 230,
    extendMin: 1.85,
    extendSpan: 0.7,
    burstOn: 1.75,
    burstOff: 0.35,
    altSpan: 320,
    evadeThreshold: 0.14
  },
  [SHIP_ROLE.FIGHTER]: {
    role: SHIP_ROLE.FIGHTER,
    speedScale: 0.98,
    turnMaxRad: 1.06,
    slashDist: 175,
    extendMin: 1.75,
    extendSpan: 0.65,
    burstOn: 1.85,
    burstOff: 0.35,
    altSpan: 260,
    evadeThreshold: 0.16
  },
  [SHIP_ROLE.BOMBER]: {
    role: SHIP_ROLE.BOMBER,
    speedScale: 0.86,
    turnMaxRad: 0.68,
    slashDist: 280,
    extendMin: 2.5,
    extendSpan: 0.95,
    burstOn: 1.9,
    burstOff: 0.55,
    altSpan: 200,
    evadeThreshold: 0.24
  }
};
