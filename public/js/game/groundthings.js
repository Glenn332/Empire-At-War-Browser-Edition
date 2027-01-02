// What stands on the ground of a battle over a land map (flightground.js): the map's trees, rocks and buildings, spread out
// with the ground, more of its plants and small rocks between them, and the buildings a script puts there. What is drawn
// and what is solid is one list. Every page makes the same one from the same map.
//
//   list    all that is drawn: { type, model, x, y, z, heading, tilt, scale, isSolid, isFar, matrix, ... }. heading in
//           radians; tilt: [about y, about x] in degrees; matrix: 16 numbers, column by column, all of its place, turn and
//           size. isFar: only seen from afar, past the edges of the battle. isKept: of a made map, never moved
import { drawnSolidOf, facingOf, meshHit } from './collmesh.js';
import { madePlaces, madeShape } from './groundmade.js';
import { posedModel } from './groundposes.js';
import { clamp, noise } from './groundshape.js';
import { fitOf, footOf, placeMatrix, slopeUnder } from './groundseat.js';
import { landModelName } from './landmodels.js';
import { CityTowers } from './groundtowers.js';
import { db } from '../gamedata.js';

const PLANT = /(?<!s)tree|bush|fern|palm|maple|(?<!s)pine|cattail|weed|grass|grnd|groundcover|bamboo|canopy|shroom|tulip|plant|vine/i,
  TREE = /(?<!s)tree|palm|maple|(?<!s)pine|canopy/i,
  ROCK = /rock|crystal|boulder/i,
  LARGE_ROCK = /big|huge|arch|spire/i,
  SOFT = /grass|grnd|groundcover|weed|fern|cattail|tulip|bush|vine/i,
  HOUSE = /ruin|tower|building|hut|house|dome|farm|vaporator|statue|obelisk/i,
  // things that are no scenery of themselves, and pieces of falling water, which the wider ground would leave apart
  NO_THING = /spawn|reflection|lightbeam|sound|skydome|cin_|slide|waterfall/i;
const NEAR_PAST = 3200, // things stand so far past the battle's edge
  TREES_PAST = 8000; // and trees so far
const MORE_FROM = 90,
  MORE_TO = 330; // how far from each plant the ones added to it stand
const LEAST_TALL = 9; // lower things are not solid
const HANGS = 0.8; // how far a thing may be over the ground it stands on
const HIGH_UP = 45; // what the map has higher over its ground stood on something else
const BORDER = 30; // kept clear round a place made level
const CELL = 240;
const LINE_NEAR = 34, // a piece of a wall in a city stays where the edge of a street is this near
  CANAL_NEAR = 95, // or a canal this near
  LARGE = 90; // what takes more room than this keeps towers further off
const MOST_LOTS = 4;
const OUTSIDE = 30; // how far from a made map the things round it stand

export const isPlant = name => PLANT.test(name);
export const isTree = name => TREE.test(name);
export const grows = name => PLANT.test(name) || ROCK.test(name);
const isFilled = name => PLANT.test(name) || (ROCK.test(name) && !LARGE_ROCK.test(name));
const steepestFor = name => (isTree(name) ? 0.8 : 0.5);

// Whether a map's object is scenery with a model of its own. isMade: a map made for such a battle has nothing to leave out.
export function isScenery(type, isMade = false) {
  if (!type || !/^(W_)?Prop/i.test(type.tag) || /Story/i.test(type.tag) || !type.has('Land_Model_Name')) return false;
  return !type.behaviors().has('MARKER') && !type.bool('Is_Marker') && (isMade || !NO_THING.test(type.name));
}

// What a city has on its map and along its walls beyond it: types the game does not have are left out.
const wallTypes = city => [city?.wall, ...(city?.onWalls || [])].map(name => name && db.type(name)).filter(type => type?.has('Land_Model_Name'));

// Extra prop types named in <Country> regions.
const countryTypes = country =>
  [...new Set((country?.regions || []).flatMap(region => region.things))]
    .map(name => db.type(name))
    .filter(type => type?.has('Land_Model_Name'));

// The model files of all that stands on a map, to load before the ground is made. numbers: those of the ground (groundfiles.js).
export const sceneryModels = (map, { city = null, isMade = false, country = null } = {}) =>
  new Set(
    [...map.objects.map(object => object.type).filter(type => isScenery(type, isMade)), ...wallTypes(city), ...countryTypes(country)]
      .map(type => landModelName(type, map))
      .filter(Boolean)
  );

