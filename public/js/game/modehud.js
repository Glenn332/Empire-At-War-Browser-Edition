// Draws what the Lua script of a mod put on the screen: texts, bars and marks on the battlefield or the galaxy map. The script only says
// what should be there and when it changes (HUD.Text, HUD.Bar, HUD.Marker in scriptdisplay.js), so a frame costs no Lua; the
// page moves the battlefield marks with the camera.
import * as THREE from '../../vendor/three/build/three.module.js';
import { unitById } from './battleids.js';
import { BattleScene } from './battlescene.js';
import { RUN_KINDS } from './keptruns.js';
import { RunView } from './runview.js';
import { SCENE_KINDS } from './scenedata.js';
import { valueName } from './scriptdisplay.js';
import { ownLine } from '../ownlabels.js';

const _point = new THREE.Vector3(),
  _spot = {};
const FILLED = '#ff8a3d',
  UNIT_BAR_BELOW = 31;
const shift = { left: '0', center: '-50%', right: '-100%' };

// How far a unit reaches to each side of its middle.
export const halfOf = ({ hitRadius, hitA, hitB }) => Math.max(hitRadius || 0, hitA || 0, hitB || 0);

// The player at this machine, as elements and screens name the one they are for.
export function viewerOf(game) {
  if (game.galactic) return String(game.me || '').toUpperCase();
  return game.landBattle ? game.me : (game.human?.id ?? game.world?.viewer?.id);
}

class ModeDisplay {
  constructor(game) {
    this.game = game;
    this.shown = new Map();
    // what a HUD of the mod reads (flighthud.js, groundhud.js): values by name, and the marks on the battlefield
    this.values = new Map();
    this.markers = [];
    this.scene = null; // what scripts change in the picture itself
    this.runs = null; // and the runs they record and show (keptruns.js)
    this.root = document.createElement('div');
    this.root.className = 'mode-hud';
    document.getElementById('hud').appendChild(this.root);
    // kept here: asking the page for it in a frame would lay the whole screen out again
    this.width = this.height = 0;
    this.sizes = new ResizeObserver(([{ contentRect }]) => {
      this.width = contentRect.width;
      this.height = contentRect.height;
    });
    this.sizes.observe(this.root);
  }

  show(elements) {
    this.values = new Map();
    this.markers = [];
    const wanted = new Set(),
      viewer = viewerOf(this.game);
    const partsOf = kinds => elements.filter(({ kind, player }) => kinds.includes(kind) && (player === undefined || player === viewer)),
      parts = partsOf(SCENE_KINDS),
      runs = partsOf(RUN_KINDS);
    if (parts.length || runs.length) this.scene ||= new BattleScene(this.game);
    this.scene?.show(parts);
    if (runs.length) this.runs ||= new RunView(this.scene);
    this.runs?.show(runs);
    for (const element of elements) {
      if (element.player !== undefined && element.player !== viewer) continue;
      if (SCENE_KINDS.includes(element.kind) || RUN_KINDS.includes(element.kind)) continue;
      if (element.kind === 'value') this.values.set(valueName(element.id), element.value ?? element.text);
      if (element.kind === 'value') continue;
      if (element.kind === 'marker') this.markers.push(element);
      const key = [element.owner, element.kind, element.id].join(':');
      wanted.add(key);
      let item = this.shown.get(key);
      if (!item) this.shown.set(key, (item = this.make(element.kind)));
      this.fill(item, element);
    }
    for (const [key, item] of this.shown)
      if (!wanted.has(key)) {
        item.node.remove();
        this.shown.delete(key);
      }
  }

  make(kind) {
    const node = document.createElement('div');
    node.className = 'mode-hud-' + kind;
    const level = kind === 'bar' ? node.appendChild(document.createElement('div')) : null;
    this.root.appendChild(node);
    if (kind !== 'unitbar') return { node, level, element: null };
    const parts = node.appendChild(document.createElement('div')),
      words = node.appendChild(document.createElement('span'));
    return { node, level: null, element: null, parts, words };
  }

