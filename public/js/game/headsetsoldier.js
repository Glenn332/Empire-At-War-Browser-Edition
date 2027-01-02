// What the two controllers of a player in a VR headset do in a land battle of Battlefront. On foot the right one is the
// weapon and the left one walks. At the table the right one points at where to start. The board over the left hand has
// the soldiers, vehicles and heroes to start as, and in the field the abilities.
import * as THREE from 'three';
import { BUTTON } from '../padlayouts.js';
import { GRIP, HeadsetControllers, LINE_LENGTH, LOWER, STICK, TRIGGER, UPPER } from './headsetcontrollers.js';
import { deployMenu, soldierMenu } from './headsetmenus.js';

const NEAR_SPOT = Math.tan(THREE.MathUtils.degToRad(4)); // how far beside a place to start a hand may point

export class HeadsetSoldier extends HeadsetControllers {
  get shooter() {
    return this.battle.shooter;
  }

  // (the settings Menu opens are on the screen, which the player does not see)
  takenButtons(post) {
    return [...super.takenButtons(post), BUTTON.MENU];
  }

  fillPad(post) {
    const { left, right, usual } = this;
    this.hold(BUTTON.A, right.isHeld(LOWER));
    if (left.isUp(UPPER) && !this.isShort(left, UPPER)) this.board.isOpen = !this.board.isOpen;
    if (this.others.held[BUTTON.MENU] && !this.others.heldBefore[BUTTON.MENU]) this.board.isOpen = !this.board.isOpen;
    if (!post) return;
    usual.axes[2] = usual.axes[3] = 0; // (the player turns in steps, and aims with the hand)
    this.hold(BUTTON.B, right.isHeld(UPPER));
    this.hold(BUTTON.X, left.isHeld(LOWER));
    this.hold(BUTTON.RB, left.isUp(UPPER) && this.isShort(left, UPPER));
    this.hold(BUTTON.LB, left.isHeld(GRIP));
    this.hold(BUTTON.L3, left.isHeld(STICK));
    this.hold(BUTTON.LT, left.isHeld(TRIGGER), left.pull(TRIGGER));
    this.hold(BUTTON.RT, this.onBoard === null && right.isHeld(TRIGGER), right.pull(TRIGGER));
  }

  // Once the seat of the player is known.
  place(head, post) {
    const { centre, seat } = this.battle,
      { left, right, shooter } = this;
    this.putHands();
    this.onBoard = null;
    this.board.place(right.aim ? left.grip : null, head, centre, seat, this.menu(post), this.others.boardSize);
    if (!right.aim) return;
    if (post === 'foot' && shooter.rigLive) right.model.visible = false; // (the weapon is in that hand)
    this.drawLine();
    this.pressBoard();
    if (this.onBoard !== null) this.showBeam(this.onBoard);
    else if (!post) this.chooseSpot(shooter);
    this.board.draw();
  }

  menu(post) {
    const { shooter } = this;
    if (this.battle.game.over) return null;
    if (post === 'foot' || post === 'figure' || post === 'vehicle') return soldierMenu(shooter);
    return !post && this.isChoosing ? deployMenu(shooter) : null;
  }

  // Whether the player is before the deploy screen.
  get isChoosing() {
    return this.shooter.panel.style.display !== 'none';
  }

  // The trigger takes the place to start that is pointed at, and starts there when pulled again.
  chooseSpot(shooter) {
    this.showBeam(LINE_LENGTH * this.battle.seat.scale);
    if (!this.isChoosing || !this.right.isDown(TRIGGER)) return;
    let best = null,
      least = 1;
    for (const spot of shooter.spawnSpots()) {
      const beside = this.besideLine(this.battle.marks.placeOf(spot), 0, NEAR_SPOT);
      if (beside >= least) continue;
      least = beside;
      best = spot;
    }
    if (!best) return;
    this.right.shake(0.4, 30);
    if (best === shooter.from) shooter.deploy();
    else shooter.chooseSpot(best);
  }
}