// A sheet of moving water is a piece of a brook, which the wider ground would leave lying about.
const isWaterSheet = data => !!data?.meshes?.length && data.meshes.every(mesh => mesh.subs?.length && mesh.subs.every(sub => /scroll/i.test(sub.material?.shader || '')));

export class GroundThings {
  constructor(ground, modelOf) {
    this.ground = ground;
    this.modelOf = modelOf;
    this.list = [];
    this.solids = new Set();
    this.cells = new Map();
    this.look = 0;
    if (modelOf) this.standAll();
  }

  // ---- where everything stands ----

  standAll() {
    const { ground } = this,
      objects = this.sceneryOf(ground.map);
    if (ground.numbers.isMade) {
      for (const place of madePlaces(ground, objects)) this.stand(place);
      if (ground.numbers.hasCountry) this.standAround(objects);
      return;
    }
    const places = ground.city ? this.cityOf(objects) : [...this.copiesOf(objects), ...this.sownOf(objects)],
      kept = this.thinned(places);
    if (!ground.city) for (const place of kept) this.levelFor(place);
    for (const place of kept) {
      if (place.isOwn && !place.grows) place.z = ground.heightAt(place.x, place.y) + place.lift;
      this.stand(place);
    }
  }

  // What stands in the open country round a made map: more of the plants, rocks and houses it has.
  standAround(objects) {
    const { ground } = this,
      from = ground.numbers.country?.from ?? Infinity,
      places = [...this.copiesOf(objects, false), ...this.sownOf(objects)].filter(
        ({ x, y }) => ground.pastMap(x, y) > OUTSIDE || ground.pastBattle(x, y) > from
      );
    for (const place of this.thinned(places)) this.stand(place);
  }

  // The map's own scenery: { object, type, name, model, shape, grows }.
  sceneryOf(map) {
    const found = [],
      { isMade, notSolid, keepsBuildings, looks } = this.ground.numbers,
      lookOf = new Map(looks.map(look => [look.type, look]));
    for (const object of map.objects) {
      const { type } = object;
      if (!isScenery(type, isMade)) continue;
      const model = landModelName(type, map),
        look = lookOf.get(type.name.toUpperCase()) || null,
        data = posedModel(this.modelOf(model), look),
        name = type.name + ' ' + model;
      if (!data || (!isMade && (isWaterSheet(data) || (!keepsBuildings && !grows(name))))) continue;
      found.push({
        object,
        type,
        name,
        model,
        look,
        shape: isMade ? madeShape(data, name, notSolid) : drawnSolidOf(data),
        grows: grows(name),
        scale: type.num('Scale_Factor', 1) * (object.scale || 1)
      });
    }
    return found;
  }

  // withOwn: also the things themselves, where they stand on the map.
  copiesOf(objects, withOwn = true) {
    const { ground } = this,
      { terrain } = ground.map,
      joined = this.joinedPieces(objects),
      places = [];
    for (const item of objects) {
      const { object, name } = item,
        [mapX, mapY, mapZ] = object.pos,
        up = mapZ - terrain.heights[ground.mapCorner(mapX / 20, mapY / 20)];
      if (!item.grows && up > HIGH_UP) continue;
      const lift = clamp(up, -40, 40),
        own = { ...ground.fromMap(mapX, mapY), isOwn: true },
        spots = withOwn ? [own] : [];
      if (item.grows) ground.beyond.forEachCopy(mapX, mapY, isTree(name) ? TREES_PAST : NEAR_PAST, (x, y) => spots.push({ x, y, isOwn: false }));
      for (const spot of spots) {
        if (!this.fitsAt(item, spot)) continue;
        const height = ground.heightAt(spot.x, spot.y);
        places.push({ ...item, ...spot, z: height + lift, lift, turns: object.rot, stretch: joined.has(item) ? ground.spread : 1, isLoose: true, isFar: this.isFarAt(spot.x, spot.y) });
        if (isFilled(name)) this.addMore(places, item, spot, height, lift);
      }
    }
    return places;
  }

  // ---- a city ----

