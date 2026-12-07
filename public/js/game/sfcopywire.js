// What the page and the thread that flies its copy's shots (sfcopylink.js, sfcopyworker.js) hand each other after
// each step of the copy, in shared memory: slot s of SLOTS holds the step numbered s modulo SLOTS. Its control
// numbers (CTL each) are the step's number, how many shot rows and how many ends it has, and whether any did not fit.
// A shot row is its id, where it is (x, y, z), where it is going (vx, vy, vz), its age and how far it has flown. An end
// is its kind (END), the shot's id, the unit struck (its id, how far along the step, which hardpoint), where the shot
// was before the step, and the shot's row.
export const COPY = { SLOTS: 8, CTL: 4, ROW: 9, OUT: 16, ROW_CAP: 16384, OUT_CAP: 4096, LATEST: 32 };
export const END = { STRIKE: 1, OFF: 2, ROCK: 3, POINT: 4 };
