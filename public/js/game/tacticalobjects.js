import { db } from '../gamedata.js';
export class TacticalMarker {
  constructor(object, owner) {
    this.type = object.type;
    this.id = object.id;
    this.hint = object.hint || '';
    this.x = object.pos[0];
    this.y = object.pos[1];
    this.z = object.pos[2] || 0;
    this.heading = ((object.rot?.[2] || 0) * Math.PI) / 180;
    this.owner = owner;
    this.dead = false;
    this.mapMarker = true;
    this.members = [];
    this.fighters = [];
    this.hardpoints = [];
    this.abilities = [];
    this.selectable = false;
  }
  get player() {
    return this.owner();
  }
  set player(p) {
    this.owner = () => p;
  }
  get scriptType() {
    return this.type;
  }
  get healthFrac() {
    return 1;
  }
  cats() {
    return this.type.categories();
  }
}
// A hero aboard a ship in space (Attach_To_Flagship_During_Space_Battle) is still an object of its own for scripts:
// found by its type, its parent object is the ship, and it goes down with the ship.
export class ShipPassenger {
  constructor(type, ship) {
    this.type = type;
    this.carrier = ship;
    this.id = ship.id + 0.5;
    this.hint = '';
    this.members = [];
    this.fighters = [];
    this.hardpoints = [];
    this.abilities = [];
    this.selectable = false;
    this.passenger = true;
    this.removed = false;
  }
  get x() {
    return this.carrier.x;
  }
  get y() {
    return this.carrier.y;
  }
  get z() {
    return this.carrier.z || 0;
  }
  get heading() {
    return this.carrier.heading;
  }
  get dead() {
    const c = this.carrier;
    return this.removed || !c || !!c.dead || (!!c.isSquad && !c.fighters.length);
  }
  // Despawn takes the passenger off its ship and leaves the ship (Carida's intro despawns the Tyber who came in his
  // shuttle, as the Peacebringer takes his place)
  despawn(world) {
    this.removed = true;
    const riders = world?.flagshipRiders,
      list = riders?.get(this.carrier);
    if (!list) return;
    const i = list.indexOf(this.type);
    if (i >= 0) list.splice(i, 1);
    if (!list.length) riders.delete(this.carrier);
  }
  get player() {
    return this.carrier.player;
  }
  get healthFrac() {
    return this.dead ? 0 : this.carrier.healthFrac ?? 1;
  }
  get scriptType() {
    return this.type;
  }
  cats() {
    return this.type.categories();
  }
}
const passengerCache = new WeakMap();
// The passengers of every ship that carries one, made once per ship and type.
export function shipPassengers(world) {
  const out = [];
  for (const [ship, types] of world?.flagshipRiders || []) {
    let mine = passengerCache.get(ship);
    if (!mine) passengerCache.set(ship, (mine = new Map()));
    for (const t of types) {
      let o = mine.get(t);
      if (!o) mine.set(t, (o = new ShipPassenger(t, ship)));
      if (!o.dead) out.push(o);
    }
  }
  return out;
}
export const tacticalObjectType = object => object?.scriptType || db.type(object?.type.str('Create_Team_Type')) || object?.type;
const hintTypes = new WeakMap();
function hasHint(type) {
  let value = hintTypes.get(type);
  if (value === undefined) {
    value = ['Behavior', 'LandBehavior', 'SpaceBehavior'].some(tag => type.list(tag).some(name => name.toUpperCase() === 'HINT'));
    hintTypes.set(type, value);
  }
  return value;
}
export function hintedObjects(host, type, hint) {
  const world = host.world,
    map = host.game.map,
    out = [],
    name = typeof hint === 'string' ? hint.toUpperCase() : null;
  if (!map) return out;
  for (const [index, placed] of map.objects.entries()) {
    if ((!placed.hint && !hasHint(placed.type)) || (name !== null && (placed.hint || '').toUpperCase() !== name)) continue;
    const objects = world.mapObjectsAt?.(index) || world.mapObjects?.get(index) || (world.units || []).filter(o => o.mapIndex === index);
    for (const object of objects) if (object && !object.dead && (!type || tacticalObjectType(object) === type)) out.push(object);
  }
  for (const entry of world.dynamicHints || world.w?.dynamicHints || [])
    if (!entry.object.dead && (name === null || entry.hint.toUpperCase() === name) && (!type || tacticalObjectType(entry.object) === type))
      out.push(entry.object);
  return out;
}
