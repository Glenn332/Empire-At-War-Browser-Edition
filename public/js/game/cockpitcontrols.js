// The stick, the throttle and the buttons of a cockpit that the hands of a player in a VR headset can use: <Control> in the
// file of the cockpits (cockpitfiles.js). This knows where they are and what a hand near them does; headsetcockpit.js
// brings the hands. All places are in the model of the cockpit, in metres, with x ahead, y to the left and z up.
import * as THREE from 'three';

const LEAN = Math.tan(THREE.MathUtils.degToRad(15)); // how far a stick goes over for a full turn
const LEAST_LEAN = 0.05; // metres, for a short one
const BESIDE = 0.008; // how far beside a button a finger still presses it
const FACE = 0.002; // a button counts as pressed this far in, and as let go this far out
const THROUGH = 0.06; // a finger deeper than this is not pressing any more
const NEAR = 0.07;
const LABEL = { points: 96, edge: 26, font: '600 64px "Segoe UI", Arial, sans-serif', text: '#ffe6a8', back: 'rgba(12, 11, 8, 0.86)', frame: '#8f7930' };
const COLORS = { usual: 0xd8d8d8, near: 0xffffff, pressed: 0x7fe0ff };

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const _box = new THREE.Box3(),
  _matrix = new THREE.Matrix4();

// A plate with a word on it, turned to the eye.
function makeLabel(text, height) {
  const canvas = document.createElement('canvas'),
    measure = canvas.getContext('2d');
  measure.font = LABEL.font;
  canvas.width = Math.ceil(measure.measureText(text).width) + 2 * LABEL.edge;
  canvas.height = LABEL.points;
  const context = canvas.getContext('2d');
  context.fillStyle = LABEL.back;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = LABEL.frame;
  context.lineWidth = 4;
  context.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
  Object.assign(context, { font: LABEL.font, fillStyle: LABEL.text, textAlign: 'center', textBaseline: 'middle' });
  context.fillText(text, canvas.width / 2, canvas.height / 2 + 3);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 4;
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry((height * canvas.width) / canvas.height, height),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, fog: false, toneMapped: false })
  );
  plate.frustumCulled = false;
  plate.renderOrder = 13;
  plate.visible = false;
  return plate;
}

// Where a part is at rest, from the points of its meshes.
function boxOf({ group, rest }) {
  const box = new THREE.Box3();
  for (const { geometry } of group.children) {
    if (!geometry) continue;
    geometry.computeBoundingBox();
    box.union(_box.copy(geometry.boundingBox).applyMatrix4(rest));
  }
  return box;
}

export class CockpitControls {
  constructor(rules, parts, group) {
    this.list = [];
    for (const rule of rules) {
      const part = parts.named(rule.bone);
      if (!part) continue;
      const box = boxOf(part);
      if (box.isEmpty()) continue;
      const control = { ...rule, part, box, middle: box.getCenter(new THREE.Vector3()), pivot: new THREE.Vector3().setFromMatrixPosition(part.rest), finger: null, before: new Map(), label: null };
      if (rule.label) {
        control.label = makeLabel(rule.label, rule.labelSize);
        control.label.position.copy(control.middle).add(new THREE.Vector3(...rule.labelAt));
        // (the eye is where the model begins; a plate is read from its front, with up staying up)
        control.label.quaternion.setFromRotationMatrix(_matrix.lookAt(new THREE.Vector3(), control.label.position, new THREE.Vector3(0, 0, 1)));
        group.add(control.label);
      }
      this.list.push(control);
    }
  }

  get buttons() {
    return this.list.filter(({ use }) => use === 'Button');
  }

  showLabels(isShown) {
    for (const { label } of this.list) if (label) label.visible = isShown;
  }

  // What a hand that closes here takes hold of: { control, from }, or null.
  grab(palm) {
    let best = null,
      least = Infinity;
    for (const control of this.list) {
      if (control.use === 'Button') continue;
      const away = control.box.distanceToPoint(palm);
      if (away > control.reach || away >= least) continue;
      least = away;
      best = control;
    }
    return best && { control: best, from: palm.clone() };
  }

  // How far a stick is over, as [side, down] from -1 to 1, by how far the hand went from where it took hold of it.
  lean({ control: { pivot }, from }, palm) {
    const full = Math.max(LEAST_LEAN, from.distanceTo(pivot) * LEAN);
    return [clamp((from.y - palm.y) / full, -1, 1), clamp((palm.x - from.x) / full, -1, 1)];
  }

  // A finger at each button: presses and lets go. fingers: [hand, place] of each hand that holds nothing.
  press(fingers, pressed, released) {
    for (const control of this.buttons) {
      const { box, before, part, depth } = control;
      let isNear = false;
      for (const hand of before.keys()) if (!fingers.some(([other]) => other === hand)) before.delete(hand);
      for (const [hand, at] of fingers) {
        const isOver = at.y > box.min.y - BESIDE && at.y < box.max.y + BESIDE && at.z > box.min.z - BESIDE && at.z < box.max.z + BESIDE,
          into = isOver ? at.x - box.min.x : -Infinity,
          was = before.get(hand) ?? Infinity;
        before.set(hand, into);
        if (into > -NEAR && into < THROUGH) isNear = true;
        // (from the front only, not by a hand that comes from behind or passes along the panel)
        if (!control.finger && into > FACE && into < THROUGH && was <= FACE && was > -Infinity) {
          control.finger = hand;
          pressed(control, hand);
        }
        if (control.finger === hand) {
          if (into < -FACE || into > THROUGH) this.letGo(control, released);
          else part.pushed = clamp(into, 0, depth);
        }
      }
      if (control.finger && !fingers.some(([hand]) => hand === control.finger)) this.letGo(control, released);
      control.label?.material.color.set(control.finger ? COLORS.pressed : isNear ? COLORS.near : COLORS.usual);
    }
  }

  letGo(control, released) {
    control.finger = null;
    control.part.pushed = 0;
    released(control);
  }

  // How far a finger is from the nearest button.
  distanceToButton(at) {
    return Math.min(Infinity, ...this.buttons.map(({ box }) => box.distanceToPoint(at)));
  }

  // (the plates go with the group they are in)
  close() {
    for (const { label } of this.list) label?.material.map.dispose();
  }
}
