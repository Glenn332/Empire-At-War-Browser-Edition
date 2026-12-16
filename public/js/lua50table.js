// The game runs its scripts on Lua 5.0.2. There, next() and pairs() walk a table's array part and then its hash
// nodes in slot order, and which slot a key lands in follows from the string hash, the node count, collisions and
// the growth steps. Scripts depend on that order without saying so (the order of lines a mod prints from a table
// keyed by text, for one). Fengari keeps insertion order instead, so this mirrors each table's Lua 5.0 layout and
// serves next() from it.
//
// The mirror is built lazily when a table is traversed and is kept in step with the keys that came and went since.
// Constructors pass on their size hints (Lua 5.0 sizes the table up front, which changes where keys land). A table
// with keys whose Lua 5.0 slot depends on a memory address (tables, functions, userdata) keeps fengari's order.

const MAXBITS = 24;
const OP_NEWTABLE = 11;

const log2 = x => (x > 0 ? 31 - Math.clz32(x) : -1);
const fb53 = x => (x < 8 ? x : ((x & 7) + 8) << ((x >> 3) - 1));
const fb50 = x => {
  let m = 0;
  while (x >= 8) {
    x = (x + 1) >> 1;
    m++;
  }
  return x << m;
};

const scratch = new DataView(new ArrayBuffer(8));

// Lua 5.0 hash of a key, plus how it maps to a slot: 'p' masks with the power-of-two size, 'm' takes it modulo an odd size.
function keyInfo(key) {
  if (key.ttisstring()) {
    const s = key.tsvalue().getstr(),
      l = s.length,
      step = (l >> 5) + 1;
    let h = l >>> 0;
    for (let l1 = l; l1 >= step; l1 -= step) h = (h ^ ((((h << 5) >>> 0) + (h >>> 2) + s[l1 - 1]) >>> 0)) >>> 0;
    return { h, pow2: true, index: -1 };
  }
  if (key.ttisnumber()) return numberInfo(key.value);
  if (key.ttisboolean()) return { h: key.value ? 1 : 0, pow2: true, index: -1 };
  return null;
}
function numberInfo(n) {
  scratch.setFloat64(0, n + 1, true);
  const h = (scratch.getUint32(0, true) + scratch.getUint32(4, true)) >>> 0;
  const k = n | 0;
  return { h, pow2: false, index: k === n && k >= 1 && (k - 1) >> MAXBITS === 0 ? k : -1 };
}

