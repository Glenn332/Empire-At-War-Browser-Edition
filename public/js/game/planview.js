// A plan seen from above on a script's screen (the element Plan, see modescreendata.js): rings, an area and pieces, each a
// unit's own outline in a colour. The player selects pieces by clicking or with a box, drags them, turns them with Q and E
// and nudges them with the arrow keys. In a window these keys work wherever the player clicked last (modescreens.js). The
// script keeps where they are; this file only shows it and reports what was done.
import { db } from '../gamedata.js';
import { outlineOf, tint } from './unitoutline.js';

const DEGREES = Math.PI / 180;
const DRAG = 3;
const NUDGE = 25;
const TURN = 15;
const ARROWS = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
const EVERYWHERE = 1e9;
const BOX_FILL = 0.08;
const round = value => Math.round(value * 10) / 10;
const outlines = new Map();

// ---- the plan ----

export class PlanView {
  constructor(canvas, report, tell) {
    this.canvas = canvas;
    this.report = report;
    this.tell = tell;
    this.loading = new Set();
    this.ready = false;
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
      this.loading.add(object);
      outlineOf(db.type(object))
        .then(outline => outlines.set(object, outline))
        .catch(error => console.warn('Plan: ' + error.message))
        .finally(() => {
          this.loading.delete(object);
          this.begin();
        });
    }
    this.begin();
  }
  // The first picture waits for the outlines. Those of pieces that join later show up when they are there.
  begin() {
    if (this.gone) return;
    if (!this.ready && !this.loading.size) {
      this.ready = true;
      this.tell('ready');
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
  // whether the key was one of the plan's
  key(event) {
    if (event.ctrlKey || event.metaKey) {
      if (event.code !== 'KeyA') return false;
      this.report('area', -EVERYWHERE, -EVERYWHERE, EVERYWHERE, EVERYWHERE, false);
      event.preventDefault();
      return true;
    }
    const step = ARROWS[event.key],
      by = event.shiftKey ? NUDGE * 4 : NUDGE;
    if (step) this.report('move', step[0] * by, step[1] * by);
    else if (event.code === 'KeyQ') this.report('turn', -TURN);
    else if (event.code === 'KeyE') this.report('turn', TURN);
    else return false;
    event.preventDefault();
    return true;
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
    if (!this.ready) return;
    for (const piece of plan.pieces) this.paintPiece(paint, piece, middle, unit, color('--high'), this.isPicked(piece));
    this.paintBox(paint, middle, unit, color('--high'));
  }

  // While the player draws a box, what it would select.
  isPicked(piece) {
    const { drag } = this;
    if (!drag || drag.moving) return piece.selected;
    const { from, to, add } = drag,
      inside = (value, one, other) => value >= Math.min(one, other) && value <= Math.max(one, other);
    return (add && piece.selected) || (inside(piece.x, from.x, to.x) && inside(piece.y, from.y, to.y));
  }

  paintPiece(paint, piece, middle, unit, high, picked) {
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
    if (picked) for (const [sideways, along] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) draw(high, sideways, along);
    draw(piece.color || '#cccccc', 0, 0);
    // which way it looks
    const bow = top * unit;
    paint.fillStyle = picked ? high : '#e8f1fb';
    paint.beginPath();
    paint.moveTo(0, bow - 9);
    paint.lineTo(-3.5, bow - 3);
    paint.lineTo(3.5, bow - 3);
    paint.fill();
    paint.restore();
    if (!picked || !piece.text) return;
    paint.fillStyle = high;
    paint.fillText(piece.text, x, y + (Math.max(width, height) / 2) * unit + 15);
  }

  paintBox(paint, middle, unit, high) {
    const { drag } = this;
    if (!drag || drag.moving) return;
    const { from, to } = drag,
      box = [middle[0] + from.x * unit, middle[1] - from.y * unit, (to.x - from.x) * unit, (from.y - to.y) * unit];
    paint.fillStyle = paint.strokeStyle = high;
    paint.globalAlpha = BOX_FILL;
    paint.fillRect(...box);
    paint.globalAlpha = 1;
    paint.setLineDash([4, 3]);
    paint.strokeRect(...box);
    paint.setLineDash([]);
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.waiting);
    this.resized.disconnect();
  }
}
