// A story thread whose call into another chunk fails skips that call and runs on (a mod's broken event handler
// costs that handler only); pcall, threads that don't isolate, and errors with no such call behave as before.
import assert from 'node:assert/strict';
const { LuaVM, loadFengari } = await import('../public/js/lua.js');
const F = await loadFengari();

const modules = {
  // a framework that calls the handlers plugins subscribe, as deepcore's Observable does
  BUS: `local Bus = { list = {} }
function Bus.subscribe(f, arg) table.insert(Bus.list, { f = f, arg = arg }) end
function Bus.notify(...)
  for _, h in ipairs(Bus.list) do
    if h.arg then h.f(h.arg, unpack(arg)) else h.f(unpack(arg)) end
  end
end
function Bus.count() local n = 0 for _ in pairs(Bus.list) do n = n + 1 end return n end
return Bus`,
  // a plugin with a handler that fails like Heroes Respawn's spawn_regime_heroes (pairs on a missing set)
  PLUGIN: `local sets = { JAX = { a = 1 } }
local P = {}
function P.spawn(regime)
  Log = Log .. "spawn;"
  for _, v in pairs(sets[regime]) do Log = Log .. "hero;" end
  Log = Log .. "after;"
end
function P.handler(self, regime) self:spawn(regime) Log = Log .. "handled;" end
function P.make() local o = { spawn = function(_, r) P.spawn(r) end } return o end
function P.yields(regime) Log = Log .. "wait;" coroutine.yield() P.spawn(regime) end
function P.caught(regime)
  local ok, e = pcall(P.spawn, regime)
  Log = Log .. (ok and "ok;" or "caught;")
  CaughtError = e
end
return P`,
};
const vm = new LuaVM(F, { source: key => modules[key] ?? null });
// story scripts run with the engine's pairs
vm.pairsLua50();

const story = (body, isolate = true) => {
  const env = vm.environment({});
  assert.equal(vm.run(`Log = "" Bus = require("Bus") P = require("Plugin") ` + body, 'story', env), null);
  const t = vm.thread(env, 'main');
  t.isolate = isolate;
  return { env, t };
};
const run = (t, max = 10) => {
  const skipped = [];
  let r;
  for (let i = 0; i < max; i++) {
    r = vm.resume(t);
    if (r.skipped) skipped.push(...r.skipped);
    if (r.done) break;
  }
  return { r, skipped };
};

