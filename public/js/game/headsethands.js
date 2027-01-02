// The two controllers a player in a VR headset holds. At the table the right one points: its trigger selects and its
// buttons give orders, and the grips take hold of the table to move, turn and size it. In the seat of a fighter they are
// the controller of a pilot: they fill in a usual one, which goes the way of every other (see padinput.js), and while
// the right grip is held that hand steers like a flight stick.
import * as THREE from 'three';
import { BUTTON, BUTTON_COUNT } from '../padlayouts.js';
import { HeadsetBoard } from './headsetboard.js';
import { captainMenu, craftMenu, fleetMenu, gunnerMenu } from './headsetmenus.js';
import { dragTable, overTable, placeEye, placeOnTable, tiltOf } from './headsetview.js';
import { hiddenInJump } from './sim.js';
import { PointerLine, pointedByShape } from './pointershape.js';
import { FIGHTER } from './spaceshooter.js';

// the buttons of a VR controller (the xr-standard layout): X and Y are the left hand's A and B
const TRIGGER = 0,
  GRIP = 1,
  STICK = 3,
  LOWER = 4,
  UPPER = 5;
const PULLED = 0.5;
const TWICE_WITHIN = 350; // milliseconds between two presses that belong together
const HELD_AFTER = 600; // milliseconds a button is down before it counts as held
const STICK_OVER = 0.7;
const STICK_BACK = 0.3;
const VIEW_STEP = THREE.MathUtils.degToRad(30);
const DRAWN_FROM = 0.03; // metres on the table a press moves before it draws a circle
const NEAR_LINE = Math.tan(THREE.MathUtils.degToRad(1.5)); // how far beside what it means a hand may point
const NEAR_HANGAR = Math.tan(THREE.MathUtils.degToRad(3));
const NEAR_HARDPOINT = Math.tan(THREE.MathUtils.degToRad(1));
const SHAPE_FROM = 100; // size on the screen a ship is taken to have, so the line is measured against its shape
const LINE_WIDTH = 0.0025; // metres
const LINE_LENGTH = 2.5;
const COLORS = { hand: 0x66727f, top: 0x9fb4c8, line: 0x7fe0ff, aiming: 0xffd76a };

const _to = new THREE.Vector3(),
  _end = new THREE.Vector3(),
  _ahead = new THREE.Vector3();
const _spot = {};

const isOwnForce = (unit, player) => unit.player === player && (unit.isSquad || unit.isMobile);

// Both controllers a hand can hold, in metres: a handle, and a head that shows where it points.
function controllerModel() {
  const model = new THREE.Group(),
    handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.017, 0.1, 12), new THREE.MeshBasicMaterial({ color: COLORS.hand })),
    top = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.014, 20), new THREE.MeshBasicMaterial({ color: COLORS.top }));
  handle.rotation.x = Math.PI / 2;
  top.position.set(0, 0.012, -0.05);
  model.add(handle, top);
  return model;
}

class Hand {
  constructor() {
    this.model = controllerModel();
    this.ray = new THREE.Object3D(); // where it points from and to, in the battle
    this.turn = new THREE.Quaternion();
    this.grip = null; // its pose in the room
    this.source = null;
    this.held = [];
    this.was = [];
    this.pressedAt = [];
    this.stick = [0, 0];
  }

  read(source, frame, room) {
    this.source = source;
    this.was = this.held;
    const buttons = source?.gamepad?.buttons ?? [],
      axes = source?.gamepad?.axes ?? [];
    this.held = Array.from(buttons, ({ pressed, value }) => pressed || value > PULLED);
    this.held.forEach((isHeld, button) => {
      if (isHeld && !this.was[button]) this.pressedAt[button] = performance.now();
    });
    // (the stick comes after the axes of a touchpad; a controller with only a touchpad has that as its stick)
    this.stick = axes.length >= 4 ? [axes[2], axes[3]] : [axes[0] ?? 0, axes[1] ?? 0];
    this.aim = source ? frame.getPose(source.targetRaySpace, room)?.transform : null;
    this.grip = (source?.gripSpace && frame.getPose(source.gripSpace, room)?.transform) || this.aim;
  }

