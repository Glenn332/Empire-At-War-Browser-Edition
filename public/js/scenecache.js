// Generation mark-and-sweep with a stale-entry LRU budget for session-wide asset caches.
// endGame() advances the generation without sweeping so the incoming scene can reuse assets shared with the
// outgoing scene. Every hit or load marks its entry with the current generation and promotes it to MRU.
// After the incoming scene finishes loading, sweepSceneCaches() pins every entry with gen >= keepFrom and
// evicts only the oldest stale entries beyond the cache's byte budget or count cap.

const caches = new Set();
let generation = 1;

export function registerSceneCache(cache) {
  caches.add(cache);
  return cache;
}

export function currentGeneration() {
  return generation;
}

export function advanceSceneGeneration() {
  return ++generation;
}

export class SceneCache {
  constructor(name, { onEvict = null, staleBudget = 0, staleMaxCount = 0, sizeOf = null } = {}) {
    this.name = name;
    this.map = new Map();
    this.gens = new Map();
    this.onEvict = onEvict;
    this.staleBudget = staleBudget;
    this.staleMaxCount = staleMaxCount;
    this.sizeOf = sizeOf;
    registerSceneCache(this);
  }

  get size() {
    return this.map.size;
  }

  has(key) {
    return this.map.has(key);
  }

  peek(key) {
    return this.map.get(key);
  }

  promote(key) {
    if (!this.map.has(key)) return;
    const value = this.map.get(key);
    this.map.delete(key);
    this.map.set(key, value);
  }

  touch(key) {
    if (!this.map.has(key)) return;
    this.gens.set(key, generation);
    this.promote(key);
  }

  get(key) {
    if (!this.map.has(key)) return undefined;
    this.gens.set(key, generation);
    this.promote(key);
    return this.map.get(key);
  }

  set(key, value) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    this.gens.set(key, generation);
    return this;
  }

  replace(key, value) {
    if (!this.map.has(key)) return false;
    this.map.set(key, value);
    return true;
  }

  delete(key) {
    const existed = this.map.has(key);
    const value = this.map.get(key);
    this.map.delete(key);
    this.gens.delete(key);
    if (existed && this.onEvict) this.onEvict(value, key);
    return existed;
  }

  values() {
    return this.map.values();
  }

  keys() {
    return this.map.keys();
  }

  entries() {
    return this.map.entries();
  }

  [Symbol.iterator]() {
    return this.map[Symbol.iterator]();
  }

  sweep(keepFrom = generation) {
    // Map iterates oldest -> newest; entries with gen >= keepFrom are pinned and never evicted.
    const stale = [];
    let staleBytes = 0;
    for (const [key, value] of this.map.entries()) {
      if ((this.gens.get(key) || 0) < keepFrom) {
        const bytes = this.sizeOf ? this.sizeOf(value, key) || 0 : 0;
        stale.push([key, value, bytes]);
        staleBytes += bytes;
      }
    }
    let staleCount = stale.length;
    let evicted = 0;
    const useBudget = this.staleBudget > 0 && this.sizeOf;
    const useCap = this.staleMaxCount > 0;
    for (const [key, value, bytes] of stale) {
      const overBudget = useBudget && staleBytes > this.staleBudget;
      const overCap = useCap && staleCount > this.staleMaxCount;
      if (useBudget || useCap ? !(overBudget || overCap) : false) break;
      this.map.delete(key);
      this.gens.delete(key);
      staleBytes -= bytes;
      staleCount--;
      evicted++;
      if (this.onEvict) this.onEvict(value, key);
    }
    return evicted;
  }
}

export function sweepSceneCaches(keepFrom = generation) {
  let evicted = 0;
  for (const cache of caches) evicted += cache.sweep(keepFrom);
  return evicted;
}

export function sceneCacheStats() {
  const out = { generation };
  for (const cache of caches) out[cache.name] = cache.size;
  return out;
}
