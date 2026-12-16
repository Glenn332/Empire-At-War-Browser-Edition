import { simSeed } from './simrandom.js';

// Campaign GameRandom calls and auto-resolve casualty selection share one sequence.
export class GalacticRandom {
  constructor(seed = simSeed()) {
    this.state = seed >>> 0;
  }

  next() {
    this.state = (Math.imul(this.state, 1103515245) + 3039) >>> 0;
    return (this.state >>> 10) & 32767;
  }

  // Reject out-of-range draws. A single candidate does not advance the sequence.
  index(count) {
    if (count <= 1) return 0;
    const maximum = Math.min(count - 1, 32766),
      mask = (1 << (32 - Math.clz32(maximum))) - 1;
    let index;
    do {
      index = this.next() & mask;
    } while (index > maximum);
    return index;
  }

  integer(first = 65535, second = 0) {
    const lower = Math.trunc(Math.min(first, second)),
      upper = Math.trunc(Math.max(first, second));
    return lower + this.index(upper - lower + 1);
  }

  float(first = 1, second = 0) {
    const lower = Math.fround(Math.min(first, second)),
      upper = Math.fround(Math.max(first, second)),
      fraction = Math.fround(this.next() / 32767);
    return Math.fround(lower + Math.fround(Math.fround(upper - lower) * fraction));
  }
}
