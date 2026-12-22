// A plan seen from above on a script's screen (the element Plan, see modescreendata.js): rings, an area and pieces, each a
// unit's own outline in a colour. The player selects pieces by clicking or with a box, drags them, turns them with Q and E
// and nudges them with the arrow keys. The script keeps where they are; this file only shows it and reports what was done.
import { db } from '../gamedata.js';
import { buildModel, getModelData, preloadModels } from '../model.js';
import * as THREE from '../../vendor/three/build/three.module.js';

const DEGREES = Math.PI / 180;
const DRAG = 3;
const NUDGE = 25;
const TURN = 15;
const HIDDEN = /SHIELD|BLAST|DECAL|COLL|SHADOW|PROXY/i;
const OUTLINE_PIXELS = 220;
const ARROWS = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
const round = value => Math.round(value * 10) / 10;

// ---- the outline of a unit: its model flattened, bow up ----

const outlines = new Map();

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

function trianglesOf(type) {
  const triangles = [],
    corner = new THREE.Vector3();
  for (const member of membersOf(type)) {
    const data = getModelData(modelOf(member.type));
    if (!data) continue;
    const { root } = buildModel(data, { headless: true }),
      scale = member.type.num('Scale_Factor', 1);
    root.updateMatrixWorld(true);
    root.traverseVisible(node => {
      if (!node.isMesh || HIDDEN.test(node.name)) return;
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

async function outlineOf(name) {
  const type = db.type(name || '');
  if (!type) return null;
  await preloadModels([...new Set(membersOf(type).map(member => modelOf(member.type)).filter(Boolean))]);
  const triangles = trianglesOf(type);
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

function tint(outline, color) {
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

// ---- the plan ----

export class PlanView {
  constructor(canvas, report) {
    this.canvas = canvas;
    this.report = report;
    this.zoom = 1;
    this.plan = { pieces: [] };
    canvas.tabIndex = 0;
    canvas.onpointerdown = event => this.down(event);
    canvas.onpointermove = event => this.move(event);
    canvas.onpointerup = event => this.up(event);
    canvas.onpointercancel = () => this.stop();
    canvas.oncontextmenu = event => event.preventDefault();
    canvas.onkeydown = event => this.key(event);
    canvas.addEventListener(
      'wheel',
      event => {
        event.preventDefault();
        this.zoom = Math.max(0.6, Math.min(4, this.zoom * Math.exp(-event.deltaY * 0.001)));
        this.draw();
      },
      { passive: false }
    );
    this.resized = new ResizeObserver(() => this.draw());
    this.resized.observe(canvas);
  }

  show(plan) {
    this.plan = plan;
    if (!this.drag) this.offset = null;
    for (const { object } of plan.pieces) {
      if (!object || outlines.has(object)) continue;
      outlines.set(object, null);
      outlineOf(object)
        .then(outline => {
          outlines.set(object, outline);
          this.draw();
        })
        .catch(error => console.warn('Plan: ' + error.message));
    }
    this.draw();
  }

  scale() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    return { width, height, unit: (Math.min(width, height) / (2.36 * (this.plan.range || 1000))) * this.zoom };
  }
  at(event) {
    const box = this.canvas.getBoundingClientRect(),
      { width, height, unit } = this.scale();
    return { x: (event.clientX - box.left - width / 2) / unit, y: (height / 2 - event.clientY + box.top) / unit };
  }
  size(piece) {
    const outline = outlines.get(piece.object);
    return outline || { left: -20, top: -30, width: 40, height: 60 };
  }
  hit(place) {
    const { unit } = this.scale();
    return this.plan.pieces.findLast(piece => {
      const turn = piece.facing * DEGREES,
        x = place.x - piece.x,
        y = piece.y - place.y,
        across = x * Math.cos(turn) + y * Math.sin(turn),
        along = -x * Math.sin(turn) + y * Math.cos(turn),
        { left, top, width, height } = this.size(piece),
        spare = 5 / unit;
      return across >= left - spare && across <= left + width + spare && along >= top - spare && along <= top + height + spare;
    });
  }

  down(event) {
    if (event.button !== 0) return;
    this.canvas.focus();
    this.canvas.setPointerCapture(event.pointerId);
    const from = this.at(event),
      add = event.shiftKey || event.ctrlKey,
      piece = this.hit(from);
    this.offset = null;
    if (!piece) {
      this.drag = { from, to: from, add };
      return;
    }
    const alone = !piece.selected && !add,
      moving = new Set(alone ? [piece.value] : this.plan.pieces.filter(other => other.selected || other === piece).map(other => other.value));
    this.drag = { from, moving, press: event.clientX + event.clientY, piece, add };
    if (!piece.selected || add) this.report('click', piece.value, add);
    else this.drag.click = true;
  }
  move(event) {
    const { drag } = this;
    if (!drag) return;
    const to = this.at(event);
    if (drag.moving) {
      if (!drag.moved && Math.hypot(to.x - drag.from.x, to.y - drag.from.y) * this.scale().unit < DRAG) return;
      drag.moved = true;
      this.offset = { moving: drag.moving, x: to.x - drag.from.x, y: to.y - drag.from.y };
    } else drag.to = to;
    this.draw();
  }
  up() {
    const { drag } = this;
    this.drag = null;
    if (!drag) return;
    if (!drag.moving) this.report('area', ...[Math.min(drag.from.x, drag.to.x), Math.min(drag.from.y, drag.to.y), Math.max(drag.from.x, drag.to.x), Math.max(drag.from.y, drag.to.y)].map(round), drag.add);
    // the pieces stay where they were dropped until the script answers
    else if (drag.moved) this.report('move', round(this.offset.x), round(this.offset.y));
    else if (drag.click) this.report('click', drag.piece.value, false);
    this.draw();
  }
  stop() {
    this.drag = this.offset = null;
    this.draw();
  }
  key(event) {
    const step = ARROWS[event.key],
      by = event.shiftKey ? NUDGE * 4 : NUDGE;
    if (step) this.report('move', step[0] * by, step[1] * by);
    else if (event.code === 'KeyQ') this.report('turn', -TURN);
    else if (event.code === 'KeyE') this.report('turn', TURN);
    else return;
    event.preventDefault();
  }

  // One picture for each change.
  draw() {
    if (this.waiting || this.gone) return;
    this.waiting = requestAnimationFrame(() => {
      this.waiting = 0;
      this.paint();
    });
  }

  paint() {
    const { canvas, plan } = this,
      { width, height, unit } = this.scale(),
      sharp = Math.min(2, devicePixelRatio || 1),
      styles = getComputedStyle(canvas),
      color = name => styles.getPropertyValue(name).trim(),
      paint = canvas.getContext('2d');
    if (!width || !height) return;
    canvas.width = Math.round(width * sharp);
    canvas.height = Math.round(height * sharp);
    paint.setTransform(sharp, 0, 0, sharp, 0, 0);
    const middle = [width / 2, height / 2],
      ring = radius => {
        paint.beginPath();
        paint.arc(...middle, radius * unit, 0, Math.PI * 2);
        paint.stroke();
      };
    paint.lineWidth = 1;
    paint.strokeStyle = color('--soft-line');
    if (plan.grid > 0) for (let radius = plan.grid, rings = 0; radius < plan.range * 1.4 && rings < 50; radius += plan.grid, rings++) ring(radius);
    paint.beginPath();
    paint.moveTo(middle[0], 0);
    paint.lineTo(middle[0], height);
    paint.moveTo(0, middle[1]);
    paint.lineTo(width, middle[1]);
    paint.stroke();
    if (plan.range) {
      paint.setLineDash([8, 6]);
      paint.strokeStyle = color('--gold');
      ring(plan.range);
      paint.setLineDash([]);
    }
    paint.font = '12px ' + styles.fontFamily;
    paint.textAlign = 'center';
    paint.fillStyle = color('--dim');
    if (plan.top) paint.fillText(plan.top, middle[0], 16);
    // over the note, which takes more lines in a narrow window
    if (plan.bottom) paint.fillText(plan.bottom, middle[0], height - 12 - (canvas.parentElement?.lastElementChild.offsetHeight || 16));
    for (const piece of plan.pieces) this.paintPiece(paint, piece, middle, unit, color('--high'));
    this.paintBox(paint, middle, unit, color('--high'));
  }

  paintPiece(paint, piece, middle, unit, high) {
    const moved = this.offset?.moving.has(piece.value) ? this.offset : { x: 0, y: 0 },
      outline = outlines.get(piece.object),
      { left, top, width, height } = this.size(piece),
      x = middle[0] + (piece.x + moved.x) * unit,
      y = middle[1] - (piece.y + moved.y) * unit;
    paint.save();
    paint.translate(x, y);
    paint.rotate(piece.facing * DEGREES);
    const draw = (color, sideways, along) => {
      if (outline) paint.drawImage(tint(outline, color), left * unit + sideways, top * unit + along, width * unit, height * unit);
      else {
        paint.fillStyle = color;
        paint.fillRect(left * unit + sideways, top * unit + along, width * unit, height * unit);
      }
    };
    if (piece.selected) for (const [sideways, along] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) draw(high, sideways, along);
    draw(piece.color || '#cccccc', 0, 0);
    // which way it looks
    const bow = top * unit;
    paint.fillStyle = piece.selected ? high : '#e8f1fb';
    paint.beginPath();
    paint.moveTo(0, bow - 9);
    paint.lineTo(-3.5, bow - 3);
    paint.lineTo(3.5, bow - 3);
    paint.fill();
    paint.restore();
    if (!piece.selected || !piece.text) return;
    paint.fillStyle = high;
    paint.fillText(piece.text, x, y + (Math.max(width, height) / 2) * unit + 15);
  }

  paintBox(paint, middle, unit, high) {
    const { drag } = this;
    if (!drag || drag.moving) return;
    const { from, to } = drag;
    paint.strokeStyle = high;
    paint.setLineDash([4, 3]);
    paint.strokeRect(middle[0] + from.x * unit, middle[1] - from.y * unit, (to.x - from.x) * unit, (from.y - to.y) * unit);
    paint.setLineDash([]);
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.waiting);
    this.resized.disconnect();
  }
}
