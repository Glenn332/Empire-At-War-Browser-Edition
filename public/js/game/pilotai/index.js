// The pilot AI: what a starfighter's pilot does, step by step, worked out from a plain description of the battle and with
// nothing of any engine in it. Whoever runs a battle fills in a Battle and its Bodies and Squads once a step
// (situation.js), one more in Battle.filled each time, then:
//
//   beginStep(B)                      before the first decision of a step
//   flyPilot(B, body, dt, task)       each craft's decision: an order, or null
//   endStep(B)                        after the last
//
// The orders say where to steer, how fast and what to fire at; the host flies the craft. No file here imports anything from
// outside this folder (tools/test-sf-pilotai-core.mjs).
//
//   geometry.js     angles, cones, lead points, and the only chance in it (detUnitRand: worked out from a craft's id, the
//                   time and what it is for, so it is the same on every machine and in any order)
//   roles.js        how each kind of craft is flown
//   formation.js    places in a formation
//   situation.js    the records, and what a pilot remembers
//   awareness.js    who is near, behind or shooting whom, and how a fight stands
//   targets.js      pairs, leashes and targets
//   defence.js      missiles, pursuers and falling back
//   attack.js       runs on ships, and pursuit
//   travel.js       going somewhere, and formations
//   steering.js     clear of hulls and each other, eased, and how fast
//   decide.js       the decision itself, which calls the others
export { detUnitRand, inCone, leadPoint, noseOf } from './geometry.js';
export { ROLE_PROFILES, SHIP_ROLE } from './roles.js';
export { fingerFourOffset, formationOffset } from './formation.js';
export { Battle, Body, Part, Sector, Shot, Squad, STATE, Task, beginStep, endStep } from './situation.js';
export { LOCAL_DOGFIGHT_RANGE, findLocalDogfightTarget, findThreatFor, localOdds, oddsDue, pairBusy } from './awareness.js';
export { runsFrom } from './defence.js';
export { flyPilot } from './decide.js';
