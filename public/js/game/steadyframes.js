// Steady frame pacing for the starfighter modes. A frame cap that is not a whole number of the screen's refreshes
// shows frames for uneven times: 60 a second on a 200 Hz screen shows them for 3, 3 and 4 refreshes in turn, and a
// turn in flight judders (the craft, the view and the crosshair all step unevenly). This measures the screen's
// refresh from the browser's frame callbacks (one a refresh) and caps at the whole share of it nearest the wanted rate
// (66.7 on 200 Hz, 72 on 144 Hz, 55 on 165 Hz, 60 on 60, 120 or 240 Hz). If the page cannot keep that pace (frames
// often run long), it steps down to the next share, which is still even.

const KEEP = 120, // refresh gaps kept to measure from
  EVERY = 30, // re-measure this often (frame callbacks)
  CHECK = 120, // drawn frames per pace check
  UNLIMITED = 60, // this many callbacks in a row closer together than any screen's refresh: there is no refresh to measure
  LATE = 0.12; // share of late frames that steps the pace down

export class SteadyFrames {
  constructor() {
    this.gaps = [];
    this.hz = 0;
    this.prev = undefined;
    this.calls = 0;
    this.extra = 0; // refreshes per frame added for a page that could not keep up
    this.drawn = 0;
    this.late = 0;
    this.lastDrawn = undefined;
    this.interval = 0;
    this.fast = 0;
    this.unlimited = false; // the page is called back with no refresh limit (the desktop app)
  }

  // Every frame callback, drawn or not.
  note(now) {
    if (this.prev !== undefined) {
      const g = now - this.prev;
      if (g > 2 && g < 40) {
        this.gaps.push(g);
        this.fast = 0;
        if (this.gaps.length > KEEP) this.gaps.shift();
      } else if (g <= 2 && ++this.fast >= UNLIMITED) this.unlimited = true;
    }
    this.prev = now;
    if (this.gaps.length >= EVERY && ++this.calls % EVERY === 0) {
      // (the lower quarter: a callback held up by a long frame counts two refreshes, never fewer than one)
      const s = [...this.gaps].sort((a, b) => a - b);
      this.hz = 1000 / s[s.length >> 2];
    }
  }

  // The cap to draw at for a wanted `cap`: the whole share of the refresh nearest it.
  cap(cap) {
    if (!(cap > 0) || !(this.hz > cap * 1.15)) return cap;
    const n = Math.max(1, Math.round(this.hz / cap)) + this.extra;
    return this.hz / n;
  }

  // Every drawn frame: counts the frames that came later than the pace allows.
  frameDrawn(now, cap) {
    if (this.lastDrawn !== undefined && cap > 0 && this.hz > 0) {
      const want = 1000 / cap,
        refresh = 1000 / this.hz;
      if (now - this.lastDrawn > want + refresh * 0.5) this.late++;
      if (++this.drawn >= CHECK) {
        if (this.late > CHECK * LATE && this.hz / (Math.max(1, Math.round(this.hz / cap)) + 1) >= 30) this.extra++;
        this.drawn = this.late = 0;
      }
    }
    this.lastDrawn = now;
  }
}
