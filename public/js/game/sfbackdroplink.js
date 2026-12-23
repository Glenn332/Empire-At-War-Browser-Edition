// Works out the battle beyond a Fleet Battle's own (sfbackdrop.js) on a thread of its own (sfbackdropworker.js), so the page
// only copies each frame's glows, bolts and smoke into its batches. A frame shows what was asked for the frame before it, at
// the battle time that frame was expected to have, seen through a view a fifth wider than the camera's: what turns into view
// in a frame is already there. Until its first answer, or where there are no threads, the page works it out itself.
const WIDE = 1.2;

export class SfBackdropLink {
  // `backdrop`: the page's SfBackdrop, with its batches; `laid` and `tints` as it was made with.
  constructor(backdrop, laid, tints) {
    this.backdrop = backdrop;
    this.ready = null;
    this.asked = false;
    this.back = null;
    this.planes = new Float32Array(16);
    if (typeof Worker === 'undefined') return;
    try {
      this.worker = new Worker(new URL('./sfbackdropworker.js', import.meta.url), { type: 'module' });
    } catch {
      return;
    }
    this.worker.onmessage = e => {
      this.ready = e.data;
      this.asked = false;
    };
    this.worker.onerror = () => this.stop();
    const { glows, bolts, smoke } = backdrop;
    this.worker.postMessage({ k: 'init', laid, tints, max: { glows: glows.max, bolts: bolts.max, smoke: smoke.max } });
  }

  // Shows the latest answer, and asks for the next frame's: at battle time `next`, from `eye` looking along `look`, through
  // `camera`'s view. Returns false when the page has to work this frame out itself (no answer yet).
  frame(t, next, eye, look, camera, view, viewMatrix) {
    if (!this.worker) return false;
    const shown = this.show();
    if (!this.asked) {
      // (the view a fifth wider each way: the projection's x and y scale a fifth smaller)
      const m = viewMatrix.copy(camera.projectionMatrix);
      m.elements[0] /= WIDE;
      m.elements[5] /= WIDE;
      const sides = view.setFromProjectionMatrix(m.multiply(camera.matrixWorldInverse)).planes,
        P = this.planes;
      for (let i = 0; i < 4; i++) {
        P[i * 4] = sides[i].normal.x;
        P[i * 4 + 1] = sides[i].normal.y;
        P[i * 4 + 2] = sides[i].normal.z;
        P[i * 4 + 3] = sides[i].constant;
      }
      const back = this.back,
        list = [];
      if (back) for (const part of Object.values(back)) for (const a of Object.values(part)) if (a && a.buffer) list.push(a.buffer);
      this.worker.postMessage({ k: 'frame', t: next, eye: [eye.x, eye.y, eye.z], look: [look.x, look.y, look.z], sides: Array.from(P), back }, list);
      this.back = null;
      this.asked = true;
    }
    return shown;
  }

  // The latest answer into the page's batches (the arrays go back with the next question).
  show() {
    const r = this.ready;
    if (!r) return !!this.shownOnce;
    this.ready = null;
    const { glows, bolts, smoke } = this.backdrop;
    copySprites(glows, r.glows);
    copySprites(smoke, r.smoke);
    bolts.begin();
    const n = (bolts.count = Math.min(r.bolts.count, bolts.max));
    bolts.a.set(r.bolts.a.subarray(0, n * 4));
    bolts.b.set(r.bolts.b.subarray(0, n * 4));
    bolts.c.set(r.bolts.c.subarray(0, n * 3));
    bolts.end();
    this.backdrop.booms = r.booms;
    this.back = { glows: { center: r.glows.center, color: r.glows.color }, bolts: { a: r.bolts.a, b: r.bolts.b, c: r.bolts.c }, smoke: { center: r.smoke.center, color: r.smoke.color } };
    this.shownOnce = true;
    return true;
  }

  stop() {
    this.worker?.terminate();
    this.worker = null;
  }
}

function copySprites(batch, part) {
  batch.begin();
  const n = (batch.count = Math.min(part.count, batch.max));
  batch.center.set(part.center.subarray(0, n * 4));
  batch.color.set(part.color.subarray(0, n * 4));
  batch.end();
}
