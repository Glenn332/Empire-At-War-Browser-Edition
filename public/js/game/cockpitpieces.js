// Parts of a cockpit that its model has no bone for: <Piece> in the file of the cockpits (cockpitfiles.js) names a box, and
// everything of the model that lies wholly inside it is cut out and hung on a bone of its own. So a stick or a button that
// is only drawn can move, and hands can use it (cockpitcontrols.js).
const STREAM_SIZES = { pos: 3, uv: 2, nrm: 3, tan: 3, bin: 3, col: 4 };
const CLOSE = 1e4; // points that are the same to a ten-thousandth belong together

// For every point the number of the shape it is part of: points that share a triangle or a place are of one shape.
function shapesOf({ vertices: { pos }, indices }) {
  const count = pos.length / 3,
    parent = Int32Array.from({ length: count }, (_, index) => index),
    first = index => {
      while (parent[index] !== index) index = parent[index] = parent[parent[index]];
      return index;
    },
    places = new Map();
  for (let i = 0; i < count; i++) {
    const place = [0, 1, 2].map(axis => Math.round(pos[i * 3 + axis] * CLOSE)).join();
    if (places.has(place)) parent[first(i)] = first(places.get(place));
    else places.set(place, i);
  }
  for (let i = 0; i + 2 < indices.length; i += 3) {
    parent[first(indices[i])] = first(indices[i + 1]);
    parent[first(indices[i + 1])] = first(indices[i + 2]);
  }
  return parent.map((_, index) => first(index));
}

function boundsOf(pos, shapes) {
  const bounds = new Map();
  shapes.forEach((shape, index) => {
    if (!bounds.has(shape)) bounds.set(shape, { least: [Infinity, Infinity, Infinity], most: [-Infinity, -Infinity, -Infinity] });
    const { least, most } = bounds.get(shape);
    for (let axis = 0; axis < 3; axis++) {
      least[axis] = Math.min(least[axis], pos[index * 3 + axis]);
      most[axis] = Math.max(most[axis], pos[index * 3 + axis]);
    }
  });
  return bounds;
}

const lies = ({ least, most }, box) => [0, 1, 2].every(axis => least[axis] >= box.least[axis] && most[axis] <= box.most[axis]);

// The triangles of some points as a geometry of its own, measured from `pivot`.
function cut(geometry, isIn, pivot) {
  const { vertices, indices } = geometry,
    kept = [],
    at = new Map(),
    own = [];
  for (let i = 0; i + 2 < indices.length; i += 3) {
    if (!isIn(indices[i])) continue;
    for (let corner = 0; corner < 3; corner++) {
      const index = indices[i + corner];
      if (!at.has(index)) at.set(index, kept.push(index) - 1);
      own.push(at.get(index));
    }
  }
  const streams = {};
  for (const [name, size] of Object.entries(STREAM_SIZES)) {
    const all = vertices[name];
    if (!all) continue;
    const some = (streams[name] = new all.constructor(kept.length * size));
    kept.forEach((index, place) => {
      for (let k = 0; k < size; k++) some[place * size + k] = all[index * size + k] - (name === 'pos' ? pivot[k] : 0);
    });
  }
  return { ...geometry, vertices: { ...vertices, ...streams }, indices: new indices.constructor(own), nVerts: kept.length };
}

// The meshes and bones of a model with the pieces cut out of it. A piece the model has nothing for gets no bone. isWhole:
// whether a mesh is left alone, as the screens are. The model itself stays as it is, as others have it too.
export function cutPieces({ meshes, bones }, pieces, isWhole = () => false) {
  if (!pieces.length) return { meshes, bones };
  const own = [...bones],
    boneOf = new Map(),
    made = [];
  const boneFor = ({ name, pivot: [x, y, z] }) => {
    if (!boneOf.has(name)) boneOf.set(name, own.push({ name, parent: -1, matrix: [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z] }) - 1);
    return boneOf.get(name);
  };
  for (const mesh of meshes) {
    if (isWhole(mesh)) {
      made.push(mesh);
      continue;
    }
    const rest = [],
      found = new Map();
    for (const sub of mesh.subs) {
      const { geometry } = sub;
      if (!geometry.vertices || !geometry.indices) {
        rest.push(sub);
        continue;
      }
      const shapes = shapesOf(geometry),
        pieceOf = new Map();
      for (const [shape, box] of boundsOf(geometry.vertices.pos, shapes)) {
        const piece = pieces.find(each => lies(box, each.box));
        if (piece) pieceOf.set(shape, piece);
      }
      if (!pieceOf.size) {
        rest.push(sub);
        continue;
      }
      const left = cut(geometry, index => !pieceOf.has(shapes[index]), [0, 0, 0]);
      if (left.indices.length) rest.push({ ...sub, geometry: left });
      for (const piece of new Set(pieceOf.values())) {
        const part = { ...sub, geometry: cut(geometry, index => pieceOf.get(shapes[index]) === piece, piece.pivot) };
        found.set(piece, [...(found.get(piece) || []), part]);
      }
    }
    made.push({ ...mesh, subs: rest });
    for (const [piece, subs] of found) made.push({ ...mesh, subs, bone: boneFor(piece) });
  }
  return { meshes: made, bones: own };
}
