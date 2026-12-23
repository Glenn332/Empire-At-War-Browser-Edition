import { simRandom } from './game/simrandom.js';
import { hintTable, installLua50Tables, lua50Order } from './lua50table.js';

let F = null;
export async function loadFengari() {
  if (F) return F;
  if (globalThis.fengari) {
    installLua50Tables(globalThis.fengariLtable);
    return (F = globalThis.fengari);
  }
  if (typeof WorkerGlobalScope !== 'undefined') {
    const text = await (await fetch(new URL('../vendor/fengari/fengari-web.js', import.meta.url))).text();
    new Function('window', text)(globalThis);
    installLua50Tables(globalThis.fengariLtable);
    return (F = globalThis.fengari);
  }
  if (typeof document === 'undefined') {
    // Node (tools and tests) runs the same bundle as the page, with its string and pattern limits
    const { readFile } = await import('node:fs/promises');
    new Function('window', await readFile(new URL('../vendor/fengari/fengari-web.js', import.meta.url), 'utf8'))(globalThis);
    installLua50Tables(globalThis.fengariLtable);
    return (F = globalThis.fengari);
  }
  await new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/fengari/fengari-web.js', import.meta.url).href;
    s.onload = res;
    s.onerror = () => rej(new Error('the Lua machine did not load'));
    document.head.appendChild(s);
  });
  installLua50Tables(globalThis.fengariLtable);
  return (F = globalThis.fengari);
}

// constructor, __proto__, __defineGetter__ and the like lead from an engine object to Function: never hand them to Lua
const jsInternal = (u, key) => key === 'constructor' || key === '__proto__' || (key in Object.prototype && u[key] === Object.prototype[key]);
// What Lua may read off an engine object: its own members, never one whose name starts with _ (the engine's own
// fields such as __entity and __type hold the raw game objects behind the wrapper), and nothing it inherits.
// The engine's script functions all have plain names (Get_Owner, Is_Valid).
const scriptKey = (u, key) =>
  typeof key === 'string' && key !== '' && key[0] !== '_' && !jsInternal(u, key) && Object.prototype.hasOwnProperty.call(u, key);
