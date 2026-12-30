// A land map made for a battle in space (<Ground Made="Yes">, groundfiles.js). Its ground and all that stands on it are taken
// as the map file has them: nothing is spread out, smoothed, moved or added. With `Country` the open country of other maps
// goes on past its edge.
import { drawnSolidOf } from './collmesh.js';
import { LandBeyond } from './groundbeyond.js';
import { eased } from './groundshape.js';

const upper = name => name.toUpperCase();

// The land of such a map, in place of the open country round other maps (groundbeyond.js): past the edge its last heights
// go on.
export class MadeLand {
  constructor(ground) {
    this.ground = ground;
  }

  heightAt(x, y) {
    const { ground } = this;
    return ground.mapHeight(ground.columnOf(x), ground.rowOf(y));
  }

  paintAt(x, y, out) {
    const { ground } = this,
      { terrain } = ground.map,
      corner = ground.mapCorner(ground.columnOf(x), ground.rowOf(y));
    out.layer = terrain.layerIndex[corner];
    out.shade = terrain.shade[corner];
  }
}

// The open country round such a map (<Ground Made="Yes" Country="Yes">): hills, woods and lakes made of the ground and the
// plants of the map, as round other maps. The map keeps the ground its file has.
export class MadeCountry extends LandBeyond {
  paintAt(x, y, out) {
    const { ground } = this,
      { terrain } = ground.map,
      corner = ground.mapCorner(ground.columnOf(x), ground.rowOf(y)),
      layer = terrain.layerIndex[corner];
    out.shade = ground.isBeyond(x, y) ? 254 : terrain.shade[corner];
    if (ground.pastMap(x, y) <= 0) out.layer = layer;
    else out.layer = ground.isBeyond(x, y) || this.paved[layer] ? this.layerBeyond(x, y) : this.patched(layer, x, y);
  }
}

const JOINS = 240; // how far past the edge the smoothed country meets the heights of the map

// Gives a made map its own heights back after the country round it was smoothed. field: its lines and heights; own: the
// heights from before.
export function keepMap(ground, { xs, ys, heights }, own) {
  for (let row = 0, at = 0; row < ys.length; row++)
    for (let column = 0; column < xs.length; column++, at++) {
      const past = ground.pastMap(xs[column], ys[row]);
      if (past < JOINS) heights[at] = own[at] + (heights[at] - own[at]) * eased(past / JOINS);
    }
}

// The solid shape of a thing: null when a word of `Not_Solid` is in the name of its type or model, and without the parts of
// the model that have one in theirs, such as the leaves of a tree.
export function madeShape(data, name, notSolid = []) {
  const words = notSolid.map(upper);
  return words.some(word => upper(name).includes(word)) ? null : drawnSolidOf(data, 0, words);
}

// The things of the map, as groundthings.js sets them down.
export const madePlaces = (ground, objects) =>
  objects.map(item => {
    const [x, y, z] = item.object.pos;
    return {
      ...item,
      ...ground.fromMap(x, y),
      z: ground.fromMapHeight(z),
      lift: 0,
      turns: item.object.rot,
      stretch: 1,
      isOwn: true,
      isFixed: true,
      isKept: true,
      isFar: false
    };
  });