  // What the map has in its streets, with the towers and walls of the whole city.
  cityOf(objects) {
    const { ground } = this,
      { options } = ground.city,
      isNamed = (words, { name }) => words.some(word => name.toUpperCase().includes(word)),
      towers = new Map(),
      kept = [];
    for (const item of objects) {
      if (isNamed(options.towers, item)) {
        if (item.shape && !towers.has(item.type)) towers.set(item.type, this.measured(item));
      } else if (!item.grows) this.keepInCity(kept, item, isNamed(options.lines, item));
    }
    const isFree = this.freeOf(kept),
      [wall, ...onWalls] = [options.wall, ...options.onWalls].map(name => this.itemOf(db.type(name))),
      standing = new CityTowers(ground, { kinds: [...towers.values()], wall, onWalls: onWalls.filter(Boolean), isFree });
    return [...kept, ...standing.all()];
  }

  // A type that need not be on the map, as sceneryOf has them, or null.
  itemOf(type) {
    const model = type && landModelName(type, this.ground.map),
      data = model && this.modelOf(model);
    return data ? this.measured({ type, name: type.name + ' ' + model, model, shape: drawnSolidOf(data), grows: false, scale: type.num('Scale_Factor', 1) }) : null;
  }

  measured(item) {
    const scale = item.type.num('Scale_Factor', 1),
      { box } = item.shape || { box: [0, 0, 0, 1, 1, 1] },
      long = Math.max(box[3] - box[0], box[4] - box[1]) * scale;
    return { ...item, scale, wide: long, long, tall: box[5] * scale };
  }

  // Keeps a thing of the map that still has a street about it. isLine: a piece of a wall or a front, drawn out with the
  // ground, which has to stand at the edge of a street.
  keepInCity(kept, item, isLine) {
    const { ground } = this,
      { city } = ground,
      [mapX, mapY, mapZ] = item.object.pos,
      { x, y } = ground.fromMap(mapX, mapY),
      up = mapZ - city.mapHeights[ground.mapCorner(mapX / 20, mapY / 20)];
    if (up > HIGH_UP || this.isFarAt(x, y) || (isLine ? !this.isLineKept(city, x, y) : city.isBuiltOver(x, y))) return;
    kept.push({ ...item, x, y, z: 0, lift: clamp(up, -40, 40), turns: item.object.rot, stretch: isLine ? ground.spread : 1, isOwn: true, isLoose: false, isFar: false });
  }

  isLineKept(city, x, y) {
    const around = away => Array.from({ length: 8 }, (_, turn) => [x + Math.cos((turn * Math.PI) / 4) * away, y + Math.sin((turn * Math.PI) / 4) * away]),
      near = around(LINE_NEAR);
    if (near.some(place => city.isBuiltOver(...place) && city.kindAt(...place) === 'street')) return false;
    return near.some(place => city.kindAt(...place) !== 'street') || around(CANAL_NEAR).some(place => city.kindAt(...place) === 'water');
  }

  // Whether a place of the city has nothing of the map near it: isFree(x, y, room).
  freeOf(kept) {
    const things = kept.map(({ x, y, shape, scale, stretch }) => ({ x, y, room: stretch > 1 || !shape ? 10 : (Math.max(shape.box[3] - shape.box[0], shape.box[4] - shape.box[1]) / 2) * scale })),
      large = things.filter(({ room }) => room > LARGE),
      cells = new Map(),
      keyOf = (x, y) => Math.floor(x / LARGE) * 65536 + Math.floor(y / LARGE);
    for (const thing of things) {
      if (thing.room > LARGE) continue;
      const key = keyOf(thing.x, thing.y);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(thing);
    }
    const meets = (thing, x, y, room) => Math.hypot(thing.x - x, thing.y - y) < room + thing.room;
    return (x, y, room) => {
      if (large.some(thing => meets(thing, x, y, room + 60))) return false;
      const reach = Math.ceil((room + LARGE) / LARGE);
      for (let across = -reach; across <= reach; across++) for (let along = -reach; along <= reach; along++) if (cells.get(keyOf(x + across * LARGE, y + along * LARGE))?.some(thing => meets(thing, x, y, room))) return false;
      return true;
    };
  }

  isFarAt(x, y) {
    return this.ground.pastBattle(x, y) > NEAR_PAST;
  }

  isKeptClear(x, y) {
    return this.ground.levels.some(level => level.isKept && Math.hypot(x - level.x, y - level.y) < level.radius + BORDER);
  }