const plainObject = v => {
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

// How many tables inside each other a function gets from a script, unless it has a __deepestTable of its own.
const DEEPEST_TABLE = 6;

export class LuaRef {
  constructor(vm, ref) {
    this.vm = vm;
    this.ref = ref;
  }
}

export const FORCE_ONLY_METHODS = new Set(['Get_Unit_Table', 'Are_All_Units_On_Free_Store', 'Get_Force_Count', 'Produce_Force', 'Release_Forces']);
const OBJECT_ONLY_METHODS = new Set(['Get_Type']);
export const engineLacksMethod = (kind, name) => FORCE_ONLY_METHODS.has(name) || (kind === 'Type' && OBJECT_ONLY_METHODS.has(name));
export const luaTrace = { on: false, call: null, event: null, error: null, script: null };
export class Multi {
  constructor(...values) {
    this.values = values;
  }
}

const COMPAT = `
table.getn = function(t) return #t end
table.setn = function() end
-- Lua 5.0 ltablib.c luaB_tremove accepts out-of-range positions. In
-- particular pos>n still clears the last array slot; 5.3 raises an error.
-- Battle casualties exercise original mod cleanup loops relying on this.
table.remove = function(t, pos)
  assert(type(t) == "table", "table expected")
  local n = table.getn(t)
  if n <= 0 then return end
  if pos == nil then pos = n else
    pos = assert(tonumber(pos), "number expected")
    pos = pos >= 0 and math.floor(pos) or math.ceil(pos)
  end
  local value = rawget(t, pos)
  for i = pos, n - 1 do rawset(t, i, rawget(t, i + 1)) end
  rawset(t, n, nil)
  return value
end
table.foreach = function(t, f) for k, v in pairs(t) do local r = f(k, v) if r ~= nil then return r end end end
table.foreachi = function(t, f) for i = 1, #t do local r = f(i, t[i]) if r ~= nil then return r end end end
string.gfind = string.gmatch
math.mod = math.fmod
math.atan2 = function(y, x) return math.atan(y, x) end
math.pow = function(x, y) return x ^ y end
math.log10 = function(x) return math.log(x, 10) end
math.ldexp = function(x, e) return x * 2.0 ^ e end
math.frexp = function(x)
  if x == 0 or x ~= x or x == math.huge or x == -math.huge then return x, 0 end
  local size, e = math.abs(x), 0
  while size >= 1 do size, e = size / 2, e + 1 end
  while size < 0.5 do size, e = size * 2, e - 1 end
  return x < 0 and -size or size, e
end
-- (Lua 5.0's unpack goes by the table's n where it has one: the arg table of a vararg function keeps its nils)
unpack = function(t, i, j) return table.unpack(t, i or 1, j or (type(t) == "table" and rawget(t, "n")) or #t) end
loadstring = load
gcinfo = function() return collectgarbage("count") end
-- (the VM has no collector to drive - lua_gc is not there: every option is answered, "count" with a size, the rest with 0; the stock GameScoring asks)
collectgarbage = function(o) if o == "count" then return 0, 0 end return 0 end
function setfenv() end
-- string.format("%d", 2.7) gave "2" in Lua 5.0 (the game's library floors numbers that way); 5.3 refuses it.
-- (which arguments of a format are whole-number conversions is worked out once per format string: a script formats the same few strings all the time)
do
  local fmt, floor, ceil, mtype, plans, count = string.format, math.floor, math.ceil, math.type, {}, 0
  local function plan(f)
    local idx, i = {}, 0
    for spec in string.gmatch(f, "%%[-+ #0]*%d*%.?%d*([%a%%])") do
      if spec ~= "%" then
        i = i + 1
        if spec == "d" or spec == "i" or spec == "u" or spec == "c" or spec == "x" or spec == "X" or spec == "o" then idx[#idx + 1] = i end
      end
    end
    return #idx > 0 and idx or false
  end
  string.format = function(f, ...)
    local p = plans[f]
    if p == nil then
      if count > 4000 then plans, count = {}, 0 end
      p = plan(f); plans[f] = p; count = count + 1
    end
    if not p then return fmt(f, ...) end
    local a, n = { ... }, select("#", ...)
    for k = 1, #p do
      local i = p[k]
      local v = a[i]
      if mtype(v) == "float" then a[i] = (v >= 0 and floor(v) or ceil(v)) end
    end
    return fmt(f, table.unpack(a, 1, n))
  end
end
function getfenv() return _G end
`;

const RUN_LIMIT = 5e7,
  RUN_EVERY = 100e3,
  CIST_OAH = 1,
  CIST_LUA = 2,
  CIST_YPCALL = 16,
  // calls one resume may skip before the thread stops as it used to (the run limit stops an endless loop sooner)
  SKIP_LIMIT = 100,
  TOO_LONG = 'script ran too long without yielding (a loop that never ends?)';

export class LuaVM {
  constructor(fengari, { source, log = () => {} }) {
    const { lua, lauxlib, lualib } = fengari;
    this.F = fengari;
    this.lua = lua;
    this.aux = lauxlib;
    this.source = source;
    this.log = log;
    this.need = new Set();
    // counts yields that wait for a module file to arrive (the engine's require never waits)
    this.requireWaits = 0;
    this.chunkCount = 0;
    // the text of every chunk this VM compiled, by chunk name: a restored save's functions are checked against it
    this.chunkText = new Map();
    this.origins = new WeakMap();
    this.envInfo = new WeakMap();
    this.loadedInfo = new WeakMap();
    this.loadedOf = new Map();
    this.held =
      typeof FinalizationRegistry === 'undefined'
        ? null
        : new FinalizationRegistry(ref => {
            try {
              this.aux.luaL_unref(this.L, this.lua.LUA_REGISTRYINDEX, ref);
            } catch {}
          });
    const L = (this.L = lauxlib.luaL_newstate());
    lualib.luaL_openlibs(L);
    this.str = s => fengari.to_luastring(String(s));
    // threads resumed with isolate set (story scripts): an error no pcall catches skips one call instead of ending them
    this.isolating = new WeakMap();
    L.l_G.isolate = (Lx, status) => this.isolate(Lx, status);
    this.exec(COMPAT, 'compat');
    // the message handler for calls: a traceback built in JS runs no Lua, so the run limit can't stop it half way
    this.where = L2 => {
      const msg = lauxlib.luaL_tolstring(L2, 1);
      lauxlib.luaL_traceback(L2, L2, msg, 1);
      return 1;
    };
    // scripts come from mods, saves and other players: no way out of the Lua sandbox into page JavaScript
    // (package.loadlib fetches a URL and runs it as JS; debug.debug blocks on prompt())
    // (loadfile/dofile fetch any URL; debug.sethook would lift the run limit; os and io reach the host)
    this.exec(
      'package.loadlib = nil; package.cpath = ""; package.searchpath = nil; package.searchers = { package.searchers[1] }; ' +
        'loadfile = nil; dofile = nil; io = nil; os = { clock = os.clock, date = os.date, difftime = os.difftime, time = os.time }; ' +
        'debug = { traceback = debug.traceback }; package.loaded.io = nil; package.loaded.os = os; package.loaded.debug = debug',
      'sandbox'
    );
    // a table from a compiled Lua 5.0 constructor, with that constructor's array size and node size hint (see lua50.js)
    lua.lua_pushjsfunction(L, L2 => {
      lua.lua_newtable(L2);
      hintTable(lua.lua_topointer(L2, -1), lua.lua_tointeger(L2, 1), lua.lua_tointeger(L2, 2));
      return 1;
    });
    lua.lua_setglobal(L, this.str('__newtable50'));
    lua.lua_getglobal(L, this.str('math'));
    lua.lua_pushjsfunction(L, L2 => {
      const n = lua.lua_gettop(L2),
        r = this.randomHook ? this.randomHook() : simRandom();
      if (n === 0) {
        lua.lua_pushnumber(L2, r);
        return 1;
      }
      const lo = n >= 2 ? lauxlib.luaL_checkinteger(L2, 1) : 1,
        hi = lauxlib.luaL_checkinteger(L2, n >= 2 ? 2 : 1);
      lauxlib.luaL_argcheck(L2, lo <= hi, n >= 2 ? 2 : 1, 'interval is empty');
      lua.lua_pushinteger(L2, lo + Math.floor(r * (hi - lo + 1)));
      return 1;
    });
    lua.lua_setfield(L, -2, this.str('random'));
    lua.lua_pushjsfunction(L, () => 0);
    lua.lua_setfield(L, -2, this.str('randomseed'));
    lua.lua_pop(L, 1);
    lua.lua_pushjsfunction(L, L2 => {
      if (lua.lua_type(L2, 1) !== lua.LUA_TTABLE) {
        lua.lua_settop(L2, 3);
        return 3;
      }
      lua.lua_settop(L2, 1);
      lua.lua_getglobal(L2, this.str('pairs'));
      lua.lua_insert(L2, 1);
      lua.lua_call(L2, 1, 3);
      return 3;
    });
    lua.lua_setglobal(L, this.str('__iter'));
    lua.lua_pushlightuserdata(L, { __wrap: true });
    lua.lua_newtable(L);
    const set = (name, fn) => {
      lua.lua_pushjsfunction(L, this.guard(fn));
      lua.lua_setfield(L, -2, this.str(name));
    };
    set('__index', L2 => {
      const u = lua.lua_touserdata(L2, 1),
        key = lua.lua_type(L2, 2) === lua.LUA_TSTRING ? lua.lua_tojsstring(L2, 2) : null;
      let v = u && scriptKey(u, key) ? u[key] : undefined;
      if (v === undefined && u && key !== null && typeof u.__missing === 'function') v = u.__missing(key);
      // a value that is not a function or an engine object reaches Lua as data only (see pushData)
      if (v !== null && typeof v === 'object' && !(v instanceof LuaRef) && !v.__wrap) {
        this.pushData(v, L2);
        return 1;
      }
      if (typeof v === 'function') {
        const g = v.__raw ? this.raw(v, key, u) : this.fn(v, key, u);
        g.__obj = u;
        g.__key = key;
        lua.lua_pushjsfunction(L2, g);
        return 1;
      }
      this.push(v, L2);
      return 1;
    });
    set('__call', L2 => {
      const u = lua.lua_touserdata(L2, 1);
      if (!u || typeof u.__call !== 'function')
        return lauxlib.luaL_error(L2, this.str('attempt to call something of the engine that cannot be called'));
      const args = [];
      for (let i = 2, n = lua.lua_gettop(L2); i <= n; i++) args.push(this.get(i, L2));
      return this.ret(this.callHook ? this.callHook(u.__name || '', u, args, u.__call) : u.__call(...args), L2);
    });
    set('__tostring', L2 => {
      const u = lua.lua_touserdata(L2, 1);
      this.push(u && u.__name ? String(u.__name) : 'userdata', L2);
      return 1;
    });
    lua.lua_setmetatable(L, -2);
    lua.lua_pop(L, 1);
  }

  member(u, key) {
    let v = scriptKey(u, key) ? u[key] : undefined;
    if (v === undefined && typeof u.__missing === 'function') v = u.__missing(key);
    if (typeof v !== 'function') throw new Error('an engine object has no function ' + key);
    const g = v.__raw ? this.raw(v, key, u) : this.fn(v, key, u);
    this.origins.set(g, { obj: u, key });
    return g;
  }

  refOf(slot) {
    const r = new LuaRef(this, slot);
    if (this.held) this.held.register(r, slot, r);
    return r;
  }

  guard(fn) {
    return L => {
      let out,
        err = null;
      try {
        out = fn(L);
      } catch (e) {
        if (e && e.status !== undefined && e.message === undefined) throw e;
        err = e;
      }
      if (err) return this.aux.luaL_error(L, this.str(err && err.message ? err.message : String(err)));
      return out;
    };
  }
  fn(f, key, obj) {
    return this.guard(L => {
      const args = [];
      for (let i = 1, n = this.lua.lua_gettop(L); i <= n; i++) args.push(f.__deepestTable ? this.get(i, L, 0, f.__deepestTable, []) : this.get(i, L));
      const hook = this.callHook,
        run = hook ? () => hook(key || f.__luaName || f.name, obj, args, f) : () => f(...args);
      if (!luaTrace.on) return this.ret(run(), L);
      let out;
      try {
        out = run();
      } catch (e) {
        if (!(e && e.status !== undefined && e.message === undefined))
          luaTrace.call(this, key || f.__luaName || f.name, obj, args, undefined, e);
        throw e;
      }
      luaTrace.call(this, key || f.__luaName || f.name, obj, args, out instanceof Multi ? out.values : out, null);
      return this.ret(out, L);
    });
  }
  raw(f, key, obj) {
    return this.guard(L => {
      if (!luaTrace.on) return f(L);
      const args = [];
      for (let i = 1, n = this.lua.lua_gettop(L); i <= n; i++) args.push(this.get(i, L));
      let n;
      try {
        n = f(L);
      } catch (e) {
        if (!(e && e.status !== undefined && e.message === undefined))
          luaTrace.call(this, key || f.__luaName || f.name, obj, args, undefined, e);
        throw e;
      }
      const now = typeof n === 'number' && n >= 0 && n <= this.lua.lua_gettop(L);
      luaTrace.call(this, key || f.__luaName || f.name, obj, args, now && n ? this.get(-n, L) : undefined, null, !now);
      return n;
    });
  }
  ret(v, L) {
    if (v instanceof Multi) {
      for (const x of v.values) this.push(x, L);
      return v.values.length;
    }
    if (v === undefined) return 0;
    this.push(v, L);
    return 1;
  }

  push(v, L = this.L) {
    const lua = this.lua;
    if (v === undefined || v === null) lua.lua_pushnil(L);
    else if (typeof v === 'boolean') lua.lua_pushboolean(L, v);
    else if (typeof v === 'number') {
      if (Number.isInteger(v) && Math.abs(v) < 2 ** 53) lua.lua_pushinteger(L, v);
      else lua.lua_pushnumber(L, v);
    } else if (typeof v === 'string') lua.lua_pushstring(L, this.str(v));
    else if (typeof v === 'function') lua.lua_pushjsfunction(L, v.__raw ? this.raw(v) : this.fn(v));
    else if (v instanceof LuaRef) lua.lua_rawgeti(L, lua.LUA_REGISTRYINDEX, v.ref);
    else if (v.__wrap) lua.lua_pushlightuserdata(L, v);
    // a class instance (a Map, a game object) is never copied with its functions: only its data reaches Lua
    else if (!Array.isArray(v) && !plainObject(v)) this.pushData(v, L);
    else if (Array.isArray(v)) {
      lua.lua_createtable(L, v.length, 0);
      v.forEach((x, i) => {
        this.push(x, L);
        lua.lua_rawseti(L, -2, i + 1);
      });
    } else {
      lua.lua_newtable(L);
      for (const k of Object.keys(v)) {
        if (typeof v[k] === 'function' && v[k].__luaName === undefined) v[k].__luaName = k;
        this.push(v[k], L);
        lua.lua_setfield(L, -2, this.str(k));
      }
    }
  }

  // A JS value as plain Lua data: numbers, strings, booleans, engine objects and Lua values, in tables for lists and
  // records; functions and objects of other kinds are left out. What a script reads off an engine object's fields, or
  // gets back as a class instance, can't hand it a function the engine never meant scripts to call.
  pushData(v, L = this.L, depth = 0) {
    const lua = this.lua;
    if (v === null || v === undefined || typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint') {
      lua.lua_pushnil(L);
      return;
    }
    if (typeof v !== 'object' || v instanceof LuaRef || v.__wrap) {
      this.push(v, L);
      return;
    }
    lua.lua_checkstack(L, 3);
    if (depth > 6 || (!Array.isArray(v) && !plainObject(v))) {
      lua.lua_newtable(L);
      return;
    }
    if (Array.isArray(v)) {
      lua.lua_createtable(L, v.length, 0);
      v.forEach((x, i) => {
        this.pushData(x, L, depth + 1);
        lua.lua_rawseti(L, -2, i + 1);
      });
      return;
    }
    lua.lua_newtable(L);
    for (const k of Object.keys(v)) {
      const x = v[k];
      if (typeof x === 'function') continue;
      this.pushData(x, L, depth + 1);
      lua.lua_setfield(L, -2, this.str(k));
    }
  }

  // Tables come along down to `deepest` levels. `path` has the tables this one is in, for functions that ask for more
  // levels than usual: a table inside itself is left out.
  get(i, L = this.L, depth = 0, deepest = DEEPEST_TABLE, path = null) {
    const lua = this.lua;
    switch (lua.lua_type(L, i)) {
      case lua.LUA_TNIL:
      case lua.LUA_TNONE:
        return undefined;
      case lua.LUA_TBOOLEAN:
        return lua.lua_toboolean(L, i);
      case lua.LUA_TNUMBER:
        return lua.lua_tonumber(L, i);
      case lua.LUA_TSTRING:
        return lua.lua_tojsstring(L, i);
      case lua.LUA_TLIGHTUSERDATA:
        return lua.lua_touserdata(L, i);
      case lua.LUA_TFUNCTION: {
        lua.lua_pushvalue(L, i);
        const r = new LuaRef(this, this.aux.luaL_ref(L, lua.LUA_REGISTRYINDEX));
        if (this.held) this.held.register(r, r.ref, r);
        return r;
      }
      case lua.LUA_TTABLE: {
        if (depth > deepest) return undefined;
        const own = path && lua.lua_topointer(L, i);
        if (own && path.includes(own)) return undefined;
        const within = own ? [...path, own] : null;
        if (own) lua.lua_checkstack(L, 4);
        const at = lua.lua_absindex(L, i),
          obj = {};
        let n = 0,
          list = true;
        // Values stored under keys that are neither numbers nor strings (game objects, tables). Scripts build
        // sets keyed by the object itself (recent_enemy_units[obj] = obj) and hand them to the engine, which
        // walks the values (Find_Best_Local_Threat_Center).
        let other = null;
        lua.lua_pushnil(L);
        while (lua.lua_next(L, at) !== 0) {
          const kt = lua.lua_type(L, -2),
            key = kt === lua.LUA_TNUMBER ? lua.lua_tonumber(L, -2) : kt === lua.LUA_TSTRING ? lua.lua_tojsstring(L, -2) : null;
          if (key !== null) {
            // a table key named __proto__ is kept as data, never made the record's prototype
            if (key === '__proto__') Object.defineProperty(obj, key, { value: this.get(-1, L, depth + 1, deepest, within), enumerable: true, writable: true, configurable: true });
            else obj[key] = this.get(-1, L, depth + 1, deepest, within);
            n++;
            if (typeof key !== 'number') list = false;
          } else (other ||= []).push(this.get(-1, L, depth + 1, deepest, within));
          lua.lua_pop(L, 1);
        }
        if (other) {
          // A table with string keys keeps its record shape; otherwise the numbered values come first, in order,
          // then the values under object keys in the table's own traversal order.
          if (!list) return obj;
          const keys = Object.keys(obj)
            .map(Number)
            .sort((a, b) => a - b);
          return [...keys.map(k => obj[k]), ...other];
        }
        if (!list || !n) return n ? obj : [];
        const arr = [];
        for (let k = 1; k <= n; k++) {
          if (!(k in obj)) return obj;
          arr.push(obj[k]);
        }
        return arr;
      }
      default:
        return undefined;
    }
  }

  exec(src, name) {
    const { lua, aux, L } = this;
    this.chunkText.set('=' + name, src);
    if (
      aux.luaL_loadbuffer(L, this.str(src), null, this.str('=' + name)) !== lua.LUA_OK ||
      this.guarded(L, () => lua.lua_pcall(L, 0, 0, 0)) !== lua.LUA_OK
    ) {
      const msg = lua.lua_tojsstring(L, -1);
      lua.lua_pop(L, 1);
      throw new Error(msg);
    }
  }
  pairsLua50() {
    const { lua, aux, L } = this,
      up = lua.lua_upvalueindex;
    const step = L2 => {
      const count = lua.lua_tointeger(L2, up(2));
      if (!lua.lua_toboolean(L2, up(4))) {
        let index = lua.lua_tointeger(L2, up(3));
        while (index < count) {
          index++;
          if (lua.lua_rawgeti(L2, up(1), index) !== lua.LUA_TNIL) {
            lua.lua_pushinteger(L2, index);
            lua.lua_replace(L2, up(3));
            lua.lua_pushinteger(L2, index);
            lua.lua_insert(L2, -2);
            return 2;
          }
          lua.lua_pop(L2, 1);
        }
        lua.lua_pushinteger(L2, index);
        lua.lua_replace(L2, up(3));
        lua.lua_pushboolean(L2, true);
        lua.lua_replace(L2, up(4));
      }
      lua.lua_pushvalue(L2, up(5));
      for (;;) {
        if (!lua.lua_next(L2, up(1))) {
          lua.lua_pushnil(L2);
          lua.lua_replace(L2, up(5));
          lua.lua_pushnil(L2);
          return 1;
        }
        let inArray = false;
        if (lua.lua_type(L2, -2) === lua.LUA_TNUMBER) {
          const k = lua.lua_tonumber(L2, -2);
          inArray = k >= 1 && k <= count && Math.floor(k) === k;
        }
        if (!inArray) {
          lua.lua_pushvalue(L2, -2);
          lua.lua_replace(L2, up(5));
          return 2;
        }
        lua.lua_pop(L2, 1);
      }
    };
    lua.lua_pushjsfunction(L, step);
    lua.lua_getglobal(L, this.str('next'));
    lua.lua_pushjsclosure(
      L,
      L2 => {
        // the engine's pairs takes tables only: "bad argument #1 to 'pairs' (table expected, got nil)"
        aux.luaL_checktype(L2, 1, lua.LUA_TTABLE);
        // A table laid out as Lua 5.0 lays it out walks in that order, array part first, like the engine's pairs.
        if (lua.lua_type(L2, 1) === lua.LUA_TTABLE && lua50Order(lua.lua_topointer(L2, 1))) {
          lua.lua_pushvalue(L2, up(2));
          lua.lua_pushvalue(L2, 1);
          lua.lua_pushnil(L2);
          return 3;
        }
        lua.lua_len(L2, 1);
        const count = lua.lua_tointeger(L2, -1);
        lua.lua_pop(L2, 1);
        if (count === 0) {
          lua.lua_pushvalue(L2, up(2));
          lua.lua_pushvalue(L2, 1);
          lua.lua_pushnil(L2);
          return 3;
        }
        lua.lua_pushvalue(L2, 1);
        lua.lua_pushinteger(L2, count);
        lua.lua_pushinteger(L2, 0);
        lua.lua_pushboolean(L2, false);
        lua.lua_pushnil(L2);
        lua.lua_pushjsclosure(L2, step, 5);
        return 1;
      },
      2
    );
    lua.lua_setglobal(L, this.str('pairs'));
  }
  global(name, v) {
    if (typeof v === 'function' && v.__luaName === undefined) v.__luaName = name;
    this.push(v);
    this.lua.lua_setglobal(this.L, this.str(name));
  }

  load(src, name, env, L = this.L) {
    const { lua, aux } = this;
    // The stored chunk includes its name. Reusing it for an alias changes the source of every
    // nested function and can make a genuine multiplayer save fail the local script check.
    const cached = (this.compiled ||= new Map()).get(name);
    const made = cached?.text === src && cached.chunk;
    this.chunkText.set('@' + name, src);
    if (made) {
      if (aux.luaL_loadbuffer(L, made, made.length, this.str('@' + name)) !== lua.LUA_OK) {
        const msg = lua.lua_tojsstring(L, -1);
        lua.lua_pop(L, 1);
        throw new Error(msg);
      }
      this.tag(L, made);
      lua.lua_rawgeti(L, lua.LUA_REGISTRYINDEX, env);
      if (lua.lua_setupvalue(L, -2, 1) === null) lua.lua_pop(L, 1);
      return;
    }
    const text = src;
    src = src.replace(/(function\s*[\w.:]*\s*\([^)]*\.\.\.\s*\))/g, '$1 local arg = { n = select("#", ...), ... };');
    src = src.replace(/(\bfor\s+[A-Za-z_][\w \t,]*?\s+in\s+)([^\n]+?)(\s+do\b)/g, '$1__iter($2)$3');
    if (aux.luaL_loadbuffer(L, this.str(src), null, this.str('@' + name)) !== lua.LUA_OK) {
      const msg = lua.lua_tojsstring(L, -1);
      lua.lua_pop(L, 1);
      throw new Error(msg);
    }
    try {
      const parts = [];
      if (
        lua.lua_dump(
          L,
          (L2, b, size) => {
            parts.push(Uint8Array.from(b.subarray ? b.subarray(0, size) : b.slice(0, size)));
            return 0;
          },
          null,
          false
        ) === 0
      ) {
        const all = new Uint8Array(parts.reduce((a, x) => a + x.length, 0));
        let at = 0;
        for (const x of parts) {
          all.set(x, at);
          at += x.length;
        }
        this.compiled.set(name, { text, chunk: all });
      }
    } catch {}
    lua.lua_rawgeti(L, lua.LUA_REGISTRYINDEX, env);
    if (lua.lua_setupvalue(L, -2, 1) === null) lua.lua_pop(L, 1);
  }

  tag(L, chunk) {
    const closure = L.stack[L.top - 1].value;
    if (!closure || !closure.p) return;
    let id = (this.chunkIds ||= new WeakMap()).get(chunk);
    if (id === undefined) {
      id = ++this.chunkCount;
      this.chunkIds.set(chunk, id);
    }
    const walk = (pr, path) => {
      pr.tpl = id + path;
      pr.p.forEach((c, i) => walk(c, path + '.' + i));
    };
    walk(closure.p, '');
  }

  // The text a chunk name stands for: one this VM compiled, else the script file of that name. undefined while the
  // file is still being read, null when there is none.
  chunkSource(chunk) {
    if (this.chunkText.has(chunk)) return this.chunkText.get(chunk);
    if (typeof chunk !== 'string' || chunk[0] !== '@') return null;
    const name = chunk.slice(1),
      key = name
        .replace(/\.lua$/i, '')
        .replace(/[\\.]/g, '/')
        .toUpperCase();
    let src = this.source(key);
    if (src === null && key !== name) src = this.source(name);
    return src;
  }

  // The function prototype a chunk compiles to here, compiled as load() and exec() do. undefined while its file is
  // still being read, null when there is no such chunk or it doesn't compile.
  chunkProto(chunk) {
    const src = this.chunkSource(chunk);
    if (typeof src !== 'string') return src;
    const { lua, aux, L } = this,
      top = lua.lua_gettop(L);
    try {
      if (chunk[0] === '@') this.load(src, chunk.slice(1), (this.spare ??= this.environment()));
      else if (aux.luaL_loadbuffer(L, this.str(src), null, this.str(chunk)) !== lua.LUA_OK) return null;
      return L.stack[L.top - 1].value?.p || null;
    } catch {
      return null;
    } finally {
      lua.lua_settop(L, top);
    }
  }

  compile(src, name) {
    if (this.compiled?.get(name)?.text === src) return;
    try {
      this.load(src, name, (this.spare ??= this.environment()));
      this.lua.lua_pop(this.L, 1);
    } catch {}
  }

  environment(values = {}) {
    const { lua, aux, L } = this;
    lua.lua_newtable(L);
    const envObject = L.stack[L.top - 1].value,
      hostEntries = new Map();
    lua.lua_newtable(L);
    const metaObject = L.stack[L.top - 1].value;
    lua.lua_pushglobaltable(L);
    lua.lua_setfield(L, -2, this.str('__index'));
    lua.lua_setmetatable(L, -2);
    lua.lua_pushvalue(L, -1);
    lua.lua_setfield(L, -2, this.str('_G'));
    hostEntries.set('_G', envObject);
    lua.lua_pushvalue(L, -1);
    const env = aux.luaL_ref(L, lua.LUA_REGISTRYINDEX);
    lua.lua_newtable(L);
    const loadedObject = L.stack[L.top - 1].value;
    const loaded = aux.luaL_ref(L, lua.LUA_REGISTRYINDEX);
    this.loadedOf.set(env, loaded);
    const require = this.requireFunction(env, loaded);
    this.origins.set(require, { require: { env: envObject, loaded: loadedObject } });
    lua.lua_pushjsfunction(L, require);
    hostEntries.set('require', require);
    lua.lua_setfield(L, -2, this.str('require'));
    for (const k of Object.keys(values)) {
      if (typeof values[k] === 'function' && values[k].__luaName === undefined) values[k].__luaName = k;
      this.push(values[k]);
      hostEntries.set(k, L.stack[L.top - 1].value);
      lua.lua_setfield(L, -2, this.str(k));
    }
    lua.lua_pop(L, 1);
    this.envInfo.set(envObject, { meta: metaObject, loaded: loadedObject, host: hostEntries, ref: env, loadedRef: loaded });
    this.loadedInfo.set(loadedObject, envObject);
    return env;
  }

  requireFunction(env, loaded) {
    const { lua, aux } = this;
    const attempt = this.guard(L2 => {
      lua.lua_settop(L2, 1);
      const name = lua.lua_tojsstring(L2, 1) || '',
        // ../ parts stay a path (require("../../CustomFactionName") reads a file in Data); the host resolves it.
        relative = /(^|[\\/])\.\.[\\/]/.test(name),
        key = name
          .replace(/\.lua$/i, '')
          .replace(relative ? /\\/g : /[\\.]/g, '/')
          .toUpperCase();
      lua.lua_rawgeti(L2, lua.LUA_REGISTRYINDEX, loaded);
      lua.lua_getfield(L2, -1, this.str(key));
      if (lua.lua_type(L2, -1) !== lua.LUA_TNIL) return 1;
      lua.lua_pop(L2, 1);
      const src = this.source(key);
      if (src === undefined) {
        this.need.add(key);
        if (lua.lua_isyieldable(L2)) {
          this.requireWaits++;
          lua.lua_settop(L2, 1);
          return lua.lua_yieldk(L2, 0, 0, attempt);
        }
        return aux.luaL_error(L2, this.str('@@need ' + key));
      }
      if (src === null) return aux.luaL_error(L2, this.str(`module '${name}' not found`));
      lua.lua_pushboolean(L2, true);
      lua.lua_setfield(L2, -2, this.str(key));
      this.load(src, name, env, L2);
      lua.lua_call(L2, 0, 1);
      if (lua.lua_type(L2, -1) === lua.LUA_TNIL) {
        lua.lua_pop(L2, 1);
        lua.lua_pushboolean(L2, true);
      }
      lua.lua_pushvalue(L2, -1);
      lua.lua_setfield(L2, -3, this.str(key));
      return 1;
    });
    return attempt;
  }

  run(src, name, env) {
    const { lua, L } = this;
    if (luaTrace.on) {
      (this.envNames ||= new Map()).set(env, name);
      luaTrace.script(this, 'started', name);
    }
    try {
      this.load(src, name, env);
    } catch (e) {
      if (luaTrace.on) luaTrace.error(this, name, e.message);
      return e.message;
    }
    if (this.guarded(L, () => lua.lua_pcall(L, 0, 0, 0)) !== lua.LUA_OK) {
      const msg = lua.lua_tojsstring(L, -1);
      lua.lua_pop(L, 1);
      if (luaTrace.on) luaTrace.error(this, name, msg);
      return msg;
    }
    return null;
  }
  // Whether a script has a function of this name.
  defines(env, name) {
    const { lua, L } = this;
    lua.lua_rawgeti(L, lua.LUA_REGISTRYINDEX, env);
    lua.lua_getfield(L, -1, this.str(name));
    const found = lua.lua_type(L, -1) === lua.LUA_TFUNCTION;
    lua.lua_pop(L, 2);
    return found;
  }
  call(env, name, ...args) {
    const { lua, L } = this;
    lua.lua_rawgeti(L, lua.LUA_REGISTRYINDEX, env);
    lua.lua_getfield(L, -1, this.str(name));
    lua.lua_remove(L, -2);
    if (lua.lua_type(L, -1) !== lua.LUA_TFUNCTION) {
      lua.lua_pop(L, 1);
      return { ok: false, missing: true };
    }
    lua.lua_pushjsfunction(L, this.where);
    lua.lua_insert(L, -2);
    if (luaTrace.on) luaTrace.event(this, 'call', name, args);
    for (const a of args) this.push(a);
    if (this.guarded(L, () => lua.lua_pcall(L, args.length, 1, -2 - args.length)) !== lua.LUA_OK) {
      const error = lua.lua_tojsstring(L, -1);
      lua.lua_pop(L, 2);
      if (luaTrace.on) luaTrace.error(this, name, error);
      return { ok: false, error };
    }
    const value = this.get(-1);
    lua.lua_pop(L, 2);
    return { ok: true, value };
  }
  callRef(ref, ...args) {
    const { lua, L } = this;
    lua.lua_rawgeti(L, lua.LUA_REGISTRYINDEX, ref.ref);
    if (luaTrace.on) luaTrace.event(this, 'callback', '', args);
    for (const a of args) this.push(a);
    if (this.guarded(L, () => lua.lua_pcall(L, args.length, 1, 0)) !== lua.LUA_OK) {
      const error = lua.lua_tojsstring(L, -1);
      lua.lua_pop(L, 1);
      if (luaTrace.on) luaTrace.error(this, 'a callback', error);
      return { ok: false, error };
    }
    const value = this.get(-1);
    lua.lua_pop(L, 1);
    return { ok: true, value };
  }
  ref(env, name) {
    const { lua, L } = this;
    lua.lua_rawgeti(L, lua.LUA_REGISTRYINDEX, env);
    lua.lua_getfield(L, -1, this.str(name));
    const v = lua.lua_type(L, -1) === lua.LUA_TFUNCTION ? this.get(-1) : null;
    lua.lua_pop(L, 2);
    return v;
  }
  set(env, name, v) {
    const { lua, L } = this;
    lua.lua_rawgeti(L, lua.LUA_REGISTRYINDEX, env);
    this.push(v);
    lua.lua_setfield(L, -2, this.str(name));
    lua.lua_pop(L, 1);
  }
  read(env, name) {
    const { lua, L } = this;
    lua.lua_rawgeti(L, lua.LUA_REGISTRYINDEX, env);
    lua.lua_getfield(L, -1, this.str(name));
    const v = this.get(-1);
    lua.lua_pop(L, 2);
    return v;
  }

  thread(env, name) {
    const { lua, aux, L } = this;
    const co = lua.lua_newthread(L),
      ref = aux.luaL_ref(L, lua.LUA_REGISTRYINDEX);
    lua.lua_rawgeti(co, lua.LUA_REGISTRYINDEX, env);
    lua.lua_getfield(co, -1, this.str(name));
    lua.lua_remove(co, -2);
    if (lua.lua_type(co, -1) !== lua.LUA_TFUNCTION) {
      aux.luaL_unref(L, lua.LUA_REGISTRYINDEX, ref);
      return null;
    }
    if (luaTrace.on) luaTrace.event(this, 'thread', name, []);
    return { co, ref, started: false, name };
  }
  // A new thread that runs the function a LuaRef holds.
  threadOf(fn, name = '') {
    const { lua, aux, L } = this;
    const co = lua.lua_newthread(L),
      ref = aux.luaL_ref(L, lua.LUA_REGISTRYINDEX);
    lua.lua_rawgeti(co, lua.LUA_REGISTRYINDEX, fn.ref);
    if (lua.lua_type(co, -1) !== lua.LUA_TFUNCTION) {
      aux.luaL_unref(L, lua.LUA_REGISTRYINDEX, ref);
      return null;
    }
    return { co, ref, started: false, name };
  }
  limitRun(Lx) {
    const { lua } = this;
    // only the outermost call from JS starts the count: a script calling back in through the game can't reset it
    if (!this.depth) {
      this.steps = 0;
      this.tripped = false;
    }
    this.hook ||= Ls => {
      // once over the limit every instruction fails, so a pcall that catches the error can't loop on
      if (this.tripped) {
        if (lua.lua_gethookcount(Ls) !== 1) lua.lua_sethook(Ls, this.hook, lua.LUA_MASKCOUNT, 1);
        this.limitHit(Ls);
      }
      if (lua.lua_gethookcount(Ls) !== RUN_EVERY) lua.lua_sethook(Ls, this.hook, lua.LUA_MASKCOUNT, RUN_EVERY);
      else if (++this.steps * RUN_EVERY > (this.runLimit || RUN_LIMIT)) {
        this.tripped = true;
        lua.lua_sethook(Ls, this.hook, lua.LUA_MASKCOUNT, 1);
        this.limitHit(Ls);
      }
    };
    lua.lua_sethook(Lx, this.hook, lua.LUA_MASKCOUNT, RUN_EVERY);
  }
  limitHit(Ls) {
    // fengari's yieldable pcall doesn't remember that hooks were on (lua_pcallk sets no CIST_OAH), so a
    // coroutine that caught this error would run on with no hook at all: mark its pcalls as hooked
    for (let ci = Ls.ci; ci; ci = ci.previous) if (ci.callstatus & CIST_YPCALL) ci.callstatus |= CIST_OAH;
    // and an xpcall message handler runs before the error leaves this hook: let the limit reach it too
    Ls.allowhook = 1;
    this.aux.luaL_error(Ls, this.str(TOO_LONG));
  }
  guarded(Lx, fn) {
    this.limitRun(Lx);
    this.depth = (this.depth || 0) + 1;
    try {
      return fn();
    } finally {
      this.depth--;
    }
  }
  resume(t, ...args) {
    const { lua, L } = this;
    let n = 0;
    if (!t.started)
      for (const a of args) {
        this.push(a, t.co);
        n++;
      }
    if (t.isolate) this.isolating.set(t.co, t);
    let status;
    try {
      status = this.guarded(t.co, () => lua.lua_resume(t.co, L, n));
    } finally {
      this.isolating.delete(t.co);
    }
    t.started = true;
    const skipped = t.skipped;
    t.skipped = t.skips = undefined;
    if (status === lua.LUA_YIELD) {
      const value = lua.lua_gettop(t.co) ? this.get(-1, t.co) : undefined;
      lua.lua_settop(t.co, 0);
      return { done: false, value, skipped };
    }
    if (status === lua.LUA_OK) {
      lua.lua_settop(t.co, 0);
      return { done: true, skipped };
    }
    let error = lua.lua_tojsstring(t.co, -1);
    try {
      this.aux.luaL_traceback(L, t.co, this.str(error || ''), 0);
      error = lua.lua_tojsstring(L, -1);
      lua.lua_pop(L, 1);
    } catch {}
    if (luaTrace.on) luaTrace.error(this, t.name || 'a thread', error);
    return { done: true, error, skipped };
  }
  // An error that would end an isolating thread ends one call instead: the innermost call from one chunk into another
  // (a framework calling a plugin's event handler) whose callers are all Lua functions, so the thread can run on from
  // the caller as if that call returned nothing. A mod's broken handler then costs that handler only, not the whole
  // script; a script that runs without errors runs exactly as before, and an error a pcall catches still goes there.
  // Called by fengari with the thread's stack as the error left it; returns the frame to drop, or null.
  isolate(Lx, status) {
    const { lua, L } = this,
      t = this.isolating.get(Lx);
    if (!t || status !== lua.LUA_ERRRUN || this.tripped) return null;
    const msg =
      lua.lua_type(Lx, -1) === lua.LUA_TSTRING
        ? lua.lua_tojsstring(Lx, -1)
        : '(error object is a ' + this.F.to_jsstring(lua.lua_typename(Lx, lua.lua_type(Lx, -1))) + ')';
    if (msg.includes('@@need') || msg.includes(TOO_LONG)) return null;
    const isLua = ci => ci.callstatus & CIST_LUA,
      proto = ci => ci.func.value.p,
      source = ci => (proto(ci).source ? this.F.to_jsstring(proto(ci).source.getstr()) : ''),
      chain = [];
    for (let ci = Lx.ci; ci && ci !== Lx.base_ci; ci = ci.previous) chain.push(ci);
    // every frame from the dropped call's caller out to the thread's start must be Lua: a JS frame can't run on
    let k = chain.length;
    while (k > 0 && isLua(chain[k - 1])) k--;
    let drop = -1;
    for (let i = k; i < chain.length - 1; i++)
      if (source(chain[i]) !== source(chain[i + 1])) {
        drop = i;
        break;
      }
    if (drop < 0 || (t.skips = (t.skips || 0) + 1) > SKIP_LIMIT) return null;
    let text = msg;
    try {
      this.aux.luaL_traceback(L, Lx, this.str(msg), 0);
      text = lua.lua_tojsstring(L, -1);
      lua.lua_pop(L, 1);
    } catch {}
    const b = chain[drop],
      c = chain[drop + 1],
      name = s => s.replace(/^[@=]/, ''),
      line = proto(c).lineinfo?.[c.l_savedpc - 1];
    (t.skipped ||= []).push({
      error: msg,
      text,
      call: name(source(b)) + ':' + proto(b).linedefined,
      from: name(source(c)) + (line ? ':' + line : ''),
    });
    if (luaTrace.on) luaTrace.error(this, (t.name || 'a thread') + ' (call skipped)', text);
    return b;
  }
  // The current value of a script's mode variable, looked up by the names its modes go by: a string field of some
  // table whose sibling field is a table keyed by every name in `names` and by that string (a mode setting next to
  // the table of its modes, as FotR's CategoryFilter keeps ActiveFilter next to CategoryFlags). Walks everything the
  // Lua state can reach; names compare without case; null unless exactly one value is found (upper case).
  modeValue(names, limit = 400000) {
    const { lua, L } = this,
      want = names.map(n => String(n).toUpperCase()),
      text = tv => {
        const bytes = tv.value.getstr();
        let s = '';
        for (let i = 0; i < bytes.length && i < 256; i++) s += String.fromCharCode(bytes[i]);
        return s.toUpperCase();
      },
      isString = tv => !!tv && (tv.type & 15) === lua.LUA_TSTRING,
      seen = new Set(),
      queue = [],
      found = new Set();
    const visit = o => {
      if (o && typeof o === 'object' && !seen.has(o)) seen.add(o), queue.push(o);
    };
    const visitValue = tv => {
      const t = tv && tv.type & 15;
      if (t === lua.LUA_TTABLE || t === lua.LUA_TFUNCTION || t === lua.LUA_TTHREAD || t === lua.LUA_TUSERDATA) visit(tv.value);
    };
    visit(L.l_G.l_registry.value);
    for (let i = 0; i < queue.length && i < limit; i++) {
      const o = queue[i];
      if (o.strong) {
        const entries = [...o.strong.values()],
          strings = entries.filter(e => isString(e.value)).map(e => text(e.value));
        for (const e of entries) {
          visitValue(e.key);
          visitValue(e.value);
          if (!strings.length || (e.value.type & 15) !== lua.LUA_TTABLE) continue;
          const keys = new Set([...e.value.value.strong.values()].filter(x => isString(x.key)).map(x => text(x.key)));
          if (!want.every(n => keys.has(n))) continue;
          for (const s of strings) if (keys.has(s)) found.add(s);
        }
        if (o.metatable) visit(o.metatable);
      } else if (o.stack) for (let j = 0; j < o.top; j++) visitValue(o.stack[j]);
      else if (o.upvals) for (const u of o.upvals) if (u) visitValue(u.v || u);
    }
    return found.size === 1 ? [...found][0] : null;
  }
  // Whether two references hold the same Lua value (each read of a function from Lua makes its own LuaRef).
  sameRef(a, b) {
    if (a === b) return true;
    if (!(a instanceof LuaRef) || !(b instanceof LuaRef) || a.ref === undefined || b.ref === undefined) return false;
    const { lua, L } = this;
    lua.lua_rawgeti(L, lua.LUA_REGISTRYINDEX, a.ref);
    lua.lua_rawgeti(L, lua.LUA_REGISTRYINDEX, b.ref);
    const same = lua.lua_rawequal(L, -1, -2);
    lua.lua_pop(L, 2);
    return !!same;
  }
  free(ref) {
    if (ref instanceof LuaRef) {
      if (ref.ref === undefined) return;
      if (this.held) this.held.unregister(ref);
      const n = ref.ref;
      ref.ref = undefined;
      this.aux.luaL_unref(this.L, this.lua.LUA_REGISTRYINDEX, n);
      return;
    }
    this.aux.luaL_unref(this.L, this.lua.LUA_REGISTRYINDEX, ref);
    const loaded = this.loadedOf.get(ref);
    if (loaded !== undefined) {
      this.loadedOf.delete(ref);
      this.aux.luaL_unref(this.L, this.lua.LUA_REGISTRYINDEX, loaded);
    }
    const name = this.envNames && this.envNames.get(ref);
    if (name !== undefined) {
      this.envNames.delete(ref);
      if (luaTrace.on) luaTrace.script(this, 'ended', name);
    }
  }
}
