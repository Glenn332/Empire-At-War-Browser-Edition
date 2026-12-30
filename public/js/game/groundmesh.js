// The ground of a battle over land as it is drawn: the very triangles craft and shots meet (flightground.js), in pieces,
// so that what is out of sight costs nothing, with the land game's own material and the map's textures.
import * as THREE from 'three';
import { sharperGround } from './groundpictures.js';
import { groundMaterial } from './terrain.js';
import { lighting } from '../model.js';

const PIECE = 32; // squares along each side of a piece
const CLOUDS_LARGER = 7; // the shadows of clouds, seen from a craft, are of clouds this many times larger

const white = () => {
  const texture = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat);
  texture.needsUpdate = true;
  return texture;
};

export class GroundMesh {
  // Loads the textures the ground is painted with. detail, sharper: of the <Ground_Look>, or null; finish: gives the values
  // of groundfinish.js for the names of these textures, or null
  static async load(ground, { detail, sharper }, finish = () => null) {
    const { terrain } = ground.map,
      used = [...new Set(ground.far.layers)].filter(layer => terrain.layers[layer]?.texture).sort((one, other) => one - other),
      seen = white(),
      material = await groundMaterial(
        terrain,
        used,
        seen,
        1,
        detail,
        finish(used.map(layer => terrain.layers[layer].texture)),
        sharper &&
          (await sharperGround(
            used.map(layer => terrain.layers[layer]),
            sharper
          ))
      );
    return new GroundMesh(ground, material, new Map(used.map((layer, slot) => [layer, slot])), seen);
  }

  constructor(ground, material, slots, seen) {
    this.ground = ground;
    this.material = material;
    this.slots = slots;
    this.seen = seen;
    this.levels = ground.levels.length;
    this.root = new THREE.Group();
    this.root.name = 'BattleGround';
    material.uniforms.detail.value = 1;
    const { cloudAt, clouds } = material.uniforms;
    cloudAt.value.z *= CLOUDS_LARGER;
    this.drift = ground.map.terrain.clouds?.drift || [0, 0, 0];
    lighting.cloudMap.value = clouds.value;
    lighting.cloudAt.value.copy(cloudAt.value);
    this.normals = this.measureNormals();
    this.pieces = [];
    const { columns, rows } = ground.far;
    for (let row = 0; row < rows - 1; row += PIECE) for (let column = 0; column < columns - 1; column += PIECE) this.addPiece(column, row, Math.min(PIECE, columns - 1 - column), Math.min(PIECE, rows - 1 - row));
  }

  measureNormals() {
    const { columns, rows } = this.ground.far,
      normals = new Float32Array(columns * rows * 3);
    this.fillNormals(normals, 0, 0, columns - 1, rows - 1);
    return normals;
  }

  fillNormals(normals, firstColumn, firstRow, lastColumn, lastRow) {
    const { xs, ys, columns, rows, heights } = this.ground.far;
    for (let row = firstRow; row <= lastRow; row++) {
      const below = Math.max(0, row - 1),
        above = Math.min(rows - 1, row + 1);
      for (let column = firstColumn; column <= lastColumn; column++) {
        const left = Math.max(0, column - 1),
          right = Math.min(columns - 1, column + 1),
          alongX = (heights[row * columns + right] - heights[row * columns + left]) / (xs[right] - xs[left]),
          alongY = (heights[above * columns + column] - heights[below * columns + column]) / (ys[above] - ys[below]),
          long = Math.hypot(alongX, alongY, 1),
          at = (row * columns + column) * 3;
        normals[at] = -alongX / long;
        normals[at + 1] = -alongY / long;
        normals[at + 2] = 1 / long;
      }
    }
  }

  // The place among the drawn textures of each corner of a square; one without a picture takes another corner's.
  slotsOf(corners) {
    const { layers } = this.ground.far,
      own = corners.map(corner => this.slots.get(layers[corner])),
      any = own.find(slot => slot !== undefined) ?? 0;
    return own.map(slot => slot ?? any);
  }

