// A land map made for a battle in space (<Ground Made="Yes">, groundfiles.js). Its ground and all that stands on it are taken
// as the map file has them: nothing is spread out, smoothed, moved or added.
import { drawnSolidOf } from './collmesh.js';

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
    return { ...item, ...ground.fromMap(x, y), z: ground.fromMapHeight(z), lift: 0, turns: item.object.rot, stretch: 1, isOwn: true, isFixed: true, isKept: true, isFar: false };
  });