  // Whether a thing can stand at a place, which is moved to the shore for what grew at the water's edge.
  fitsAt({ name, grows: isGrown }, spot) {
    const { ground } = this;
    if ((spot.isOwn && this.isFarAt(spot.x, spot.y)) || this.isKeptClear(spot.x, spot.y)) return false;
    if (ground.water !== null) {
      if (spot.isOwn && PLANT.test(name) && !isTree(name)) this.moveToShore(spot);
      const least = !spot.isOwn ? 4 : isTree(name) ? 1 : isGrown ? -4 : -Infinity;
      if (ground.heightAt(spot.x, spot.y) < ground.water + least) return false;
    }
    return !isFilled(name) || ground.slopeAt(spot.x, spot.y) <= steepestFor(name);
  }

  moveToShore(spot) {
    const { ground } = this,
      least = ground.water - 3;
    if (ground.heightAt(spot.x, spot.y) >= least) return;
    for (let away = 30; away <= 210; away += 30)
      for (let turn = 0; turn < 8; turn++) {
        const x = spot.x + Math.cos((turn * Math.PI) / 4) * away,
          y = spot.y + Math.sin((turn * Math.PI) / 4) * away;
        if (ground.heightAt(x, y) <= least || this.isKeptClear(x, y)) continue;
        spot.x = x;
        spot.y = y;
        return;
      }
  }

  // More of a plant or a small rock about it, the same ones every time.
  addMore(places, item, spot, height, lift) {
    const { ground } = this,
      [aboutX, aboutY, aboutZ] = item.object.rot;
    for (let count = 0; count < ground.numbers.morePlants; count++) {
      const angle = Math.PI * 2 * noise(spot.x * 0.37 + count * 7.7, spot.y * 0.37) + count * 2.1,
        away = MORE_FROM + (MORE_TO - MORE_FROM) * Math.abs(noise(spot.y * 0.41, spot.x * 0.41 + count * 5.3)),
        x = spot.x + Math.cos(angle) * away,
        y = spot.y + Math.sin(angle) * away,
        there = ground.heightAt(x, y);
      if (this.isKeptClear(x, y) || (ground.water !== null && there < ground.water + 4)) continue;
      if (ground.isBeyond(x, y) && ground.beyond.regionAt(x, y).spec?.things?.length) continue;
      if (Math.abs(there - height) > away * 0.8 || ground.slopeAt(x, y) > steepestFor(item.name)) continue;
      places.push({ ...item, x, y, z: there + lift, lift, turns: [aboutX, aboutY, aboutZ + angle * 57], isOwn: false, isLoose: true, isFar: this.isFarAt(x, y) });
    }
  }

  // Pieces of something longer, end to end with others of their kind, as pipes and walls are: they are drawn out with the
  // ground, or there would be gaps between them.
  joinedPieces(objects) {
    const kinds = new Map(),
      joined = new Set();
    for (const item of objects) {
      if (item.grows || !item.shape || /water/i.test(item.name)) continue;
      if (!kinds.has(item.type)) kinds.set(item.type, []);
      kinds.get(item.type).push(item);
    }
    for (const pieces of kinds.values()) {
      const [first] = pieces,
        { box } = first.shape,
        size = first.type.num('Scale_Factor', 1),
        wide = (box[3] - box[0]) * size,
        deep = (box[4] - box[1]) * size,
        long = Math.max(wide, deep);
      if (pieces.length < 2 || long < 24 || long < 2.2 * Math.min(wide, deep)) continue;
      const distance = (one, other) => Math.hypot(...one.object.pos.map((value, axis) => value - other.object.pos[axis]));
      for (const piece of pieces) if (pieces.some(other => Math.abs(distance(piece, other) - long) < long * 0.25)) joined.add(piece);
    }
    return joined;
  }

