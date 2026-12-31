// Changing between the two battles of a Planetary Battlefront on screen. The battle that was not shown was not drawn
// either, so its canvas still holds an old view: the battle being left stays on screen, its last picture standing
// still, until the other one has drawn itself anew.

const LONGEST = 1000; // ms after which it is shown in any case

export const COVER_CSS = `
.orbit-frame.held { visibility: visible; pointer-events: none; }
.orbit-frame.held.waiting, .orbit-frame.waiting { visibility: hidden; }
`;

export class SwitchCover {
  // frame: the space battle's frame, lying over the land battle; menus(): what of the space battle's own page must not
  // show over its last picture
  constructor(frame, menus) {
    this.frame = frame;
    this.menus = menus;
    this.waitsFor = null;
    this.finishing = null;
  }

  // Up to the space battle: its frame stays out of sight until it is drawn.
  toSpace() {
    this.end();
    this.start('space', 'waiting');
  }

  // Down to the land battle: the space battle's last picture stays in sight until the land battle is drawn.
  toLand() {
    const never = this.waitsFor === 'space';
    this.end();
    if (never) return;
    this.hidden = this.menus().filter(Boolean);
    for (const menu of this.hidden) menu.style.visibility = 'hidden';
    this.start('land', 'held');
  }

  start(battle, look) {
    this.waitsFor = battle;
    this.frame.classList.add(look);
    this.timer = setTimeout(() => this.end(), LONGEST);
  }

  // The pictures of the battle waited for are passed over until `isReady`, which is asked at each of them.
  holdUntil(isReady) {
    if (this.waitsFor) this.isReady = isReady;
  }

  // A battle has drawn a picture. finished(): given when the picture is not finished yet (WebGPU, another
  // thread), a promise kept once it is on the canvas; until then the canvas still holds the old view.
  drawn(battle, finished = null) {
    if (battle !== this.waitsFor || this.finishing || (this.isReady && !this.isReady())) return;
    if (!finished) return this.end();
    const picture = (this.finishing = {});
    finished().then(() => {
      if (this.finishing === picture) this.end();
    });
  }

  end() {
    clearTimeout(this.timer);
    this.waitsFor = null;
    this.isReady = null;
    this.finishing = null;
    this.frame.classList.remove('held', 'waiting');
    for (const menu of this.hidden || []) menu.style.visibility = '';
    this.hidden = null;
  }
}
