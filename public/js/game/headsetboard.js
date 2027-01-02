// The board a player in a VR headset has over the left hand, in place of the panels of the HUD: rows of pictures to point
// at with the right hand. What is on it comes from headsetmenus.js as sections, each { key, title, rows, items } with
// items { key, icon, label, corner, foot, share, isOff, isChosen, info, press }.
import * as THREE from 'three';
import { drawIcon, iconAtlas, iconCanvasRect } from '../icons.js';
import { headsetOption } from '../headsetsettings.js';
import { placeEye } from './headsetview.js';

const WIDTH = 720, // pixels
  HEIGHT = 1024;
const ACROSS = 0.36; // metres
const OVER_HAND = 0.07;
const COLUMNS = 6;
const EDGE = 18;
const TILE = (WIDTH - 2 * EDGE) / COLUMNS;
const TITLE = 40;
const INFO_LINE = 30;
const INFO_LINES = 2; // always that many, so the rows above them stay where they are
const REDRAW_AFTER = 120; // milliseconds
const IN_FRONT = 70;
const FONT = '"Segoe UI", sans-serif';
const COLORS = {
  ground: 'rgba(8, 14, 22, 0.86)',
  edge: '#3d6c8c',
  tile: 'rgba(40, 62, 84, 0.75)',
  pointed: '#7fe0ff',
  chosen: '#6be675',
  text: '#eaf4ff',
  dim: '#9fb4c8',
  bar: 'rgba(127, 224, 255, 0.4)',
  off: 'rgba(8, 12, 18, 0.66)'
};

const _eye = { position: new THREE.Vector3(), orientation: new THREE.Quaternion() },
  _from = new THREE.Vector3(),
  _along = new THREE.Vector3(),
  _back = new THREE.Matrix4();

// The words of a text on so many lines as fit, the last one cut short.
function inLines(context, text, width, most) {
  const lines = [''];
  for (const word of text.split(/\s+/)) {
    const longer = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (context.measureText(longer).width <= width || !lines.at(-1)) lines[lines.length - 1] = longer;
    else if (lines.length < most) lines.push(word);
    else {
      lines[most - 1] += ' …';
      break;
    }
  }
  return lines;
}

// Which part of its items a section shows, with the last tile of a row kept for going on when they are too many.
export function pageOf({ items, rows = 1 }, page = 0, columns = COLUMNS) {
  const room = rows * columns;
  if (items.length <= room) return { shown: items, page: 0, pages: 1 };
  const each = room - 1,
    pages = Math.ceil(items.length / each),
    at = page % pages;
  return { shown: items.slice(at * each, (at + 1) * each), page: at, pages };
}

export class HeadsetBoard {
  constructor() {
    this.pages = new Map(); // of each section
    this.sections = [];
    this.pointed = null; // the tile the right hand points at
    this.isOpen = true;
    this.tiles = [];
  }