class Layout {
  constructor(asize, lsize, infos) {
    this.infos = infos;
    this.asize = 0;
    this.array = new Uint8Array(0);
    this.setArray(asize);
    this.setNodes(lsize);
    this.slot = new Map();
  }
  setArray(n) {
    const a = new Uint8Array(n);
    a.set(this.array.subarray(0, Math.min(n, this.array.length)));
    this.array = a;
    this.asize = n;
  }
  setNodes(lsize) {
    const size = 1 << lsize;
    this.size = size;
    this.keys = new Array(size).fill(undefined);
    this.live = new Uint8Array(size);
    this.next = new Int32Array(size).fill(-1);
    this.free = size - 1;
  }
  main(info) {
    return info.pow2 ? info.h & (this.size - 1) : info.h % ((this.size - 1) | 1);
  }
  set(k, info, live) {
    if (info.index >= 1 && info.index <= this.asize) {
      this.array[info.index - 1] = live ? 1 : 0;
      return;
    }
    const at = this.slot.get(k);
    if (at !== undefined) this.live[at] = live ? 1 : 0;
    else if (live) this.newKey(k, info);
  }
  place(n, k) {
    const old = this.keys[n];
    if (old !== undefined && this.slot.get(old) === n) this.slot.delete(old);
    this.keys[n] = k;
    this.slot.set(k, n);
  }
  newKey(k, info) {
    let mp = this.main(info);
    if (this.live[mp]) {
      const moved = this.keys[mp],
        n = this.free;
      let othern = this.main(this.infos.get(moved));
      if (othern !== mp) {
        while (this.next[othern] !== mp) othern = this.next[othern];
        this.next[othern] = n;
        this.place(n, moved);
        this.live[n] = 1;
        this.next[n] = this.next[mp];
        this.next[mp] = -1;
        this.live[mp] = 0;
      } else {
        this.next[n] = this.next[mp];
        this.next[mp] = n;
        mp = n;
      }
    }
    this.place(mp, k);
    this.live[mp] = 1;
    for (;;) {
      if (this.keys[this.free] === undefined) return;
      if (this.free === 0) break;
      this.free--;
    }
    this.rehash();
  }
  rehash() {
    const nums = new Array(MAXBITS + 2).fill(0);
    let total = 0;
    for (let i = 0; i < this.asize; i++)
      if (this.array[i]) {
        nums[log2(i) + 1]++;
        total++;
      }
    let narray = total;
    for (let i = this.size - 1; i >= 0; i--)
      if (this.live[i]) {
        const k = this.infos.get(this.keys[i]).index;
        if (k >= 1) {
          nums[log2(k - 1) + 1]++;
          narray++;
        }
        total++;
      }
    let a = nums[0],
      na = a,
      n = na === 0 ? -1 : 0;
    for (let i = 1; a < narray && narray >= 1 << (i - 1) && i <= MAXBITS; i++)
      if (nums[i] > 0) {
        a += nums[i];
        if (a >= 1 << (i - 1)) {
          n = i;
          na = a;
        }
      }
    this.resize(n === -1 ? 0 : 1 << n, log2(total - na) + 1);
  }
  resize(nasize, lsize) {
    const oldKeys = this.keys,
      oldLive = this.live,
      oldArray = this.array,
      oldAsize = this.asize;
    if (nasize > oldAsize) this.setArray(nasize);
    this.setNodes(lsize);
    this.slot.clear();
    if (nasize < oldAsize) {
      this.setArray(nasize);
      for (let i = nasize; i < oldAsize; i++) if (oldArray[i]) this.set(i + 1, this.infos.get(i + 1), true);
    }
    for (let i = oldKeys.length - 1; i >= 0; i--) if (oldLive[i]) this.set(oldKeys[i], this.infos.get(oldKeys[i]), true);
  }
  holds(k) {
    const info = this.infos.get(k);
    return !!info && ((info.index >= 1 && info.index <= this.asize) || this.slot.has(k));
  }
  // Fengari map keys in Lua 5.0 traversal order, dead slots included so a traversal can step past a key removed under it.
  order() {
    const out = [];
    for (let i = 1; i <= this.asize; i++) out.push(i);
    for (let i = 0; i < this.size; i++) if (this.keys[i] !== undefined) out.push(this.keys[i]);
    return out;
  }
}

// Fengari's own map key for a key value (its table_hash for the key types mirrored here).
function mapKey(key) {
  if (key.ttisstring()) {
    const ts = key.tsvalue();
    if (ts.hash === null) {
      let s = '|';
      for (const b of ts.getstr()) s += b.toString(16);
      ts.hash = s;
    }
    return ts.hash;
  }
  return key.value;
}

function sync(t) {
  let m = t.__l50;
  if (m && m.version === t.__v50) return m;
  if (!m) {
    const hint = t.__h50;
    const infos = new Map();
    m = { layout: new Layout(hint ? hint[0] : 0, hint ? hint[1] : 0, infos), infos, version: -1, order: null, pos: null, bail: false };
    t.__l50 = m;
  }
  m.version = t.__v50;
  m.order = null;
  if (m.bail) return m;
  for (const [k] of m.infos) if (!t.strong.has(k)) m.layout.set(k, m.infos.get(k), false);
  // an arg table first walked: its keys as Lua 5.0 set them, the arguments in order and then n
  let entries = null;
  if (t.__a50 && m.infos.size === 0) {
    entries = [];
    for (let e = t.f; e; e = e.n) entries.push(e);
    const index = e => (e.key.ttisinteger() && e.key.value >= 1 ? e.key.value : Infinity);
    entries.sort((a, b) => index(a) - index(b));
  }
  for (let j = 0, e = entries ? entries[0] : t.f; e; e = entries ? entries[++j] : e.n) {
    const k = mapKey(e.key);
    let info = m.infos.get(k);
    if (!info) {
      info = keyInfo(e.key);
      if (!info) {
        m.bail = true;
        return m;
      }
      m.infos.set(k, info);
    }
    m.layout.set(k, info, true);
  }
  if (m.infos.size > 2 * t.strong.size + 16) for (const k of [...m.infos.keys()]) if (!t.strong.has(k) && !m.layout.holds(k)) m.infos.delete(k);
  return m;
}

export function lua50Order(t) {
  const m = sync(t);
  if (m.bail) return null;
  if (!m.order) {
    m.order = m.layout.order();
    m.pos = new Map(m.order.map((k, i) => [k, i]));
  }
  return m;
}