  addPiece(firstColumn, firstRow, wide, deep) {
    const { xs, ys, columns, shades } = this.ground.far,
      corners = wide * deep * 4,
      piece = { firstColumn, firstRow, wide, deep, mesh: null },
      position = new Float32Array(corners * 3),
      layers = new Uint8Array(corners * 4),
      corner = new Float32Array(corners * 2),
      shade = new Float32Array(corners),
      index = new Uint16Array(wide * deep * 6);
    let vertex = 0;
    for (let row = firstRow; row < firstRow + deep; row++)
      for (let column = firstColumn; column < firstColumn + wide; column++, vertex += 4) {
        const at = row * columns + column,
          square = [at, at + 1, at + columns, at + columns + 1],
          slots = this.slotsOf(square);
        for (let i = 0; i < 4; i++) {
          position[(vertex + i) * 3] = xs[column + (i & 1)];
          position[(vertex + i) * 3 + 1] = ys[row + (i >> 1)];
          layers.set(slots, (vertex + i) * 4);
          corner[(vertex + i) * 2] = i & 1;
          corner[(vertex + i) * 2 + 1] = i >> 1;
          shade[vertex + i] = Math.min(1, shades[square[i]] / 254);
        }
        index.set([vertex, vertex + 1, vertex + 3, vertex, vertex + 3, vertex + 2], (vertex / 4) * 6);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(corners * 3), 3));
    geometry.setAttribute('layers', new THREE.BufferAttribute(layers, 4));
    geometry.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
    geometry.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    piece.mesh = new THREE.Mesh(geometry, this.material);
    piece.mesh.matrixAutoUpdate = false;
    this.shapePiece(piece);
    this.pieces.push(piece);
    this.root.add(piece.mesh);
  }

  // Gives a piece the heights the ground has now.
  shapePiece({ firstColumn, firstRow, wide, deep, mesh }) {
    const { columns, heights } = this.ground.far,
      { position, normal } = mesh.geometry.attributes;
    let vertex = 0;
    for (let row = firstRow; row < firstRow + deep; row++)
      for (let column = firstColumn; column < firstColumn + wide; column++)
        for (let i = 0; i < 4; i++, vertex++) {
          const at = (row + (i >> 1)) * columns + column + (i & 1);
          position.array[vertex * 3 + 2] = heights[at];
          for (let axis = 0; axis < 3; axis++) normal.array[vertex * 3 + axis] = this.normals[at * 3 + axis];
        }
    position.needsUpdate = normal.needsUpdate = true;
    mesh.geometry.computeBoundingBox();
    mesh.geometry.computeBoundingSphere();
  }

  // After ground was made level for a building: only the pieces about it are made anew. Returns whether there were any.
  followLevels() {
    const { ground } = this,
      fresh = ground.levels.slice(this.levels);
    if (!fresh.length) return false;
    this.levels = ground.levels.length;
    const { columns, rows } = ground.far;
    for (const { x, y, radius } of fresh) {
      const reach = radius * 2,
        firstColumn = Math.max(0, ground.columnAt(x - reach) - 1),
        lastColumn = Math.min(columns - 1, ground.columnAt(x + reach) + 2),
        firstRow = Math.max(0, ground.rowAt(y - reach) - 1),
        lastRow = Math.min(rows - 1, ground.rowAt(y + reach) + 2);
      this.fillNormals(this.normals, firstColumn, firstRow, lastColumn, lastRow);
      for (const piece of this.pieces)
        if (piece.firstColumn <= lastColumn && piece.firstColumn + piece.wide >= firstColumn && piece.firstRow <= lastRow && piece.firstRow + piece.deep >= firstRow) this.shapePiece(piece);
    }
    return true;
  }

  // Puts the shadows of other clouds on it than the map's (groundclouds.js): their picture, so many units wide, and how far
  // it has moved.
  shadeWith(clouds, x, y, wide) {
    this.material.uniforms.clouds.value = lighting.cloudMap.value = clouds;
    this.material.uniforms.cloudAt.value.set(x, y, wide);
    lighting.cloudAt.value.set(x, y, wide);
  }

  // Moves the shadows of the clouds.
  step(seconds) {
    const place = this.material.uniforms.cloudAt.value;
    place.x += this.drift[0] * seconds;
    place.y += this.drift[1] * seconds;
    lighting.cloudAt.value.copy(place);
  }

  dispose() {
    for (const { mesh } of this.pieces) mesh.geometry.dispose();
    const { map, bump } = this.material.uniforms;
    map.value.dispose();
    bump.value.dispose();
    this.seen.dispose();
    this.material.dispose();
    lighting.cloudMap.value = null;
    lighting.cloudAt.value.set(0, 0, 0);
  }
}