  // The map's kinds of trees, rocks and plants on the land past its edges, and a few of its houses together.
  sownOf(objects) {
    const { ground } = this,
      places = [],
      wild = objects.filter(({ name }) => !/obstacle/i.test(name)),
      onMap = new Set(wild.map(item => item.type?.name?.toUpperCase())),
      extra = countryTypes(ground.numbers.country)
        .filter(type => !onMap.has(type.name.toUpperCase()))
        .map(type => this.itemOf(type))
        .filter(Boolean),
      kinds = {
        trees: wild.filter(({ name }) => isTree(name)),
        plants: wild.filter(({ name }) => !isTree(name) && SOFT.test(name)),
        rocks: wild.filter(({ name }) => !isTree(name) && !SOFT.test(name) && ROCK.test(name) && !LARGE_ROCK.test(name)),
        all: wild,
        extra
      };
    const put = (item, x, y, turn, size, isHouse = false) => {
      const height = ground.heightAt(x, y),
        [aboutX, aboutY] = item.object?.rot || [0, 0];
      if ((ground.water !== null && height < ground.water + 4) || ground.slopeAt(x, y) > (isHouse ? 0.4 : steepestFor(item.name))) return;
      places.push({ ...item, x, y, z: height - (isHouse ? 3 : 0), lift: 0, turns: [aboutX, aboutY, turn], scale: item.scale * size, isOwn: false, isLoose: true, isFar: this.isFarAt(x, y) });
    };
    const { until, restUntil } = ground.numbers.country || {};
    ground.beyond.sow(kinds, restUntil ?? NEAR_PAST, until ?? TREES_PAST, put);
    this.sowHouses(this.lotsOf(wild), put);
    return places;
  }

  // Groups of houses that stand together on the map.
  lotsOf(objects) {
    const houses = objects.filter(item => !item.grows && HOUSE.test(item.name)),
      taken = new Set(),
      lots = [];
    for (const house of houses) {
      if (taken.has(house) || lots.length === MOST_LOTS) continue;
      const [x, y] = house.object.pos,
        lot = houses.filter(other => Math.hypot(other.object.pos[0] - x, other.object.pos[1] - y) < 260).slice(0, 12);
      for (const other of lot) taken.add(other);
      lots.push({ x, y, houses: lot });
    }
    return lots;
  }

  sowHouses(lots, put) {
    const { ground } = this,
      { beyond, spread } = ground;
    if (!lots.length) return;
    const most = Math.ceil((ground.half + NEAR_PAST) / 5600) + 1;
    let count = 0;
    for (let column = -most; column <= most; column++)
      for (let row = -most; row <= most; row++) {
        const region = beyond.regionOf(column, row);
        if (count >= MOST_LOTS || region.own > 0.55 || region.spec?.things?.length || !/plain|rocks|dunes|wood/.test(region.kind)) continue;
        if (ground.pastBattle(region.x, region.y) > NEAR_PAST - 500 || !ground.isBeyond(region.x, region.y)) continue;
        const { x, y, houses } = lots[count++ % lots.length];
        for (const house of houses) {
          const across = (house.object.pos[0] - x) * spread,
            along = (house.object.pos[1] - y) * spread;
          put(house, region.x + across * region.cos - along * region.sin, region.y + across * region.sin + along * region.cos, house.object.rot[2] + (region.angle * 180) / Math.PI, 1, true);
        }
      }
  }

  // No more than a page can draw: of what the map does not have itself, an even share.
  thinned(places) {
    // (with a <Country> round a made map, or one that says how thick and far it is sown, all of that counts: the far trees alone
    // would leave no room for those near its edge)
    const { mostThings, isMade, country } = this.ground.numbers,
      countsAll =
        !!country &&
        (isMade || [country.from, country.until, country.restUntil, ...country.regions.map(region => region.every)].some(Number.isFinite)),
      isAdded = place => !place.isOwn && (countsAll || !place.isFar) && !place.isFixed,
      added = places.filter(isAdded).length,
      room = Math.max(0, mostThings - (places.length - added));
    if (added <= room) return places;
    let count = 0;
    return places.filter(place => {
      if (!isAdded(place)) return true;
      count++;
      return Math.floor((count * room) / added) > Math.floor(((count - 1) * room) / added);
    });
  }

  // ---- how they stand ----

  // Makes the ground level for a building of the map where it would hang over it, unless that would cut into a cliff.
  levelFor(place) {
    const { shape } = place;
    if (!place.isOwn || place.grows || place.stretch > 1 || !shape) return;
    const foot = footOf(shape),
      tall = foot.tall * place.scale,
      wide = foot.wide * place.scale;
    if (tall < LEAST_TALL || tall < 0.25 * wide || wide < 6 || wide > 330) return;
    const { over, under } = fitOf(this.ground, shape, placeMatrix(place).matrix),
      off = over + under - foot.deep * place.scale;
    if (off > this.deepest(place, tall) && off < 130) this.ground.makeLevel(place.x, place.y, wide + 50, { isKept: false });
  }