  fill(item, element) {
    const { node, level } = item,
      style = node.style;
    item.element = element;
    if (element.kind === 'unitbar') return this.fillUnitBar(item, element);
    if (level) {
      level.style.transform = `scaleX(${element.value})`;
      level.style.backgroundColor = element.color || '';
      style.width = (element.width ?? 0.2) * 100 + '%';
    } else {
      const text = ownLine(element.text);
      if (item.text !== text) node.textContent = item.text = text;
      style.color = element.color || '';
      style.fontSize = element.size ? element.size + 'em' : '';
    }
    if (element.kind === 'marker') return;
    style.left = element.x * 100 + '%';
    style.top = element.y * 100 + '%';
    style.transform = `translateX(${shift[element.align || 'center']})`;
  }

  fillUnitBar({ parts, words }, { text, value, parts: count, color }) {
    const said = ownLine(text);
    if (words.textContent !== said) words.textContent = said;
    while (parts.children.length > count) parts.lastChild.remove();
    while (parts.children.length < count) parts.append(document.createElement('i'));
    [...parts.children].forEach((part, index) => {
      part.style.backgroundColor = index < value ? color || FILLED : '';
    });
  }

  // Under its ship, for those who see the ship.
  placeUnitBar(node, element) {
    const { ui } = this.game,
      unit = ui?.sees && unitById(this.game, element.unit),
      shown = !!unit && !unit.dead && ui.sees(unit);
    if (shown) ui.screenOf(unit, _spot);
    node.style.visibility = shown && !_spot.behind ? '' : 'hidden';
    if (shown && !_spot.behind) node.style.transform = `translate(${_spot.x}px, ${_spot.y + UNIT_BAR_BELOW}px) translateX(-50%)`;
  }

  // A mark on a unit goes along with it for as long as the player sees it, and stays where the script set it otherwise.
  placeOf({ unit, x, y, z }) {
    const { ui } = this.game,
      found = unit !== undefined && ui?.sees && unitById(this.game, unit);
    return found && !found.dead && ui.sees(found) ? { x: found.x, y: found.y, z: found.z || 0, half: halfOf(found) } : { x, y, z, half: 0 };
  }

  // A mod's HUD that draws these itself takes their place, and a scene has the screen to itself.
  makeRoom() {
    const { deployScreen, flightHud, scenes } = this.game.spaceShooter || {},
      hud = flightHud || this.game.shooter?.groundHud,
      away = part => !!scenes?.hasScreen || !!deployScreen?.isShown || !!hud?.replaces(part);
    this.root.classList.toggle('no-texts', away('Mode_Texts'));
    this.root.classList.toggle('no-markers', away('Mode_Markers'));
  }

  frame() {
    this.scene?.frame();
    this.runs?.frame(this.scene.clock);
    this.makeRoom();
    const camera = this.game.camera || this.game.renderer?.camera;
    if (!camera) return;
    const { width, height } = this;
    for (const { node, element } of this.shown.values()) {
      if (element.kind === 'unitbar') this.placeUnitBar(node, element);
      if (element.kind !== 'marker') continue;
      _point.copy(this.placeOf(element)).project(camera);
      const hidden = _point.z > 1 || Math.abs(_point.x) > 1.1 || Math.abs(_point.y) > 1.1;
      node.style.visibility = hidden ? 'hidden' : '';
      if (!hidden)
        node.style.transform = `translate(${((_point.x + 1) * width) / 2}px, ${((1 - _point.y) * height) / 2}px) translate(-50%, -50%)`;
    }
  }

  dispose() {
    this.runs?.dispose();
    this.scene?.dispose();
    this.sizes.disconnect();
    this.root.remove();
    this.shown.clear();
  }
}

export function showModeHud(game, elements) {
  (game.modeDisplay ||= new ModeDisplay(game)).show(elements);
}
