// The button of a screen with Frame = "Order": it shows while one of the units it is for is selected. After a click the
// next click picks a target, which goes to the script with the units selected. Escape or a right click calls it off.
import { battleIdOf } from './battleids.js';

export class OrderButton {
  constructor(game, root) {
    this.game = game;
    this.armed = false;
    this.node = document.createElement('button');
    this.node.type = 'button';
    this.node.className = 'order-button';
    this.node.hidden = true;
    this.node.onclick = () => this.arm(!this.armed);
    root.append(this.node);
    this.pressed = event => this.aim(event);
    this.keyed = event => {
      if (!this.armed || event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      event.preventDefault();
      this.arm(false);
    };
    window.addEventListener('pointerdown', this.pressed, true);
    window.addEventListener('keydown', this.keyed, true);
  }

  show(order, report) {
    this.order = order;
    this.report = report;
  }

  arm(on) {
    if (this.armed === on) return;
    this.armed = on;
    document.body.classList.toggle('picking-target', on);
  }

  // The units of the order that are selected, each with its row.
  chosen() {
    const { game, order } = this,
      { selection = [], player } = game.ui || {};
    if (game.over || !selection.length) return [];
    const rows = new Map(order.units.map(row => [row.id, row]));
    return selection.filter(unit => !unit.dead && unit.player === player).flatMap(unit => rows.get(battleIdOf(game, unit)) || []);
  }

  aim(event) {
    if (!this.armed || event.target === this.node) return;
    event.stopPropagation();
    event.preventDefault();
    const target = event.button === 0 ? this.game.ui.pick(event.clientX, event.clientY) : null,
      units = this.chosen();
    this.arm(false);
    if (target && units.length) this.report(this.order.target, battleIdOf(this.game, target), units.map(row => row.id).join(','));
  }

  label(units) {
    if (this.armed) return this.order.prompt;
    const count = units.reduce((sum, row) => sum + row.count, 0),
      wait = Math.ceil(Math.min(...units.map(row => row.ready)) - this.game.world.time);
    return this.order.text + (count > 0 ? ` (${count})` : '') + (wait > 0 ? ` · ${wait} s` : '');
  }

  frame() {
    const units = this.chosen();
    if (!units.length) this.arm(false);
    this.node.hidden = !units.length;
    if (!units.length) return;
    const text = this.label(units);
    if (this.node.textContent !== text) this.node.textContent = text;
  }

  remove() {
    this.arm(false);
    window.removeEventListener('pointerdown', this.pressed, true);
    window.removeEventListener('keydown', this.keyed, true);
    this.node.remove();
  }
}
