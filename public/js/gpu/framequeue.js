// Keep the GPU queue bounded without blocking simulation or the page's animation loop.
export class FrameQueue {
  constructor(limit = 2) {
    this.limit = limit;
    this.pending = 0;
  }

  available() {
    return this.pending < this.limit;
  }

  submitted(queue) {
    this.pending++;
    let done;
    try {
      done = queue.onSubmittedWorkDone();
    } catch {
      this.pending--;
      return;
    }
    Promise.resolve(done).catch(() => {}).finally(() => this.pending--);
  }
}
