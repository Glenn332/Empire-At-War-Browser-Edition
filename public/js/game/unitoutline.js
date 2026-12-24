// The outline of a unit seen from above, bow up: its model flattened into a picture. For the plan on a script's screen
// (planview.js) and the shield sides of a ship (shieldsideview.js).
import { db } from '../gamedata.js';
import { buildModel, getModelData, preloadModels } from '../model.js';
import * as THREE from '../../vendor/three/build/three.module.js';

const HIDDEN = /SHIELD|BLAST|DECAL|COLL|SHADOW|PROXY/i;
const OUTLINE_PIXELS = 220;

const modelOf = type => type?.str('Space_Model_Name') || type?.str('Land_Model_Name');

// A squadron or company shows its members where they fly.
function membersOf(type) {
  const names = type?.list('Squadron_Units') || [];
  if (!names.length) return [{ type, x: 0, y: 0 }];
  const offsets = type.tuples('Squadron_Offsets');
  return names.map((name, index) => {
    const [x, y] = (offsets[index] || []).map(Number);
    return { type: db.type(name), x: x || 0, y: y || (offsets.length ? 0 : index * 30) };
  });
}

function trianglesOf(type, hidden) {
  const triangles = [],
    corner = new THREE.Vector3();
  for (const member of membersOf(type)) {
    const data = getModelData(modelOf(member.type));
    if (!data) continue;
    const { root } = buildModel(data, { headless: true }),
      scale = member.type.num('Scale_Factor', 1);
    root.updateMatrixWorld(true);
    root.traverseVisible(node => {
      if (!node.isMesh || hidden.test(node.name)) return;
      const { position } = node.geometry.attributes,
        { index } = node.geometry,
        count = index ? index.count : position.count;
      for (let at = 0; at + 2 < count; at += 3) {
        const triangle = [];
        for (let side = 0; side < 3; side++) {
          corner.fromBufferAttribute(position, index ? index.getX(at + side) : at + side).applyMatrix4(node.matrixWorld);
          // the model's bow is at -Y and its port side at +X; members stand along X, ahead of each other
          triangle.push(-corner.x * scale - member.y, corner.y * scale - member.x);
        }
        triangles.push(triangle);
      }
    });
  }
  return triangles;
}

// The outline as a white picture with its place around the middle of the unit, or null without a model. `hidden` names the
// parts of the model to leave out.
export async function outlineOf(type, hidden = HIDDEN) {
  if (!type) return null;
  await preloadModels([
    ...new Set(
      membersOf(type)
        .map(member => modelOf(member.type))
        .filter(Boolean)
    )
  ]);
  const triangles = trianglesOf(type, hidden);
  if (!triangles.length) return null;
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [ax, ay, bx, by, cx, cy] of triangles) {
    left = Math.min(left, ax, bx, cx);
    right = Math.max(right, ax, bx, cx);
    top = Math.min(top, ay, by, cy);
    bottom = Math.max(bottom, ay, by, cy);
  }
  const width = Math.max(1, right - left),
    height = Math.max(1, bottom - top),
    scale = Math.min(4, OUTLINE_PIXELS / Math.max(width, height)),
    shape = document.createElement('canvas');
  shape.width = Math.ceil(width * scale) + 2;
  shape.height = Math.ceil(height * scale) + 2;
  const paint = shape.getContext('2d');
  paint.setTransform(scale, 0, 0, scale, 1 - left * scale, 1 - top * scale);
  paint.fillStyle = paint.strokeStyle = '#fff';
  paint.lineWidth = 1 / scale;
  for (const [ax, ay, bx, by, cx, cy] of triangles) {
    paint.beginPath();
    paint.moveTo(ax, ay);
    paint.lineTo(bx, by);
    paint.lineTo(cx, cy);
    paint.closePath();
    paint.fill();
    paint.stroke();
  }
  return { shape, left, top, width, height, tinted: new Map() };
}

// The same picture in a colour.
export function tint(outline, color) {
  let picture = outline.tinted.get(color);
  if (!picture) {
    picture = document.createElement('canvas');
    picture.width = outline.shape.width;
    picture.height = outline.shape.height;
    const paint = picture.getContext('2d');
    paint.drawImage(outline.shape, 0, 0);
    paint.globalCompositeOperation = 'source-in';
    paint.fillStyle = color;
    paint.fillRect(0, 0, picture.width, picture.height);
    outline.tinted.set(color, picture);
  }
  return picture;
}