// 1. the failing handler is skipped, the next handler and the rest of the thread still run
{
  const { env, t } = story(`function main()
  Bus.list = {}
  Bus.subscribe(P.handler, P.make())
  Bus.subscribe(function(r) Log = Log .. "second;" end)
  Bus.notify("CARNOR")
  Log = Log .. "end;"
  Count = Bus.count()
end`);
  const { r, skipped } = run(t);
  assert.ok(!r.error, r.error);
  assert.equal(r.done, true);
  assert.equal(vm.read(env, 'Log'), 'spawn;second;end;');
  assert.equal(vm.read(env, 'Count'), 2, 'the framework function goes on normally afterwards');
  assert.equal(skipped.length, 1);
  assert.match(skipped[0].error, /bad argument #1 to 'pairs' \(table expected, got nil\)/);
  assert.match(skipped[0].text, /stack traceback/);
  assert.match(skipped[0].from, /^Bus:/);
}

// 2. working handlers run exactly as before
{
  const { env, t } = story(`function main()
  Bus.list = {}
  Bus.subscribe(P.handler, P.make())
  Bus.notify("JAX")
  Log = Log .. "end;"
end`);
  const { r, skipped } = run(t);
  assert.ok(!r.error && r.done);
  assert.equal(skipped.length, 0);
  assert.equal(vm.read(env, 'Log'), 'spawn;hero;after;handled;end;');
}

// 3. a pcall still catches the error where the script put it
{
  const { env, t } = story(`function main()
  Bus.list = {}
  Bus.subscribe(P.caught)
  Bus.notify("CARNOR")
  Log = Log .. "end;"
end`);
  const { r, skipped } = run(t);
  assert.ok(!r.error && r.done);
  assert.equal(skipped.length, 0);
  assert.equal(vm.read(env, 'Log'), 'spawn;caught;end;');
  assert.match(vm.read(env, 'CaughtError'), /table expected, got nil/);
}

// 4. a handler that yielded before failing: the skip works after the resume too
{
  const { env, t } = story(`function main()
  Bus.list = {}
  Bus.subscribe(P.yields)
  Bus.subscribe(function(r) Log = Log .. "second;" end)
  Bus.notify("CARNOR")
  Log = Log .. "end;"
end`);
  const { r, skipped } = run(t);
  assert.ok(!r.error && r.done);
  assert.equal(skipped.length, 1);
  assert.equal(vm.read(env, 'Log'), 'wait;spawn;second;end;');
}

// 5. a thread that doesn't isolate ends as before
{
  const { env, t } = story(
    `function main()
  Bus.list = {}
  Bus.subscribe(P.handler, P.make())
  Bus.notify("CARNOR")
  Log = Log .. "end;"
end`,
    false
  );
  const { r } = run(t);
  assert.equal(r.done, true);
  assert.match(r.error, /table expected, got nil/);
  assert.equal(vm.read(env, 'Log'), 'spawn;');
}

// 6. an error in the script's own chunk with no call from another chunk ends it as before
{
  const { env, t } = story(`function main()
  Log = Log .. "start;"
  local x = nil
  Log = Log .. x.y
end`);
  const { r, skipped } = run(t);
  assert.equal(r.done, true);
  assert.match(r.error, /attempt to index/);
  assert.equal(skipped.length, 0);
}

// 7. an error that recurs without a yield stops at the skip limit or the run limit, not in an endless loop
{
  const { t } = story(`function main()
  Bus.list = {}
  Bus.subscribe(function(r) local q = nil; return q.z end)
  while true do Bus.notify("x") end
end`);
  const { r } = run(t, 1);
  assert.equal(r.done, true);
  assert.ok(r.error);
}

// 8. a failing __index metamethod from another chunk gives nil to the reading instruction, and locals the dropped
//    frames captured stay valid in closures made before the error
{
  modules.META = `local M = {}
function M.wrap() return setmetatable({}, { __index = function(t, k) error("no field " .. k) end }) end
function M.keep(t) local v = 7 Keep = function() return v end; local n = nil; return n.x end
return M`;
  const { env, t } = story(`function main()
  local M = require("Meta")
  local o = M.wrap()
  local got = o.missing
  Log = Log .. tostring(got) .. ";"
  local r = M.keep()
  Log = Log .. tostring(r) .. ";" .. Keep() .. ";"
end`);
  const { r, skipped } = run(t);
  assert.ok(!r.error, r.error);
  assert.equal(skipped.length, 2);
  assert.equal(vm.read(env, 'Log'), 'nil;nil;7;');
}

// 9. pairs on a non-table gives Lua's message to a plain call too
{
  const env = vm.environment({});
  const res = vm.run('local ok, e = pcall(function() for k in pairs(nil) do end end) Msg = e', 'msg', env);
  assert.equal(res, null);
  assert.match(vm.read(env, 'Msg'), /bad argument #1 to 'pairs' \(table expected, got nil\)/);
}

// 10. a plugin update reached through tail calls in the framework (deepcore's plugin_updatecycle): only it is skipped
{
  modules.CYCLE = `local C = {}
function C.step(p) p:update() Log = Log .. "after;" end
function C.run(p) return C.step(p) end
return C`;
  const { env, t } = story(`function main()
  local C = require("Cycle")
  local plugin = { update = function(self) local names = {} Log = Log .. "upd;" Log = Log .. names.x .. ";" end }
  for i = 1, 2 do C.run(plugin) end
  Log = Log .. "end;"
end`);
  const { r, skipped } = run(t);
  assert.ok(!r.error, r.error);
  assert.equal(skipped.length, 2);
  assert.equal(vm.read(env, 'Log'), 'upd;after;upd;after;end;');
}

// 11. a vararg function's arg table walks 1..n then n, as Lua 5.0 builds it (deepcore's serializer writes numbered
//     entries in pairs order: TR's six-argument REGISTER_DATE_TIMER came out shuffled)
{
  const env = vm.environment({});
  const res = vm.run(
    `local function order(...) local s = "" for k in pairs(arg) do s = s .. tostring(k) .. " " end return s end
Out = order("a", 0, 6, "b", "c", {1}) .. "| " .. order() .. "| " .. order(1, nil, 3)`,
    'args',
    env
  );
  assert.equal(res, null);
  assert.equal(vm.read(env, 'Out'), '1 2 3 4 5 6 n | n | 1 3 n ');
}

console.log('ok');
