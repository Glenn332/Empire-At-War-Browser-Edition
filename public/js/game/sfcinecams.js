// The cinematic cameras of the Starfighter modes: hold the cinematic key (keybinds.js FLIGHT_CINEMA), then a digit.
// 1-3 are the chase, cockpit and hull views; the rest, by digit, with the name the craft card shows (chaseview.js
// cinePose places them).
export const CINE_SHOTS = { 4: 'UNDER', 5: 'BEHIND', 6: 'ORBIT', 7: 'ABOVE', 8: 'BELOW', 9: 'AHEAD', 0: 'FLY-BY' };

// A view of the pilot's own craft: chase, cockpit, hull or a cinematic camera.
export const isFlightView = m => m === 'chase' || m === 'cockpit' || m === 'hull' || (typeof m === 'string' && m.startsWith('cine'));
