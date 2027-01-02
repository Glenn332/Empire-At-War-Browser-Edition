// The icons of the minimap as a list of numbers, so a helper thread can paint them. A big battle has thousands of turned
// fighter icons there, and painting them on the page held up two frames each time the map was drawn.

// of each icon: its picture (or -1 - its colour, for a plain square), its middle, half its size, its turn and its opacity
const NUMBERS = 7;

export class RadarIconList {
  constructor() {
    this.numbers = new Float64Array(NUMBERS * 256);
    this.pictures = [];
    this.colours = [];
    this.clear();
  }

  clear() {
    this.count = 0;
    this.pictures.length = this.colours.length = 0;
    this.lastPicture = this.lastColour = null;
    this.pictureAt = this.colourAt = 0;
  }

  put(source, x, y, halfWidth, halfHeight, angle, alpha) {
    const at = this.count++ * NUMBERS;
    if (at === this.numbers.length) {
      const before = this.numbers;
      this.numbers = new Float64Array(before.length * 2);
      this.numbers.set(before);
    }
    const { numbers } = this;
    numbers[at] = source;
    numbers[at + 1] = x;
    numbers[at + 2] = y;
    numbers[at + 3] = halfWidth;
    numbers[at + 4] = halfHeight;
    numbers[at + 5] = angle;
    numbers[at + 6] = alpha;
  }

  picture(picture, x, y, halfWidth, halfHeight, angle, alpha) {
    if (picture !== this.lastPicture) {
      this.lastPicture = picture;
      this.pictureAt = this.pictures.indexOf(picture);
      if (this.pictureAt < 0) this.pictureAt = this.pictures.push(picture) - 1;
    }
    this.put(this.pictureAt, x, y, halfWidth, halfHeight, angle, alpha);
  }

  // x and y: its top left corner
  square(colour, x, y, size, alpha) {
    if (colour !== this.lastColour) {
      this.lastColour = colour;
      this.colourAt = this.colours.indexOf(colour);
      if (this.colourAt < 0) this.colourAt = this.colours.push(colour) - 1;
    }
    this.put(-1 - this.colourAt, x, y, size, size, 0, alpha);
  }
}

// Paints a list in its order. The context must stand straight, and does again afterwards.
export function paintRadarIcons(context, { numbers, count, pictures, colours }) {
  let isTurned = false,
    colour = null,
    alpha = (context.globalAlpha = 1);
  for (let at = 0; at < count * NUMBERS; at += NUMBERS) {
    const source = numbers[at],
      x = numbers[at + 1],
      y = numbers[at + 2],
      halfWidth = numbers[at + 3],
      halfHeight = numbers[at + 4],
      angle = numbers[at + 5];
    if (numbers[at + 6] !== alpha) context.globalAlpha = alpha = numbers[at + 6];
    // (thousands of turned icons follow each other: it is only turned back when something straight comes)
    if (angle) {
      const cos = Math.cos(angle),
        sin = Math.sin(angle);
      context.setTransform(cos, sin, -sin, cos, x, y);
      context.drawImage(pictures[source], -halfWidth, -halfHeight, halfWidth * 2, halfHeight * 2);
      isTurned = true;
      continue;
    }
    if (isTurned) context.setTransform(1, 0, 0, 1, 0, 0);
    isTurned = false;
    if (source >= 0) context.drawImage(pictures[source], x - halfWidth, y - halfHeight, halfWidth * 2, halfHeight * 2);
    else {
      if (colour !== colours[-1 - source]) context.fillStyle = colour = colours[-1 - source];
      context.fillRect(x, y, halfWidth, halfHeight);
    }
  }
  if (isTurned) context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
}

// The helper thread, one for all maps of the page. Without one (an older browser, the tools) the page paints itself.
class RadarIconThread {
  constructor() {
    this.sent = new WeakMap(); // the number the thread knows a picture by
    this.pictureCount = 0;
    this.waiting = new Map();
    this.asked = 0;
    this.worker = new Worker(new URL('./radariconworker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data: { id, image } }) => {
      const done = this.waiting.get(id);
      this.waiting.delete(id);
      done(image);
    };
    this.worker.onerror = event => {
      console.warn('minimap thread', event.message);
      this.isBroken = true;
      this.worker.terminate();
      for (const done of this.waiting.values()) done(null);
      this.waiting.clear();
    };
  }

  // done: gets the painted icons as an ImageBitmap, or null when the thread has failed.
  paint(list, width, height, done) {
    const added = [],
      transfer = [];
    const pictures = list.pictures.map(picture => {
      let number = this.sent.get(picture);
      if (number === undefined) {
        this.sent.set(picture, (number = this.pictureCount++));
        const copy = new OffscreenCanvas(picture.width, picture.height);
        copy.getContext('2d').drawImage(picture, 0, 0);
        const image = copy.transferToImageBitmap();
        added.push([number, image]);
        transfer.push(image);
      }
      return number;
    });
    const id = ++this.asked,
      numbers = list.numbers.slice(0, list.count * NUMBERS);
    transfer.push(numbers.buffer);
    this.waiting.set(id, done);
    this.worker.postMessage({ id, width, height, added, numbers, count: list.count, pictures, colours: list.colours }, transfer);
  }
}

let thread;
export function radarIconThread() {
  if (thread === undefined) {
    try {
      thread = typeof Worker === 'function' && typeof OffscreenCanvas === 'function' && typeof document !== 'undefined' ? new RadarIconThread() : null;
    } catch {
      thread = null;
    }
  }
  return thread?.isBroken ? null : thread;
}
