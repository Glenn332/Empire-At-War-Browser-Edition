// The two controllers a player in a VR headset holds. At the table the right one points: its trigger selects and its
// buttons give orders, and the grips take hold of the table to move, turn and size it. In the seat of a fighter they are
// the controller of a pilot: they fill in a usual one, which goes the way of every other (see padinput.js), and while
// the right grip is held that hand steers like a flight stick.
import * as THREE from 'three';
import { BUTTON } from '../padlayouts.js';
import { HeadsetCockpit } from './headsetcockpit.js';
import { GRIP, HeadsetControllers, LINE_LENGTH, LOWER, STICK, TRIGGER, UPPER } from './headsetcontrollers.js';
import { captainMenu, craftMenu, fleetMenu, footMenu, gunnerMenu } from './headsetmenus.js';
import { hiddenInJump } from './sim.js';
import { pointedByShape } from './pointershape.js';
import { FIGHTER } from './spaceshooter.js';

const DRAWN_FROM = 0.03; // metres on the table a press moves before it draws a circle
const NEAR_LINE = Math.tan(THREE.MathUtils.degToRad(1.5)); // how far beside what it means a hand may point
const NEAR_HANGAR = Math.tan(THREE.MathUtils.degToRad(3));
const NEAR_HARDPOINT = Math.tan(THREE.MathUtils.degToRad(1));
const STICK_PUSHED = 0.6;
const OVER_SCREEN = 66; // the line is drawn after a page of a mod (headsetscreen.js)
const SHAPE_FROM = 100; // size on the screen a ship is taken to have, so the line is measured against its shape

const _to = new THREE.Vector3(),
  _end = new THREE.Vector3();
const _spot = {};

const isOwnForce = (unit, player) => unit.player === player && (unit.isSquad || unit.isMobile);

export class HeadsetHands extends HeadsetControllers {
  constructor(battle) {
    super(battle);
    this.found = [];
    this.cockpit = new HeadsetCockpit(this);
    this.pointed = this.hardpoint = this.ground = null;
  }

  get shooter() {
    return this.battle.game.spaceShooter;
  }

  begin(scene) {
    super.begin(scene);
    this.cockpit.begin(scene);
  }

  end() {
    this.cockpit.end();
    super.end();
    if (this.shooter) this.shooter.pad.lift = 0;
    this.pointed = this.hardpoint = this.ground = this.drawing = null;
  }

  get table() {
    if (this.battle.screen.page || !this.isFleet) return 'start';
    return this.battle.game.ui.placing ? 'placing' : 'units';
  }

  fillPad(post) {
    const { left, right, usual } = this;
    this.cockpit.use(post === 'fighter');
    // the button for the next enemy, held down, goes back to the table
    const isLong = !this.isShort(left, UPPER);
    this.hold(BUTTON.MENU, left.isHeld(UPPER) && isLong && ['fly', 'gun', 'foot'].includes(this.shooter?.state));
    if (post !== 'fighter' && post !== 'ship') this.steering = null;
    if (post === 'ship') return this.fillCaptain(isLong);
    if (post === 'foot') return this.fillFoot();
    if (post !== 'gun') this.hold(BUTTON.A, right.isHeld(LOWER));
    if (!post) {
      if (this.battle.screen.page) this.fillPage();
      return;
    }
    if (post === 'gun') {
      usual.axes.fill(0); // (a gunner aims with the hand)
      this.hold(BUTTON.RT, this.onBoard === null && right.isHeld(TRIGGER), right.pull(TRIGGER));
      this.battle.viewTurn += this.stepTurn();
      return;
    }
    if (this.hasStickButtons) usual.axes[2] = usual.axes[3] = 0;
    const isBusy = this.cockpit.isHolding(right),
      tilt = this.cockpit.stick ?? (isBusy ? null : this.tilt());
    if (isBusy || this.cockpit.stick) this.steering = null;
    if (tilt) {
      usual.axes[2] = tilt[0];
      usual.axes[3] = tilt[1] * (FIGHTER.CFG.invert ? -1 : 1); // (the front of the hand leads, whatever a stick does)
    }
    this.hold(BUTTON.RT, right.isHeld(TRIGGER), right.pull(TRIGGER));
    this.hold(BUTTON.Y, right.isHeld(UPPER));
    this.hold(BUTTON.LT, left.isHeld(TRIGGER), left.pull(TRIGGER));
    this.hold(BUTTON.B, this.isLeftClosed);
    this.hold(BUTTON.X, left.isHeld(LOWER));
    this.hold(BUTTON.L3, left.isHeld(STICK));
    this.hold(BUTTON.RB, left.isUp(UPPER) && !isLong);
  }

  // A page of a mod has the other buttons too, as those of a usual controller.
  fillPage() {
    const { left, right } = this;
    this.hold(BUTTON.B, right.isHeld(UPPER));
    this.hold(BUTTON.X, left.isHeld(LOWER));
    this.hold(BUTTON.Y, left.isHeld(UPPER));
  }

  // The buttons that are down in a fighter, for a mode with buttons of its own (flightkeys.js). Y counts when it is let
  // go, as held down it is the way back to the table.
  flightButtons() {
    const { left, right } = this,
      held = new Set();
    for (const [hand, button, name] of [
      [right, LOWER, 'A'],
      [right, UPPER, 'B'],
      [right, TRIGGER, 'Right_Trigger'],
      [left, LOWER, 'X'],
      [left, TRIGGER, 'Left_Trigger'],
      [left, STICK, 'Left_Stick']
    ])
      if (hand.isHeld(button)) held.add(name);
    if (this.isLeftClosed) held.add('Left_Grip');
    if (left.isUp(UPPER) && this.isShort(left, UPPER)) held.add('Y');
    if (this.hasStickButtons) {
      const [side, down] = right.stick;
      if (Math.max(Math.abs(side), Math.abs(down)) > STICK_PUSHED)
        held.add(Math.abs(side) > Math.abs(down) ? (side > 0 ? 'Stick_Right' : 'Stick_Left') : down > 0 ? 'Stick_Down' : 'Stick_Up');
    }
    return held;
  }

