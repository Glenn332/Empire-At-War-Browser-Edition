import { db } from '../gamedata.js';

// How far apart two planets without a hyperspace lane between them can be for fleets to travel from one to the other.
// The base game sets 100. A mod that leaves the setting out gets 1, as in the original game: in practice lanes only.
export const offLaneReach = () => db.constants.num('MaximumFleetMovementDistance', 1);