  // How far a thing may be let into the ground to have all its foot on it.
  deepest({ name }, tall) {
    if (isTree(name)) return 6 + 0.25 * tall;
    return grows(name) ? 3 + 0.55 * tall : 3 + 0.1 * tall;
  }

  // Sets a thing on the ground. False: nothing would make it fit there.
  seat(place) {
    const { ground } = this,
      { shape } = place,
      foot = shape && footOf(shape);
    if (!foot?.points.length) return true;
    const tall = foot.tall * place.scale,
      wide = foot.wide * place.scale * place.stretch,
      isInWater = place.isOwn && !place.grows && place.stretch === 1 && ground.water !== null && ground.heightAt(place.x, place.y) < ground.water - 8;
    if (!isInWater && this.liesDown(place, tall, wide)) {
      const [riseX, riseY] = slopeUnder(ground, shape, placeMatrix(place).matrix),
        rise = Math.hypot(riseX, riseY),
        // (what is built goes up no more than a road does)
        share = Math.min(1, (place.grows ? 0.75 : 0.3) / (rise || 1));
      if (rise > 0.01) place.lean = [riseX * share, riseY * share];
    }
    const { over, under } = fitOf(ground, shape, placeMatrix(place).matrix),
      drop = Math.max(0, over - HANGS);
    place.z -= drop;
    const sunk = under + drop - foot.deep * place.scale - Math.max(0, -place.lift);
    return isInWater || !drop || sunk <= this.deepest(place, tall) * (place.isOwn ? 1.5 : 1);
  }

  // Low things and pieces of a wall lie along the ground; trees and houses stand up.
  liesDown({ name, grows: isGrown, stretch }, tall, wide) {
    if (wide <= 3 || isTree(name)) return false;
    return isGrown ? tall < 1.6 * wide : stretch > 1 || tall < LEAST_TALL || (tall < 60 && tall < 0.25 * wide);
  }

  stand(place) {
    const { shape } = place;
    place.stretch ??= 1;
    place.along = null;
    if (place.stretch > 1 && shape) {
      const wide = shape.box[3] - shape.box[0],
        deep = shape.box[4] - shape.box[1];
      place.along = wide > deep * 1.5 ? 0 : deep > wide * 1.5 ? 1 : null;
    }
    if (!place.isFar && !place.isFixed && !this.seat(place)) return;
    const thing = {
      type: place.type,
      model: place.model,
      look: place.look || null,
      state: 0,
      x: place.x,
      y: place.y,
      z: place.z,
      heading: (place.turns[2] * Math.PI) / 180,
      tilt: [place.turns[1], place.turns[0]],
      scale: place.scale,
      isSolid: false,
      isFar: place.isFar,
      isKept: !!place.isKept,
      ...placeMatrix(place),
      shape,
      unit: null,
      floor: this.ground.heightAt(place.x, place.y),
      reach: 0,
      top: 0,
      bottom: 0,
      looked: 0
    };
    this.measure(thing);
    this.list.push(thing);
    thing.isSolid = !!shape && !place.isFar && !SOFT.test(place.name) && (place.isKept || thing.top - thing.floor >= LEAST_TALL);
    if (thing.isSolid) this.makeSolid(thing);
  }

  // How far a thing reaches from its place, and its top and bottom, by the corners of its box.
  measure(thing) {
    const { matrix, shape, x, y } = thing,
      box = shape?.box || [-1, -1, -1, 1, 1, 1];
    thing.reach = 0;
    thing.top = -Infinity;
    thing.bottom = Infinity;
    for (let corner = 0; corner < 8; corner++) {
      const atX = box[corner & 1 ? 3 : 0],
        atY = box[corner & 2 ? 4 : 1],
        atZ = box[corner & 4 ? 5 : 2],
        height = matrix[2] * atX + matrix[6] * atY + matrix[10] * atZ + matrix[14];
      thing.reach = Math.max(thing.reach, Math.hypot(matrix[0] * atX + matrix[4] * atY + matrix[8] * atZ + matrix[12] - x, matrix[1] * atX + matrix[5] * atY + matrix[9] * atZ + matrix[13] - y));
      thing.top = Math.max(thing.top, height);
      thing.bottom = Math.min(thing.bottom, height);
    }
  }

  // ---- buildings of the battle ----

