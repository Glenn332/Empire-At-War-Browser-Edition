// "Right mouse button scrolling" in battles: a right drag moves the camera the way the mouse goes, as a middle drag does.
// The drag starts once the mouse has gone this share of the screen's width or height; a shorter one is still an order.
const START_SHARE = 0.02;

export class RightButtonScroll {
  constructor() {
    this.start = null;
    this.on = false;
  }

  press(x, y, screenWidth, screenHeight) {
    this.start = { x, y, screenWidth, screenHeight };
    this.last = { x, y };
    this.on = false;
  }

  // Gives how far the mouse went since the last call, or null while no drag runs.
  move(x, y) {
    if (!this.start) return null;
    if (!this.on) {
      const { start } = this,
        gone = Math.max(Math.abs(x - start.x) / start.screenWidth, Math.abs(y - start.y) / start.screenHeight);
      if (gone <= START_SHARE) return null;
      this.on = true;
      this.last = { x, y };
      return { x: 0, y: 0 };
    }
    const moved = { x: x - this.last.x, y: y - this.last.y };
    this.last = { x, y };
    return moved;
  }

  stop() {
    this.start = null;
    this.on = false;
  }
}