  begin(scene) {
    this.scene = scene;
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    this.context = canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.anisotropy = 4;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, HEIGHT / WIDTH).translate(0, HEIGHT / WIDTH / 2, 0),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false })
    );
    this.mesh.renderOrder = IN_FRONT;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.drawnAt = -Infinity;
    this.drawn = '';
    scene.add(this.mesh);
  }

  end() {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.texture.dispose();
    this.pointed = null;
    this.tiles = [];
  }

  // Puts the board over a hand, turned to the eyes of the player. head: the middle of the head, in the battle.
  // size: how much larger it is, for one that stands further away than a hand.
  place(grip, head, centre, seat, menu, size = 1) {
    this.menu = menu;
    this.mesh.visible = this.isOpen && !!grip && !!menu?.sections.length;
    if (!this.mesh.visible) return;
    const { x, y, z } = grip.position;
    _eye.position.set(x, y + OVER_HAND, z);
    placeEye(_eye, centre, seat, this.mesh);
    this.mesh.quaternion.copy(head.quaternion);
    this.mesh.scale.setScalar(ACROSS * size * seat.scale * (headsetOption('panels') / 100));
    this.mesh.updateMatrixWorld();
  }

  // What of the board a line from the right hand meets: null beside it, or else how far along it is. The tile is kept.
  point({ start, direction }) {
    this.pointed = null;
    if (!this.mesh.visible) return null;
    _back.copy(this.mesh.matrixWorld).invert();
    _from.copy(start).applyMatrix4(_back);
    _along.copy(start).add(direction).applyMatrix4(_back).sub(_from);
    if (_along.z >= 0 || _from.z <= 0) return null;
    const reach = -_from.z / _along.z,
      x = (_from.x + _along.x * reach + 0.5) * WIDTH,
      y = HEIGHT - (_from.y + _along.y * reach) * WIDTH;
    if (x < 0 || x > WIDTH || y < this.top || y > HEIGHT) return null;
    this.pointed = this.tiles.find(tile => x >= tile.x && x < tile.x + TILE && y >= tile.y && y < tile.y + TILE) ?? null;
    return reach;
  }

  // Presses the tile that is pointed at; whether there was one that can be pressed.
  press(isMany) {
    const { pointed } = this;
    if (!pointed) return false;
    this.drawnAt = -Infinity;
    if (pointed.turns) this.pages.set(pointed.turns, pointed.page + 1);
    else pointed.item.press?.(isMany);
    return true;
  }

  draw() {
    const now = performance.now();
    if (!this.mesh.visible || now - this.drawnAt < REDRAW_AFTER) return;
    this.drawnAt = now;
    const { title, note, sections, info = '' } = this.menu,
      said = this.pointed?.item?.info || info;
    this.layOut(sections, said);
    const pointedKey = this.pointed?.key,
      drawn = JSON.stringify([
        title,
        note,
        said,
        pointedKey,
        this.headings,
        this.tiles.map(({ key, item }) => [
          key,
          item && [item.icon, item.label, item.corner, item.foot, item.share?.toFixed(2), item.isOff, item.isChosen]
        ])
      ]);
    if (drawn === this.drawn) return;
    this.drawn = drawn;
    const { context } = this;
    context.clearRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = COLORS.ground;
    context.strokeStyle = COLORS.edge;
    context.lineWidth = 3;
    context.beginPath();
    context.roundRect(2, this.top + 2, WIDTH - 4, HEIGHT - this.top - 4, 14);
    context.fill();
    context.stroke();
    context.textBaseline = 'middle';
    this.write(title, EDGE, this.top + 32, { size: 28, isBold: true, width: WIDTH * 0.6 });
    this.write(note, WIDTH - EDGE, this.top + 32, { size: 24, align: 'right', color: COLORS.dim, width: WIDTH * 0.45 });
    for (const { text, y } of this.headings) this.write(text, EDGE, y, { size: 22, color: COLORS.dim });
    for (const tile of this.tiles) this.drawTile(tile, tile.key === pointedKey);
    context.font = `23px ${FONT}`;
    this.infoLines.forEach((line, index) => this.write(line, EDGE, HEIGHT - 12 - INFO_LINE * (INFO_LINES - index - 0.5), { size: 23 }));
    this.texture.needsUpdate = true;
  }

  // The board stands on the hand, so it is laid out from below and is as high as it has to be.
  layOut(sections, info) {
    const { context } = this;
    context.font = `23px ${FONT}`;
    this.infoLines = inLines(context, info, WIDTH - 2 * EDGE, INFO_LINES);
    const pages = sections.map(section => pageOf(section, this.pages.get(section.key))),
      rowsOf = ({ shown, pages: count }) => Math.ceil((shown.length + (count > 1 ? 1 : 0)) / COLUMNS),
      height = 60 + pages.reduce((sum, page) => sum + TITLE + rowsOf(page) * TILE, 0) + INFO_LINE * INFO_LINES + 24;
    this.top = Math.max(0, HEIGHT - height);
    this.tiles = [];
    this.headings = [];
    let y = this.top + 60;
    sections.forEach((section, index) => {
      const { shown, page, pages: count } = pages[index];
      this.headings.push({ text: section.title, y: y + TITLE / 2 });
      y += TITLE;
      const tiles = shown.map(item => ({ key: `${section.key}:${item.key}`, item }));
      if (count > 1) tiles.push({ key: `${section.key}:more`, turns: section.key, page, item: { label: `${page + 1} / ${count}  ›` } });
      tiles.forEach((tile, at) =>
        this.tiles.push(Object.assign(tile, { x: EDGE + (at % COLUMNS) * TILE, y: y + Math.floor(at / COLUMNS) * TILE }))
      );
      y += rowsOf(pages[index]) * TILE;
    });
    if (this.pointed) this.pointed = this.tiles.find(({ key }) => key === this.pointed.key) ?? null;
  }

  write(text, x, y, { size, color = COLORS.text, align = 'left', isBold = false, width }) {
    const { context } = this;
    context.font = `${isBold ? 'bold ' : ''}${size}px ${FONT}`;
    context.textAlign = align;
    context.fillStyle = color;
    context.fillText(text, x, y, width);
  }

  drawTile({ x, y, item }, isPointed) {
    const { context } = this,
      size = TILE - 10,
      left = x + 5,
      top = y + 5,
      rect = item.icon && iconCanvasRect(item.icon),
      picture = rect && iconAtlas();
    context.fillStyle = COLORS.tile;
    context.fillRect(left, top, size, size);
    if (picture) {
      const scale = size / Math.max(rect.w, rect.h),
        wide = rect.w * scale,
        high = rect.h * scale;
      drawIcon(context, picture, rect.x, rect.y, rect.w, rect.h, left + (size - wide) / 2, top + (size - high) / 2, wide, high);
    } else {
      context.font = `19px ${FONT}`;
      const lines = inLines(context, item.label, size - 8, 4);
      lines.forEach((line, index) =>
        this.write(line, left + size / 2, top + size / 2 + (index - (lines.length - 1) / 2) * 21, {
          size: 19,
          align: 'center',
          width: size - 6
        })
      );
    }
    if (item.share > 0) {
      context.fillStyle = COLORS.bar;
      context.fillRect(left, top + size * (1 - item.share), size, size * item.share);
    }
    if (item.isOff) {
      context.fillStyle = COLORS.off;
      context.fillRect(left, top, size, size);
    }
    context.shadowColor = '#000';
    context.shadowBlur = 5;
    if (item.foot) this.write(item.foot, left + size - 5, top + size - 13, { size: 21, align: 'right', isBold: true });
    if (item.corner) this.write(item.corner, left + 6, top + 15, { size: 23, isBold: true, color: COLORS.chosen });
    context.shadowBlur = 0;
    if (!isPointed && !item.isChosen) return;
    context.strokeStyle = isPointed ? COLORS.pointed : COLORS.chosen;
    context.lineWidth = 4;
    context.strokeRect(left, top, size, size);
  }
}