// A key came or went. A table whose mirror is current takes the one key in place, as Lua 5.0 does: a removed key stays
// in its node as a dead slot, so the traversal order is unchanged and a loop that clears keys as it goes stays linear.
// Otherwise the mirror is rebuilt on the next traversal.
function keyChanged(t, key, added) {
  const m = t.__l50,
    current = m && !m.bail && m.version === t.__v50;
  t.__v50 = (t.__v50 | 0) + 1;
  if (!current) return;
  const k = typeof key === 'number' ? key : mapKey(key);
  let info = m.infos.get(k);
  if (!info) {
    info = typeof key === 'number' ? numberInfo(key) : keyInfo(key);
    if (!info) {
      m.bail = true;
      return;
    }
    m.infos.set(k, info);
  }
  m.layout.set(k, info, added);
  if (added) m.order = null;
  m.version = t.__v50;
  // forget keys the layout let go in a rehash; dead keys still in their nodes are kept, so this only runs when there
  // are more than the layout has room for
  if (added && m.infos.size > 2 * (m.layout.size + m.layout.asize) + 16)
    for (const x of [...m.infos.keys()]) if (!t.strong.has(x) && !m.layout.holds(x)) m.infos.delete(x);
}

const OP_SETLIST = 43,
  OP_VARARG = 45;
// Where a vararg function builds its arg table: the constructor that ends in ... near its start (Lua 5.0 source has
// no ... in an expression, so only the arg table lua.js and lua50.js add looks like this); -1 if none.
function argPc(p) {
  if (p.__arg50 === undefined) {
    p.__arg50 = -1;
    if (p.is_vararg)
      for (let k = 1; k < 24 && k < p.code.length; k++)
        if (p.code[k].opcode === OP_SETLIST) {
          if (p.code[k - 1].opcode === OP_VARARG)
            for (let j = k - 1; j >= 0; j--)
              if (p.code[j].opcode === OP_NEWTABLE) {
                p.__arg50 = j;
                break;
              }
          break;
        }
  }
  return p.__arg50;
}

let installed = null;

export function installLua50Tables(ltable) {
  if (!ltable || installed === ltable || ltable.__lua50) return;
  installed = ltable;
  ltable.__lua50 = true;
  const { luaH_new, luaH_setfrom, luaH_setint, luaH_next } = ltable;
  ltable.luaH_new = function (L) {
    const t = luaH_new(L),
      ci = L.ci,
      i = ci && ci.l_code && ci.l_code[ci.l_savedpc - 1];
    if (i && i.opcode === OP_NEWTABLE && (i.B || i.C)) t.__h50 = [fb50(fb53(i.B)), log2(fb53(i.C)) + 1];
    // A vararg function's arg table: the { n = ..., ... } lua.js and lua50.js put at its start. Lua 5.0 makes it with luaH_new(0, 1) and sets the arguments in order, then n; the constructor sets them
    // last to first, which would leave them in hash slots and walk them out of order (deepcore's serializer writes
    // numbered entries in pairs order, so TR's six-argument REGISTER_DATE_TIMER came out shuffled).
    if (i && i.opcode === OP_NEWTABLE && i.B === 0 && i.C === 1 && argPc(ci.func.value.p) === ci.l_savedpc - 1) {
      t.__h50 = [0, 1];
      t.__a50 = true;
    }
    return t;
  };
  ltable.luaH_setfrom = function (L, t, key, value) {
    const n = t.strong.size;
    luaH_setfrom(L, t, key, value);
    if (t.strong.size !== n) keyChanged(t, key, t.strong.size > n);
  };
  ltable.luaH_setint = function (t, key, value) {
    const n = t.strong.size;
    luaH_setint(t, key, value);
    if (t.strong.size !== n) keyChanged(t, key, t.strong.size > n);
  };
  ltable.luaH_next = function (L, t, keyI) {
    const m = lua50Order(t);
    if (!m) return luaH_next(L, t, keyI);
    const keyO = L.stack[keyI];
    let i = 0;
    if (!keyO.ttisnil()) {
      const at = m.pos.get(mapKey(keyO));
      if (at === undefined) return luaH_next(L, t, keyI);
      i = at + 1;
    }
    for (; i < m.order.length; i++) {
      const e = t.strong.get(m.order[i]);
      if (e) {
        L.stack[keyI].setfrom(e.key);
        L.stack[keyI + 1].setfrom(e.value);
        return true;
      }
    }
    return false;
  };
}

// A table's size hint for code that builds tables itself (the Lua 5.0 bytecode loader): array size and log2 node size + 1.
export function hintTable(t, asize, lsize) {
  if (t && !t.__l50) t.__h50 = [asize, lsize];
}