  // A building that only stands there, or the wreck of one. state: which of its damaged states it shows.
  putBuilding({ type, model, state, x, y, heading, scale, shape }) {
    const z = this.ground.heightAt(x, y),
      thing = { type, model, state, x, y, z, heading, tilt: [0, 0], scale, isSolid: true, isFar: false, ...placeMatrix({ x, y, z, turns: [0, 0, (heading * 180) / Math.PI], scale }), shape, unit: null, floor: z, reach: 0, top: 0, bottom: 0, looked: 0 };
    this.measure(thing);
    this.list.push(thing);
    this.makeSolid(thing);
    this.ground.touch();
  }

  // Puts a building that is a unit of the battle among the solid things; it is drawn as the unit it is. Again for the
  // same unit when its shape changed (null: it is gone without a trace).
  setBuilding(unit, shape) {
    const isNew = ![...this.solids].some(thing => thing.unit === unit);
    for (const thing of this.solids) if (thing.unit === unit) this.takeAway(thing);
    if (shape) {
      const thing = {
        type: unit.type,
        model: '',
        state: 0,
        x: unit.x,
        y: unit.y,
        z: unit.z || 0,
        heading: unit.heading,
        tilt: [0, 0],
        scale: unit.scale || 1,
        isSolid: true,
        isFar: false,
        ...placeMatrix({ x: unit.x, y: unit.y, z: unit.z || 0, turns: [0, 0, (unit.heading * 180) / Math.PI], scale: unit.scale || 1 }),
        shape,
        unit,
        floor: this.ground.heightAt(unit.x, unit.y),
        reach: 0,
        top: 0,
        bottom: 0,
        looked: 0
      };
      this.measure(thing);
      this.makeSolid(thing);
    }
    // (a damaged one is about as high as it was)
    if (isNew || !shape) this.ground.touch();
  }

  makeSolid(thing) {
    this.solids.add(thing);
    this.forEachCell(thing.x, thing.y, thing.reach, key => {
      let cell = this.cells.get(key);
      if (!cell) this.cells.set(key, (cell = { top: -Infinity, things: [] }));
      cell.things.push(thing);
      cell.top = Math.max(cell.top, thing.top);
    });
  }

  takeAway(thing) {
    if (!this.solids.delete(thing)) return;
    this.forEachCell(thing.x, thing.y, thing.reach, key => {
      const cell = this.cells.get(key);
      if (cell) cell.things = cell.things.filter(other => other !== thing);
    });
  }

  forEachCell(x, y, reach, each) {
    for (let column = Math.floor((x - reach) / CELL); column <= Math.floor((x + reach) / CELL); column++)
      for (let row = Math.floor((y - reach) / CELL); row <= Math.floor((y + reach) / CELL); row++) each(column * 65536 + row);
  }

  // The ground was made level: what stood on that place is gone, and what stands near goes up or down with the ground.
  settle({ x, y, radius, isKept }) {
    this.list = this.list.filter(thing => {
      const away = Math.hypot(thing.x - x, thing.y - y);
      if (away > radius * 2 || thing.isFar || thing.isKept) return true;
      if (isKept && away < radius + BORDER) {
        this.takeAway(thing);
        return false;
      }
      const floor = this.ground.heightAt(thing.x, thing.y),
        moved = floor - thing.floor;
      if (Math.abs(moved) < 0.05) return true;
      if (thing.isSolid) this.takeAway(thing);
      thing.floor = floor;
      thing.z += moved;
      thing.matrix[14] += moved;
      for (let axis = 0; axis < 3; axis++) thing.inverse[12 + axis] -= thing.inverse[8 + axis] * moved;
      thing.top += moved;
      thing.bottom += moved;
      if (thing.isSolid) this.makeSolid(thing);
      return true;
    });
  }

  // ---- what craft and shots meet ----

  // Raises a grid of heights to the tops of all that craft fly over, or of all up to this tall: raise(x, y, reach, height).
  raise(raise, tallest = this.ground.numbers.flyOver) {
    for (const { x, y, reach, top, floor } of this.solids) if (top - floor <= tallest) raise(x, y, reach, top);
  }

  near(x, y, z, room) {
    for (let column = Math.floor((x - room) / CELL); column <= Math.floor((x + room) / CELL); column++)
      for (let row = Math.floor((y - room) / CELL); row <= Math.floor((y + room) / CELL); row++) {
        const cell = this.cells.get(column * 65536 + row);
        if (!cell || z - room > cell.top) continue;
        for (const thing of cell.things) if ((thing.x - x) ** 2 + (thing.y - y) ** 2 < (thing.reach + room) ** 2 && z - room < thing.top && z + room > thing.bottom) return true;
      }
    return false;
  }