  // Whether the right stick is four buttons now, and does not steer.
  get hasStickButtons() {
    return !!this.shooter.layout?.hasHandStick && this.isLeftClosed;
  }

  // Whether the left hand is closed round nothing: with a part of the cockpit in it that is no button.
  get isLeftClosed() {
    return this.left.isHeld(GRIP) && !this.cockpit.isHolding(this.left);
  }

  // A captain steers with the left stick, or with the right hand while it is closed, and picks targets by pointing.
  fillCaptain(isLong) {
    const { left, right, usual } = this,
      tilt = this.tilt();
    usual.axes[2] = usual.axes[3] = 0;
    if (tilt) [usual.axes[0]] = tilt;
    this.shooter.pad.lift = tilt ? -tilt[1] : 0;
    this.hold(BUTTON.A, right.isHeld(LOWER)); // the guns all on the target
    this.hold(BUTTON.B, right.isHeld(UPPER)); // the helm turns the guns to it
    this.hold(BUTTON.LT, left.isHeld(TRIGGER), left.pull(TRIGGER)); // a volley
    this.hold(BUTTON.X, left.isHeld(LOWER)); // fire at will
    this.hold(BUTTON.RB, left.isUp(UPPER) && !isLong); // the next enemy
    this.hold(BUTTON.Y, left.isDown(GRIP)); // the fleet attacks
    this.hold(BUTTON.L3, left.isHeld(STICK)); // the fleet follows
    this.battle.viewTurn += this.stepTurn();
  }

  // On foot in a hangar, or aboard a ship to take it.
  fillFoot() {
    const { left, right, usual } = this;
    usual.axes[2] = usual.axes[3] = 0; // (the player turns in steps, and aims with the hand)
    this.hold(BUTTON.A, left.isHeld(LOWER) || right.isHeld(LOWER));
    this.hold(BUTTON.RT, this.onBoard === null && right.isHeld(TRIGGER), right.pull(TRIGGER));
    this.hold(BUTTON.LT, left.isHeld(TRIGGER), left.pull(TRIGGER));
    this.hold(BUTTON.LB, left.isHeld(GRIP));
    this.hold(BUTTON.L3, left.isHeld(STICK));
  }

  // Once the seat of the player is known: puts the controllers in the battle, and lets them command there.
  // post: where the player is, as the battle has it.
  place(head, post) {
    const { centre, seat } = this.battle;
    this.putHands();
    this.cockpit.show(post === 'fighter');
    this.pointed = this.hardpoint = this.ground = null;
    this.beam.renderOrder = 0;
    if (this.battle.screen.page && this.right.aim) return this.useScreen();
    if (post === 'fighter' || !this.right.aim) {
      this.drawing = this.onBoard = null;
      this.board.place(null);
      return;
    }
    this.board.place(this.left.grip, head, centre, seat, this.menu(post), this.others.boardSize);
    this.point(post);
    if (post === 'ship') this.commandShip();
    else if (post === 'gun') this.aimGuns();
    else if (post === 'foot') this.pressBoard();
    else this.command();
    this.board.draw();
    this.drawPointer(head);
  }

  // The right hand points at a page of a mod, its trigger presses and its stick is the wheel of the mouse.
  useScreen() {
    const { right } = this,
      { screen, seat } = this.battle;
    this.drawing = this.onBoard = null;
    this.board.place(null);
    this.drawLine();
    this.onBoard = null;
    const reach = screen.point(this.line);
    if (right.isDown(TRIGGER) && screen.press()) right.shake(0.4, 30);
    screen.wheel(right.stick[1]);
    this.showBeam(reach ?? LINE_LENGTH * seat.scale);
    this.beam.renderOrder = OVER_SCREEN;
  }

  // ---- pointing ----

  point(post) {
    const { line } = this;
    this.drawLine();
    if (this.onBoard !== null || post === 'foot') return; // (the board is in front of the table)
    this.pointed = this.unitOnLine();
    this.hardpoint = this.pointed && this.battle.game.ui.canAttack(this.pointed) ? this.hardpointOnLine(this.pointed) : null;
    const { start, direction } = line,
      reach = direction.z < 0 ? -start.z / direction.z : Infinity,
      { minX, minY, maxX, maxY } = this.battle.bounds,
      x = start.x + direction.x * reach,
      y = start.y + direction.y * reach;
    this.ground = !post && reach > 0 && x > minX && x < maxX && y > minY && y < maxY ? { x, y, reach } : null;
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
    if (post === 'foot') return footMenu(shooter);
    if (shooter?.state === 'deploy') return shooter.deployScreen?.runs ? null : craftMenu(shooter);
    return this.isFleet ? fleetMenu(game) : null;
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
    // (the trigger of a flight stick, pulled at nothing, starts the craft that is marked)
    if (!craft && shooter.flightStick.down.has('Fire')) return shooter.launch();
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
    const { pointed, hardpoint, ground, drawing, line } = this,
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
    this.showBeam(length, !!ui.armed);
  }
}
