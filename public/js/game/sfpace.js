// How a battle on its own thread (sfbattleworker.js) keeps to its page: the page tells it each frame that it is drawing
// the battle, whether the battle is paused, and how fast it runs. With no word for BEAT_MS (the tab is hidden, or the
// page is busy) it stops until the next, as a battle run on the page does.
export const BEAT_MS = 250;

// The page's clock of the battle, in milliseconds: it runs at the battle's speed while the thread may step.
export class BattleClock {
  constructor(now = () => performance.now()) {
    this.real = now;
    this.at = 0;
    this.from = now();
    this.rate = 0;
  }

  now() {
    return this.at + Math.min(BEAT_MS, Math.max(0, this.real() - this.from)) * this.rate;
  }

  // A frame of the page: the battle runs at `rate` from now (0: paused).
  frame(rate) {
    this.at = this.now();
    this.from = this.real();
    this.rate = rate;
  }
}
