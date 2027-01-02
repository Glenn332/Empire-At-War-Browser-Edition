// The parts of a cockpit that move while its craft is flown (<Moving_Part> in the file of the cockpits, cockpitfiles.js): a
// stick, a throttle, pedals, the levers of the S-foils, a ball that stays level. Each is a bone of the model, and every
// entry turns or slides it along one of its axes by one thing the craft does. Only drawing.
import * as THREE from 'three';

const AXES = { X: new THREE.Vector3(1, 0, 0), Y: new THREE.Vector3(0, 1, 0), Z: new THREE.Vector3(0, 0, 1) };
const DEG = Math.PI / 180;
const clamp = value => Math.min(1, Math.max(-1, value || 0));

// What a part can follow. The first three go from -1 to 1 and so does Bank (a full turn); the others from 0 to 1.
export const SOURCES = {
  Pitch: ({ ctl }) => clamp(ctl.pitch),
  Yaw: ({ ctl }) => clamp(ctl.yaw),
  Roll: ({ ctl }) => clamp(ctl.roll),
  Bank: ({ me }) => clamp(((me.view || me).roll || 0) / Math.PI),
  Throttle: ({ throttle }) => clamp(throttle),
  Boost: ({ boosting }) => (boosting ? 1 : 0),
  // open for a fight
  S_Foils: ({ ent }) => ((ent?.abilities || []).some(({ def, active }) => def.kind === 'SPOILER_LOCK' && active) ? 0 : 1)
};
const TWO_WAYS = new Set(['Pitch', 'Yaw', 'Roll', 'Bank']);
// A mouse mostly steers by a small part of a full turn, which would hardly be seen on a stick, so small turns show larger.
// In a VR headset the stick stays in the hand that holds it.
const STEERING = new Set(['Pitch', 'Yaw', 'Roll']);
const shown = value => Math.sign(value) * Math.sqrt(Math.abs(value));

// Where a bone is in the model, with those it hangs on.
function boneFrame(bones, index) {
  const frame = new THREE.Matrix4(),
    own = new THREE.Matrix4();
  for (let at = index, left = bones.length; bones[at]?.matrix && left-- > 0; at = bones[at].parent) {
    const [a, b, c, x, d, e, f, y, g, h, i, z] = bones[at].matrix;
    frame.premultiply(own.set(a, b, c, x, d, e, f, y, g, h, i, z, 0, 0, 0, 1));
  }
  return frame;
}

export class CockpitParts {
  // bones: those of the model; others: bones that hands use, which may have no movement of their own.
  constructor(rules, bones, others = []) {
    const byName = new Map(bones.map((bone, index) => [bone.name.toUpperCase(), index])),
      parts = new Map();
    for (const rule of [...rules, ...others]) {
      if (!byName.has(rule.bone)) {
        // (a line for every cockpit may be for a part this one has not)
        if (!rule.isShared) console.warn(`Cockpit: the model has no bone ${rule.bone}`);
        continue;
      }
      const index = byName.get(rule.bone);
      if (!parts.has(index)) parts.set(index, { group: new THREE.Group(), rest: boneFrame(bones, index), moves: [], pushed: 0 });
      if (rule.by) parts.get(index).moves.push({ ...rule, now: null });
    }
    this.parts = parts;
    this.byName = byName;
    for (const { group, rest } of parts.values()) {
      group.matrixAutoUpdate = false;
      group.matrix.copy(rest);
    }
  }

  // The part the mesh of this bone belongs to: { group, rest }, or undefined.
  of(bone) {
    return this.parts.get(bone);
  }

  named(bone) {
    return this.parts.get(this.byName.get(bone));
  }

  get groups() {
    return [...this.parts.values()].map(({ group }) => group);
  }

  move(shooter, dt) {
    for (const { group, rest, moves, pushed } of this.parts.values()) {
      group.matrix.copy(rest);
      // (a button goes in, away from the pilot)
      if (pushed) group.matrix.multiply(_step.makeTranslation(pushed, 0, 0));
      for (const move of moves) {
        const value = SOURCES[move.by](shooter),
          goal = STEERING.has(move.by) && !shooter.r?.headset ? shown(value) : value;
        // (a ball that is upside down comes round the short way)
        if (move.now === null) move.now = goal;
        else {
          let way = goal - move.now;
          if (move.by === 'Bank' && Math.abs(way) > 1) way -= 2 * Math.sign(way);
          move.now += way * (1 - Math.exp(-move.speed * dt));
          if (move.by === 'Bank' && Math.abs(move.now) > 1) move.now -= 2 * Math.sign(move.now);
        }
        const share = TWO_WAYS.has(move.by) ? (move.now + 1) / 2 : move.now,
          between = ([from, to]) => from + (to - from) * share,
          axis = AXES[move.axis];
        if (move.slide) group.matrix.multiply(_step.makeTranslation(..._at.copy(axis).multiplyScalar(between(move.slide)).toArray()));
        if (move.turn) group.matrix.multiply(_step.makeRotationAxis(axis, between(move.turn) * DEG));
      }
      group.matrixWorldNeedsUpdate = true;
    }
  }
}
const _step = new THREE.Matrix4(),
  _at = new THREE.Vector3();
