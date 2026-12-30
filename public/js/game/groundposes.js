// Things on a land map that stand as an animation of their model leaves them, or in another tint (<Prop_Look>): a gate that
// is open, a crane that is lowered, a hut of darker wood. Craft and shots hit such a thing as it is seen. Nothing of the
// page and no three.js in here.
//
//   <Ground Map="MY_MAP">
//     <Prop_Look Type="My_Gate" Animation="Deploy" At="1" Tint="0.8 0.85 1" />
//   </Ground>
//
// In <Grounds> a row counts for all maps of the file, and one in a <Ground> comes before it.

import { colorOf, numberIn } from './effectrows.js';

const BRIGHTEST = 4;
const LAST = 0.9999; // the end of an animation is just before its length, as its first frame may follow there

const upper = text => (text || '').trim().toUpperCase();

const tintOf = text => colorOf(text, Infinity)?.map(value => Math.min(BRIGHTEST, value)) || null;

// The rows of some nodes, the first of a type wins: { type, animation, at, tint }. animation: the part of its file name after
// that of the model, or ''.
export function readPropLooks(nodes) {
  const looks = new Map();
  for (const node of nodes)
    for (const { attrs } of node.all('Prop_Look')) {
      const type = upper(attrs.Type),
        animation = upper(attrs.Animation).replace(/\.ALA$/, ''),
        tint = tintOf(attrs.Tint);
      if (!type || looks.has(type) || (!animation && !tint)) continue;
      looks.set(type, { type, animation, at: numberIn(attrs.At, 1, 0, 1), tint });
    }
  return [...looks.values()];
}

// The file of an animation: "Deploy" is the first of its kind, "Deploy_01" the second.
export const animationFile = (model, animation) =>
  `${model.replace(/\.alo$/i, '').toUpperCase()}_${animation}${/_\d\d$/.test(animation) ? '' : '_00'}.ALA`;

// Four numbers for the shaders of models: a light of this colour on a thing. None: as it is.
export const tintNumbers = look => (look?.tint ? [...look.tint, -1] : [0, 0, 0, 0]);

// How far along an animation a thing stands, as a share of it.
export const poseShare = ({ at }) => Math.min(LAST, at);

// ---- the pose, as animstate of ala.js has it ----

const mixed = (one, other, share) => one.map((value, i) => value + (other[i] - value) * share);

function turned(one, other, share) {
  const unit = values => values.map(value => value / (Math.hypot(...values) || 1)),
    from = unit(one),
    to = unit(other),
    dot = from.reduce((sum, value, i) => sum + value * to[i], 0),
    near = dot < 0 ? to.map(value => -value) : to,
    angle = Math.acos(Math.min(1, Math.abs(dot))),
    whole = Math.sin(angle);
  if (whole < 1e-4) return unit(mixed(from, near, share));
  return from.map((value, i) => (value * Math.sin((1 - share) * angle) + near[i] * Math.sin(share * angle)) / whole);
}

// Row after row, as the bones of a model file have them.
function boneMatrix([x, y, z, w], [atX, atY, atZ], [wide, deep, tall]) {
  return [
    (1 - 2 * (y * y + z * z)) * wide,
    2 * (x * y - z * w) * deep,
    2 * (x * z + y * w) * tall,
    atX,
    2 * (x * y + z * w) * wide,
    (1 - 2 * (x * x + z * z)) * deep,
    2 * (y * z - x * w) * tall,
    atY,
    2 * (x * z - y * w) * wide,
    2 * (y * z + x * w) * deep,
    (1 - 2 * (x * x + y * y)) * tall,
    atZ
  ];
}

const sizeOf = matrix => (matrix ? [0, 1, 2].map(column => Math.hypot(matrix[column], matrix[4 + column], matrix[8 + column])) : [1, 1, 1]);
const REST_TURN = [0, 0, 0, 1];

// The turn of a bone in the model file, for a track that has none of its own.
function turnOf(matrix) {
  if (!matrix) return REST_TURN;
  const size = sizeOf(matrix),
    part = (row, column) => matrix[row * 4 + column] / (size[column] || 1),
    trace = part(0, 0) + part(1, 1) + part(2, 2);
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    return [(part(2, 1) - part(1, 2)) / s, (part(0, 2) - part(2, 0)) / s, (part(1, 0) - part(0, 1)) / s, s / 4];
  }
  const [i] = [0, 1, 2].sort((one, other) => part(other, other) - part(one, one)),
    j = (i + 1) % 3,
    k = (i + 2) % 3,
    s = 2 * Math.sqrt(Math.max(1e-9, 1 + part(i, i) - part(j, j) - part(k, k))),
    turn = [0, 0, 0, (part(k, j) - part(j, k)) / s];
  turn[i] = s / 4;
  turn[j] = (part(j, i) + part(i, j)) / s;
  turn[k] = (part(k, i) + part(i, k)) / s;
  return turn;
}

const posed = new WeakMap(); // by the data of a model and then by the animation: its copies, by the place in it

// The data of a model as this look leaves it: the same meshes on bones that have moved, without what the animation hides.
export function posedModel(data, look) {
  const { clip } = look || {};
  if (!clip || !data?.bones) return data;
  if (!posed.has(data)) posed.set(data, new WeakMap());
  const clips = posed.get(data);
  if (!clips.has(clip)) clips.set(clip, new Map());
  const copies = clips.get(clip);
  if (!copies.has(look.at)) copies.set(look.at, poseOf(data, clip, poseShare(look)));
  return copies.get(look.at);
}

function poseOf(data, clip, share) {
  const last = Math.max(0, clip.frames - 2),
    frame = share * clip.duration * clip.fps,
    from = Math.min(last, Math.floor(frame)),
    to = Math.min(last, from + 1),
    between = frame - Math.floor(frame),
    bones = [...data.bones],
    hidden = new Set(),
    byName = new Map(data.bones.map((bone, i) => [upper(bone.name), i]));
  for (const track of clip.tracks) {
    const own = data.bones[track.index],
      index = own && (own.name === track.name || !track.name) ? track.index : byName.get(upper(track.name)),
      bone = data.bones[index];
    if (!bone) continue;
    const valuesAt = (values, count, at) => Array.from(values.subarray(at, at + count)),
      placeAt = i => (track.trans ? valuesAt(track.trans, 3, i * track.transStride + track.transAt) : [0, 0, 0]),
      turnAt = i => valuesAt(track.rot, 4, i * track.rotStride + track.rotAt),
      moved = mixed(placeAt(from), placeAt(to), between).map(
        (value, axis) => track.offset[axis] + (track.trans ? track.scale[axis] * value : 0)
      ),
      turn = track.rot
        ? turned(turnAt(from), turnAt(to), between)
        : track.defRot
          ? turned(track.defRot, track.defRot, 0)
          : turnOf(bone.matrix);
    bones[index] = { ...bone, matrix: boneMatrix(turn, moved, sizeOf(bone.matrix)) };
    if (track.vis && !((track.vis[from >> 3] >> (from & 7)) & 1)) hidden.add(index);
  }
  const isHidden = index => {
    for (let at = index, steps = 0; at >= 0 && bones[at] && steps < bones.length; at = bones[at].parent, steps++)
      if (hidden.has(at)) return true;
    return false;
  };
  return { ...data, bones, meshes: data.meshes.map(mesh => (hidden.size && isHidden(mesh.bone) ? { ...mesh, hidden: true } : mesh)) };
}