  // The share of the way at which a line first meets a thing, or -1. isLeftOut(thing): things it goes through.
  hit(x0, y0, z0, x1, y1, z1, outNormal = null, forShots = false, isLeftOut = null) {
    if (!this.solids.size) return -1;
    const dx = x1 - x0,
      dy = y1 - y0,
      dz = z1 - z0,
      lastColumn = Math.floor(x1 / CELL),
      lastRow = Math.floor(y1 / CELL),
      look = ++this.look;
    let column = Math.floor(x0 / CELL),
      row = Math.floor(y0 / CELL),
      from = 0,
      first = -1;
    for (;;) {
      const leavesX = dx ? ((column + (dx > 0 ? 1 : 0)) * CELL - x0) / dx : Infinity,
        leavesY = dy ? ((row + (dy > 0 ? 1 : 0)) * CELL - y0) / dy : Infinity,
        to = Math.min(1, leavesX, leavesY),
        cell = this.cells.get(column * 65536 + row);
      if (cell && Math.min(z0 + dz * from, z0 + dz * to) <= cell.top)
        for (const thing of cell.things) {
          if (thing.looked === look || (forShots && thing.unit && !thing.unit.dead)) continue;
          thing.looked = look;
          if (!passesBy(thing, x0, y0, z0, dx, dy, dz) || isLeftOut?.(thing)) continue;
          const share = hitThing(thing, x0, y0, z0, x1, y1, z1, outNormal && facing);
          if (share < 0 || (first >= 0 && first <= share)) continue;
          first = share;
          if (!outNormal) continue;
          outNormal.x = facing.x;
          outNormal.y = facing.y;
          outNormal.z = facing.z;
        }
      // (one met in this cell is the first of all; one further on may not be)
      if (to >= 1 || (first >= 0 && first <= to) || (column === lastColumn && row === lastRow)) return first;
      from = to;
      if (leavesX <= leavesY) column += dx > 0 ? 1 : -1;
      else row += dy > 0 ? 1 : -1;
    }
  }
}

const facing = { x: 0, y: 0, z: 1 };
const contact = { bone: -1, triangle: -1 };

// Whether a line comes within reach of a thing at all.
function passesBy(thing, x0, y0, z0, dx, dy, dz) {
  if (Math.min(z0, z0 + dz) > thing.top || Math.max(z0, z0 + dz) < thing.bottom) return false;
  const along = clamp(((thing.x - x0) * dx + (thing.y - y0) * dy) / (dx * dx + dy * dy || 1e-9), 0, 1);
  return (x0 + dx * along - thing.x) ** 2 + (y0 + dy * along - thing.y) ** 2 <= thing.reach * thing.reach;
}

// The line in the thing's own space, against its model.
export function hitThing({ inverse, shape }, x0, y0, z0, x1, y1, z1, outNormal) {
  const fromX = inverse[0] * x0 + inverse[4] * y0 + inverse[8] * z0 + inverse[12],
    fromY = inverse[1] * x0 + inverse[5] * y0 + inverse[9] * z0 + inverse[13],
    fromZ = inverse[2] * x0 + inverse[6] * y0 + inverse[10] * z0 + inverse[14],
    dx = inverse[0] * (x1 - x0) + inverse[4] * (y1 - y0) + inverse[8] * (z1 - z0),
    dy = inverse[1] * (x1 - x0) + inverse[5] * (y1 - y0) + inverse[9] * (z1 - z0),
    dz = inverse[2] * (x1 - x0) + inverse[6] * (y1 - y0) + inverse[10] * (z1 - z0),
    share = meshHit(shape, fromX, fromY, fromZ, dx, dy, dz, contact);
  if (share < 0 || !outNormal) return share;
  const { x, y, z } = facingOf(shape, contact.triangle, dx, dy, dz, outNormal);
  outNormal.x = inverse[0] * x + inverse[1] * y + inverse[2] * z;
  outNormal.y = inverse[4] * x + inverse[5] * y + inverse[6] * z;
  outNormal.z = inverse[8] * x + inverse[9] * y + inverse[10] * z;
  const long = Math.hypot(outNormal.x, outNormal.y, outNormal.z) || 1;
  outNormal.x /= long;
  outNormal.y /= long;
  outNormal.z /= long;
  return share;
}