  isHeld(button) {
    return !!this.held[button];
  }

  isDown(button) {
    return !!this.held[button] && !this.was[button];
  }

  isUp(button) {
    return !this.held[button] && !!this.was[button];
  }

  pull(button) {
    return this.source?.gamepad?.buttons[button]?.value ?? 0;
  }

  // strength: from 0 to 1, for so many milliseconds.
  shake(strength, duration) {
    const pad = this.source?.gamepad,
      motor = pad?.hapticActuators?.[0];
    if (motor?.pulse) motor.pulse(strength, duration)?.catch?.(() => {});
    else
      pad?.vibrationActuator
        ?.playEffect?.('dual-rumble', { duration, strongMagnitude: strength, weakMagnitude: strength })
        ?.catch?.(() => {});
  }
}

export class HeadsetHands {
  constructor(battle) {
    this.battle = battle;
    this.left = new Hand();
    this.right = new Hand();
    this.both = [this.left, this.right];
    this.pointed = this.hardpoint = this.ground = null;
    this.line = new PointerLine();
    this.board = new HeadsetBoard();
    this.found = [];
    this.pad = null; // both as a usual controller, or null without any
    this.usual = {
      id: 'VR controllers',
      mapping: 'standard',
      isInHands: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: BUTTON_COUNT }, () => ({ pressed: false, value: 0 })),
      vibrationActuator: {
        playEffect: async (_, { duration = 0, strongMagnitude = 0, weakMagnitude = 0 }) => {
          for (const hand of this.both) hand.shake(Math.max(strongMagnitude, weakMagnitude), duration);
        }
      }
    };
  }

  get shooter() {
    return this.battle.game.spaceShooter;
  }

  begin(scene) {
    this.scene = scene;
    this.beam = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5),
      new THREE.MeshBasicMaterial({ color: COLORS.line, transparent: true, opacity: 0.7, depthWrite: false })
    );
    this.parts = [this.left.model, this.right.model, this.beam];
    this.board.begin(scene);
    for (const part of this.parts) {
      part.visible = false;
      part.traverse(piece => (piece.frustumCulled = false));
      scene.add(part);
    }
  }

  end() {
    this.board.end();
    for (const part of this.parts) {
      this.scene.remove(part);
      part.traverse(({ geometry, material }) => {
        geometry?.dispose();
        material?.dispose();
      });
    }
    if (this.shooter) this.shooter.pad.lift = 0;
    this.pad = this.pointed = this.hardpoint = this.ground = null;
    this.drawing = this.grabbed = this.steering = this.lastPress = null;
    this.left = new Hand();
    this.right = new Hand();
    this.both = [this.left, this.right];
  }

  // Before a frame of the battle: what the hands do. A controller that is the only one points and shoots.
  read(frame, room) {
    const sources = [...this.battle.session.inputSources].filter(
        ({ gamepad, targetRayMode }) => gamepad && targetRayMode === 'tracked-pointer'
      ),
      right = sources.find(({ handedness }) => handedness === 'right') ?? (sources.length === 1 ? sources[0] : undefined);
    this.right.read(right, frame, room);
    this.left.read(
      sources.find(source => source !== right && source.handedness === 'left'),
      frame,
      room
    );
    this.pad = sources.length ? this.usual : null;
    if (this.pad) this.fillPad(this.battle.post);
  }

  fillPad(post) {
    const { left, right, usual } = this;
    for (const button of usual.buttons) Object.assign(button, { pressed: false, value: 0 });
    const press = (button, isPressed, value = isPressed ? 1 : 0) => Object.assign(usual.buttons[button], { pressed: isPressed, value });
    usual.axes = [...left.stick, ...right.stick];
    if (right.isDown(STICK)) this.battle.isCentred = false;
    // the button for the next enemy, held down, goes back to the table
    const isLong = performance.now() - left.pressedAt[UPPER] > HELD_AFTER;
    press(BUTTON.MENU, left.isHeld(UPPER) && isLong && ['fly', 'gun'].includes(this.shooter?.state));
    if (post === 'ship') return this.fillCaptain(press, isLong);
    if (post !== 'gun') press(BUTTON.A, right.isHeld(LOWER));
    if (post !== 'fighter') {
      this.steering = null;
      if (!post) return;
      usual.axes.fill(0); // (a gunner aims with the hand)
      press(BUTTON.RT, this.onBoard === null && right.isHeld(TRIGGER), right.pull(TRIGGER));
      return this.turnView();
    }
    const tilt = this.tilt();
    if (tilt) {
      usual.axes[2] = tilt[0];
      usual.axes[3] = tilt[1] * (FIGHTER.CFG.invert ? -1 : 1); // (the front of the hand leads, whatever a stick does)
    }
    press(BUTTON.RT, right.isHeld(TRIGGER), right.pull(TRIGGER));
    press(BUTTON.Y, right.isHeld(UPPER));
    press(BUTTON.LT, left.isHeld(TRIGGER), left.pull(TRIGGER));
    press(BUTTON.B, left.isHeld(GRIP));
    press(BUTTON.X, left.isHeld(LOWER));
    press(BUTTON.L3, left.isHeld(STICK));
    press(BUTTON.RB, left.isUp(UPPER) && !isLong);
  }

  // A captain steers with the left stick, or with the right hand while it is closed, and picks targets by pointing.
  fillCaptain(press, isLong) {
    const { left, right, usual } = this,
      tilt = this.tilt();
    usual.axes[2] = usual.axes[3] = 0;
    if (tilt) [usual.axes[0]] = tilt;
    this.shooter.pad.lift = tilt ? -tilt[1] : 0;
    press(BUTTON.A, right.isHeld(LOWER)); // the guns all on the target
    press(BUTTON.B, right.isHeld(UPPER)); // the helm turns the guns to it
    press(BUTTON.LT, left.isHeld(TRIGGER), left.pull(TRIGGER)); // a volley
    press(BUTTON.X, left.isHeld(LOWER)); // fire at will
    press(BUTTON.RB, left.isUp(UPPER) && !isLong); // the next enemy
    press(BUTTON.Y, left.isDown(GRIP)); // the fleet attacks
    press(BUTTON.L3, left.isHeld(STICK)); // the fleet follows
    this.turnView();
  }

  // The right stick turns the seat of a captain or gunner a step at a time, which is easier on the stomach.
  turnView() {
    const [side] = this.right.stick;
    if (Math.abs(side) < STICK_BACK) this.isTurned = false;
    else if (!this.isTurned && Math.abs(side) > STICK_OVER) {
      this.isTurned = true;
      this.battle.viewTurn -= Math.sign(side) * VIEW_STEP;
    }
  }

  // How the closed right hand is turned, or null with it open.
  tilt() {
    const { right, battle } = this;
    if (!right.isHeld(GRIP) || !right.grip) return (this.steering = null);
    this.steering ??= new THREE.Quaternion().copy(right.grip.orientation);
    return tiltOf(this.steering, right.grip.orientation, battle.centre);
  }

  // Before the table is placed: the hands that hold it take it along.
  dragTable() {
    const { table, centre, nearest, farthest, view } = this.battle,
      holding = this.both.filter(hand => hand.grip && hand.isHeld(GRIP)),
      places = holding.map(({ grip }) => overTable(grip.position, centre));
    if (!holding.length) {
      this.grabbed = null;
      return;
    }
    if (this.grabbed?.hands.length !== holding.length || this.grabbed.hands.some((hand, index) => hand !== holding[index]))
      this.grabbed = { hands: holding, places: places.map(place => placeOnTable(table, place)) };
    dragTable(table, places, this.grabbed.places, nearest, farthest);
    const { minX, minY, maxX, maxY } = view.rig.bounds;
    table.x = THREE.MathUtils.clamp(table.x, minX, maxX);
    table.y = THREE.MathUtils.clamp(table.y, minY, maxY);
  }

  // Once the seat of the player is known: puts the controllers in the battle, and lets them command there.
  // post: where the player is, as the battle has it.
  place(head, post) {
    const { centre, seat } = this.battle;
    for (const hand of this.both) {
      hand.model.visible = !!hand.grip;
      if (!hand.grip) continue;
      placeEye(hand.grip, centre, seat, hand.model);
      hand.model.scale.setScalar(seat.scale);
      if (hand.aim) placeEye(hand.aim, centre, seat, hand.ray);
    }
    this.beam.visible = false;
    this.pointed = this.hardpoint = this.ground = null;
    if (post === 'fighter' || !this.right.aim) {
      this.drawing = this.onBoard = null;
      this.board.place(null);
      return;
    }
    this.board.place(this.left.grip, head, centre, seat, this.menu(post));
    this.point(post);
    if (post === 'ship') this.commandShip();
    else if (post === 'gun') this.aimGuns();
    else this.command();
    this.board.draw();
    this.drawPointer(head);
  }

  // ---- pointing ----

  point(post) {
    const { line, right } = this;
    line.start.copy(right.ray.position);
    line.direction.copy(_ahead.set(0, 0, -1).applyQuaternion(right.ray.quaternion));
    this.onBoard = this.board.point(line);
    if (this.onBoard !== null) return; // (the board is in front of the table)
    this.pointed = this.unitOnLine();
    this.hardpoint = this.pointed && this.battle.game.ui.canAttack(this.pointed) ? this.hardpointOnLine(this.pointed) : null;
    const { start, direction } = line,
      reach = direction.z < 0 ? -start.z / direction.z : Infinity,
      { minX, minY, maxX, maxY } = this.battle.view.rig.bounds,
      x = start.x + direction.x * reach,
      y = start.y + direction.y * reach;
    this.ground = !post && reach > 0 && x > minX && x < maxX && y > minY && y < maxY ? { x, y, reach } : null;
  }

  // How far beside the line a place is, as a share of what is allowed there; Infinity behind the hand.
  besideLine({ x, y, z = 0 }, size, allowed) {
    const { start, direction } = this.line;
    _to.set(x, y, z).sub(start);
    const along = _to.dot(direction);
    if (along <= 0) return Infinity;
    return Math.sqrt(Math.max(0, _to.lengthSq() - along * along)) / Math.max(size, along * allowed);
  }

  unitOnLine() {
    const { ui, world } = this.battle.game;
    let best = null,
      least = 1;
    for (const unit of world.selectablesInto(this.found)) {
      if (unit.dead || (unit.isPad && !ui.canSelect(unit)) || unit.scriptHidden || hiddenInJump(unit) || !ui.sees(unit)) continue;
      let beside = Infinity;
      if (unit.isSquad)
        for (const craft of unit.fighters) beside = Math.min(beside, craft.dead ? Infinity : this.besideLine(craft, 0, NEAR_LINE));
      else {
        beside = this.besideLine(unit, unit.visualRadius, NEAR_LINE);
        // (a long ship is not as wide as the circle round it; near its middle the circle of the hand will do)
        if (beside <= 1 && pointedByShape(unit, SHAPE_FROM) && this.line.distanceTo(world, unit) === Infinity)
          beside = this.besideLine(unit, 0, NEAR_LINE);
      }
      if (beside >= least) continue;
      least = beside;
      best = unit;
    }
    return best;
  }

  hardpointOnLine(unit) {
    if (unit.isSquad || !unit.hpDriven) return null;
    let best = null,
      least = 1;
    for (const hardpoint of unit.hardpoints) {
      if (!hardpoint.alive || !hardpoint.targetable || !hardpoint.destroyable) continue;
      hardpoint.worldPos(_spot);
      const beside = this.besideLine(_spot, 0, NEAR_HARDPOINT);
      if (beside >= least) continue;
      least = beside;
      best = hardpoint;
    }
    return best;
  }

  // ---- commands ----

  // Whether the same press came just before.
  isSecond(what) {
    const now = performance.now(),
      isIt = this.lastPress?.what === what && now - this.lastPress.at < TWICE_WITHIN;
    this.lastPress = isIt ? null : { what, at: now };
    return isIt;
  }

  command() {
    const { shooter } = this,
      { game } = this.battle;
    if (game.over || game.paused || game.controlsLocked) return;
    if (this.boardKeys(game.ui)) return;
    if (this.onBoard !== null) {
      this.pressBoard();
      if (!this.drawing && !game.ui.placing?.press) return;
    }
    if (shooter?.state === 'deploy') return this.chooseCraft(shooter);
    if (this.isFleet) this.commandFleet(game.ui);
  }

  pressBoard() {
    if (this.right.isDown(TRIGGER) && this.board.press(this.left.isHeld(TRIGGER))) this.right.shake(0.4, 30);
  }

  // The trigger puts the guns of the ship on the enemy, or the part of it, the hand points at.
  commandShip() {
    const { shooter, right, pointed, hardpoint } = this;
    if (this.onBoard !== null) return this.pressBoard();
    if (!right.isDown(TRIGGER) || !pointed || !this.battle.game.ui.canAttack(pointed)) return;
    shooter.setTarget(pointed.isSquad ? pointed.fighters.find(craft => !craft.dead) : pointed);
    if (hardpoint) shooter.sub = pointed.hardpoints.indexOf(hardpoint);
    right.shake(0.4, 30);
  }

  // The guns of a seat fire where the hand points.
  aimGuns() {
    const { start, direction } = this.line,
      { x, y, z } = start;
    this.shooter.gun.sight = { x, y, z, fx: direction.x, fy: direction.y, fz: direction.z };
    if (this.onBoard !== null) this.pressBoard();
  }

  // What the buttons do wherever the right hand points, also at the board. Whether that is all for now.
  boardKeys(ui) {
    const { left, right, board, isFleet } = this;
    if (left.isUp(UPPER)) {
      // (before a flight a long press is the way back out of the craft)
      const isShort = this.isShort(left, UPPER);
      if (isFleet && isShort) ui.useAbility();
      else if (isFleet || isShort) board.isOpen = !board.isOpen;
    }
    if (!isFleet || !ui.placing || !right.isDown(UPPER)) return false;
    ui.cancelPlacing();
    return true;
  }

  // Whether the player commands the units on the table.
  get isFleet() {
    return !this.shooter || this.shooter.state === 'command';
  }

  // What the board over the left hand offers now.
  menu(post) {
    const { game } = this.battle,
      { shooter } = this;
    if (game.over || game.controlsLocked) return null;
    if (post === 'ship') return captainMenu(shooter);
    if (post === 'gun') return gunnerMenu(shooter);
    if (shooter?.state === 'deploy') return shooter.deployScreen?.runs ? null : craftMenu(shooter);
    return this.isFleet ? fleetMenu(game) : null;
  }

  isShort(hand, button) {
    return performance.now() - hand.pressedAt[button] <= HELD_AFTER;
  }

  // Whether the hand went far enough over the table from where a button was pressed for it to be a line.
  isDrawn(from, to) {
    return Math.hypot(to.x - from.x, to.y - from.y) > DRAWN_FROM * this.battle.table.scale;
  }

  // In Battlefront the trigger picks the fighter to fly, or the hangar to start from, and flies it when pulled again.
  chooseCraft(shooter) {
    if (!this.right.isDown(TRIGGER)) return;
    const { pointed } = this,
      isHome = pointed?.isStation && pointed.player.team === this.battle.game.human.team,
      isMeant = craft =>
        craft.isHangar ? isHome || (pointed && craft.H.ship === pointed) || this.besideLine(craft, 0, NEAR_HANGAR) <= 1 : craft === pointed,
      craft = shooter.cands.find(isMeant);
    if (!craft) return;
    this.right.shake(0.4, 30);
    if (craft === shooter.pick) shooter.launch();
    else shooter.choose(craft, false);
  }

  commandFleet(ui) {
    const { left, right, pointed, hardpoint, ground } = this;
    if (ui.placing) return this.callIn(ui);
    this.select(ui);
    const order = { hit: pointed, hardpoint, ground: ground && { x: ground.x, y: ground.y } };
    for (const button of [LOWER, UPPER])
      if (right.isDown(button)) {
        if (ui.armed) ui.arm(null);
        else ui.orderAt(order, { attackMove: button === UPPER, fast: button === LOWER && this.isSecond('order') });
      }
    if (left.isDown(LOWER)) ui.selectAll();
    if (left.isDown(STICK)) ui.stop();
    this.showOrder(ui);
  }

  // The units chosen on the board come where the trigger is let go, and face along the line drawn with it held.
  callIn(ui) {
    const { right, ground } = this,
      { placing } = ui;
    if (right.isDown(TRIGGER) && ground) placing.press = { x: ground.x, y: ground.y };
    if (right.isDown(LOWER) || (right.isUp(TRIGGER) && placing.press)) {
      ui.finishPlacing(ui.mouse.x, ui.mouse.y);
      if (ui.placing) ui.placing.press = null;
      right.shake(0.5, 40);
    }
  }

  // The trigger selects what is pointed at, all of its kind when pulled twice, and drawn over the table all in a circle.
  // With the left trigger held they join the selection.
  select(ui) {
    const { left, right, pointed, ground } = this,
      { player } = ui,
      isAdding = left.isHeld(TRIGGER);
    if (right.isDown(TRIGGER)) {
      if (ui.armed?.startsWith('ability:')) {
        if (ui.abilityOn(ui.armed.slice(8), pointed, () => ground && { x: ground.x, y: ground.y })) ui.arm(null);
        return;
      }
      this.drawing = { from: ground, pointed, radius: 0 };
    }
    const { drawing } = this;
    if (!drawing) return;
    if (drawing.from && ground) {
      const radius = Math.hypot(ground.x - drawing.from.x, ground.y - drawing.from.y);
      if (drawing.radius || this.isDrawn(drawing.from, ground)) drawing.radius = radius;
    }
    if (right.isHeld(TRIGGER)) return;
    this.drawing = null;
    const { world } = ui;
    if (drawing.radius) {
      const { from, radius } = drawing,
        isInside = ({ x, y }) => Math.hypot(x - from.x, y - from.y) <= radius;
      ui.select(
        [...world.selectables()].filter(
          unit => isOwnForce(unit, player) && ui.canSelect(unit) && (unit.isSquad ? unit.fighters.some(isInside) : isInside(unit))
        ),
        isAdding
      );
    } else {
      const unit = drawing.pointed && !drawing.pointed.dead ? drawing.pointed : null,
        isAll = unit?.player === player && this.isSecond(unit.type);
      if (isAll)
        ui.select(
          [...world.selectables()].filter(other => other.player === player && other.type === unit.type && ui.canSelect(other)),
          isAdding
        );
      else if (!unit || ui.canSelect(unit)) ui.select(unit ? [unit] : [], isAdding);
    }
    right.shake(0.3, 25);
  }

  // The marks the screen has for an order are drawn on the table.
  showOrder(ui) {
    const ping = ui.pings.at(-1);
    if (!ping) return;
    ui.pings.length = 0;
    this.battle.marks.ordered(ping, 0.05 * this.battle.table.scale);
    this.right.shake(0.5, 40);
  }

  // ---- what the player sees of it ----

  drawPointer(head) {
    const { beam, right, pointed, hardpoint, ground, drawing, line } = this,
      { marks, seat, game } = this.battle,
      { ui } = game;
    let length = LINE_LENGTH * seat.scale;
    if (ground) length = Math.min(length, ground.reach);
    if (this.onBoard !== null) length = this.onBoard;
    if (pointed) {
      const lead = pointed.isSquad ? (pointed.fighters.find(craft => !craft.dead) ?? pointed) : pointed,
        kind = ui.canAttack(pointed) ? 'foe' : pointed.player === ui.player ? 'own' : 'other';
      _end.set(lead.x, lead.y, lead.z || 0);
      length = Math.min(length, Math.max(0, _to.copy(_end).sub(line.start).dot(line.direction)));
      marks.show(kind, _end, head, pointed.isSquad ? 0 : pointed.visualRadius * 2);
      if (hardpoint) {
        hardpoint.worldPos(_spot);
        marks.show('hardpoint', _end.set(_spot.x, _spot.y, _spot.z), head);
      }
    }
    if (drawing?.radius) marks.drawCircle(drawing.from, drawing.radius);
    beam.visible = true;
    beam.position.copy(right.ray.position);
    beam.quaternion.copy(right.ray.quaternion);
    beam.scale.set(LINE_WIDTH * seat.scale, LINE_WIDTH * seat.scale, Math.max(length, 1e-3));
    beam.material.color.set(ui.armed ? COLORS.aiming : COLORS.line);
  }
}
