// Sample complete render passes without waiting for the GPU on the animation thread.
export class GpuTiming {
  constructor(device) {
    this.device = device;
    this.enabled = false;
    this.frame = 0;
    this.pending = false;
    this.samples = 0;
    this.total = 0;
    this.worst = 0;
    this.groups = new Map();
  }

  begin() {
    if (!this.enabled || this.pending || ++this.frame % 30) return;
    const query = this.device.createQuerySet({ type: 'timestamp', count: 128 });
    this.current = { query, labels: [] };
  }

  writes(label) {
    const s = this.current;
    if (!s || s.labels.length >= 64) return undefined;
    const index = s.labels.length * 2;
    s.labels.push(label);
    return { querySet: s.query, beginningOfPassWriteIndex: index, endOfPassWriteIndex: index + 1 };
  }

  resolve(encoder) {
    const s = this.current;
    this.current = null;
    if (!s) return null;
    if (!s.labels.length) {
      s.query.destroy();
      return null;
    }
    const size = s.labels.length * 16;
    s.result = this.device.createBuffer({ size, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    s.read = this.device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    encoder.resolveQuerySet(s.query, 0, s.labels.length * 2, s.result, 0);
    encoder.copyBufferToBuffer(s.result, 0, s.read, 0, size);
    this.pending = true;
    return s;
  }

  submitted(s) {
    if (!s) return;
    s.read.mapAsync(GPUMapMode.READ).then(() => {
      const values = new BigUint64Array(s.read.getMappedRange());
      let total = 0;
      for (let i = 0; i < s.labels.length; i++) {
        const ms = Number(values[i * 2 + 1] - values[i * 2]) / 1e6;
        if (!Number.isFinite(ms) || ms < 0) continue;
        total += ms;
        const group = this.groups.get(s.labels[i]) || { total: 0, passes: 0 };
        group.total += ms;
        group.passes++;
        this.groups.set(s.labels[i], group);
      }
      this.samples++;
      this.total += total;
      this.worst = Math.max(this.worst, total);
      s.read.unmap();
    }).catch(() => {}).finally(() => {
      s.read.destroy();
      s.result.destroy();
      s.query.destroy();
      this.pending = false;
    });
  }

  report() {
    if (!this.samples) return null;
    return {
      averageMs: +(this.total / this.samples).toFixed(2),
      worstMs: +this.worst.toFixed(2),
      sampledFrames: this.samples,
      passes: Object.fromEntries([...this.groups].map(([label, group]) => [label, +(group.total / this.samples).toFixed(2)]))
    };
  }
}
