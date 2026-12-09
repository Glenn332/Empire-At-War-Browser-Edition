// The Lua sandbox: no way out to the network or the host, and a script that never ends can't keep the page.
import assert from 'node:assert/strict';
const { LuaVM, loadFengari } = await import('../public/js/lua.js');
const F = await loadFengari();

const vm = new LuaVM(F, { source: () => null });
vm.runLimit = 3e6;
const env = vm.environment({});
const value = code => {
  assert.equal(vm.run(`function Probe() ${code} end`, 'probe', env), null);
  const r = vm.call(env, 'Probe');
  assert.ok(r.ok, r.error);
  return r.value;
};

for (const name of [
  'loadfile',
  'dofile',
  'io',
  'debug.sethook',
  'debug.gethook',
  'debug.getregistry',
  'debug.setmetatable',
  'debug.getupvalue',
  'debug.debug',
  'package.loadlib',
  'package.searchpath',
  'os.execute',
  'os.exit',
  'os.remove',
  'os.getenv'
])
  assert.equal(value(`return type(${name}) == "nil"`), true, name + ' is out of reach');
assert.equal(value('return type(debug.traceback) == "function" and type(os.time) == "function" and type(os.clock) == "function"'), true);

// an error still carries its traceback
vm.run('function Fails() error("boom") end', 'fails', env);
const failed = vm.call(env, 'Fails');
assert.equal(failed.ok, false);
assert.match(failed.error, /boom/);
assert.match(failed.error, /traceback/);

const stops = (code, what) => {
  vm.run(`function Spin() ${code} end`, 'spin', env);
  const t0 = Date.now(),
    r = vm.call(env, 'Spin');
  assert.equal(r.ok, false, what);
  assert.match(r.error, /ran too long/, what);
  assert.ok(Date.now() - t0 < 20000, what + ' ends soon after the limit');
  assert.equal(value('local n = 0 for i = 1, 1000 do n = n + i end return n'), 500500, 'the next call runs normally after ' + what);
};
stops('while true do end', 'a plain endless loop');
stops('while true do pcall(function() while true do end end) end', 'an endless loop that catches the limit error');
stops('local n = 0 while true do local ok = pcall(error, "x") n = n + 1 end', 'an endless loop of pcalls');
stops(
  'local f = coroutine.wrap(function() while true do pcall(function() while true do end end) end end) f()',
  'an endless loop in a coroutine that catches the limit error'
);
stops('while true do xpcall(function() while true do end end, function(e) while true do end end) end', 'an endless error handler');

// a thread that yields keeps its full budget per resume
vm.run('function Ticker() local n = 0 while true do for i = 1, 1000 do n = n + 1 end coroutine.yield(n) end end', 'ticker', env);
const t = vm.thread(env, 'Ticker');
for (let i = 0; i < 5; i++) assert.equal(vm.resume(t).done, false);

// one library call can't build a huge string or run a pattern for minutes: both end in an error the script can catch
const refused = (code, why, what) => {
  const t0 = Date.now(),
    msg = value(`local ok, e = pcall(function() ${code} end) return ok and "ran" or tostring(e)`);
  assert.match(msg, why, what);
  assert.ok(Date.now() - t0 < 5000, what + ' ends quickly');
};
refused('return string.rep("x", 64 * 1024 * 1024)', /too large/, 'string.rep past the cap');
refused('return string.rep("x", 1024, "yy")', /^ran$/, 'a small string.rep');
refused('local s = string.rep("x", 8 * 1024 * 1024) return s .. s .. "x"', /overflow/, 'concatenation past the cap');
refused('local s = string.rep("x", 1024 * 1024) return (string.gsub(s, "x", s))', /too large/, 'gsub output past the cap');
refused('local s = string.rep("x", 1024 * 1024) local t = {} for i = 1, 20 do t[i] = s end return table.concat(t)', /too large/, 'table.concat past the cap');
refused('return string.find(string.rep("a", 26), string.rep("a*", 26) .. "b")', /pattern too complex/, 'a backtracking pattern');
refused('for w in string.gmatch(string.rep("a", 40), string.rep("a*", 20) .. "b") do end', /pattern too complex/, 'a backtracking gmatch');
assert.equal(value('return (string.gsub(string.rep("ab", 50000), "a(b)", "%1"))'), 'b'.repeat(50000), 'ordinary gsub over 100k chars');
assert.equal(value('return select(2, string.gsub(string.rep("word ", 200000), "%a+", ""))'), 200000, 'ordinary pattern over 1M chars');

// an engine object hands Lua only its script functions: not its own fields that lead to raw game objects, not what it
// inherits, and data fields only as data, with no function of the page in them
let reached = 0;
const secret = () => (reached++, 'page');
class Shell {
  Inherited() {
    return secret();
  }
}
const engine = Object.assign(new Shell(), {
  __wrap: true,
  __name: 'Unit',
  __entity: { world: { send: secret } },
  _hidden: secret,
  Get_Id: () => 7,
  Data: { list: [1, 2, { deep: secret, n: 3 }], call: secret, name: 'x' },
  Thing: new Map([['a', secret]]),
  Get_Map: () => new Map([['a', 1]]),
  Get_World: () => ({ send: secret, n: 1 })
});
const benv = vm.environment({ U: engine });
const bvalue = code => {
  assert.equal(vm.run(`function Probe() ${code} end`, 'probe', benv), null);
  const r = vm.call(benv, 'Probe');
  assert.ok(r.ok, r.error);
  return r.value;
};
assert.equal(bvalue('return U.Get_Id()'), 7, 'a script function');
assert.equal(bvalue('return U.__entity'), undefined, 'an engine field holding a game object');
assert.equal(bvalue('return U._hidden'), undefined, 'a field whose name starts with _');
assert.equal(bvalue('return U.Inherited'), undefined, 'an inherited method');
assert.equal(bvalue('return U.constructor'), undefined, 'the constructor');
assert.equal(bvalue('return U.toString'), undefined, 'Object.prototype');
assert.equal(bvalue('return type(U.Data.call)'), 'nil', 'a function in a data field');
assert.equal(bvalue('return type(U.Data.list[3].deep)'), 'nil', 'a function deep in a data field');
assert.equal(bvalue('return U.Data.list[3].n + U.Data.list[2] .. U.Data.name'), '5x', 'the data itself');
assert.equal(bvalue('return next(U.Thing) == nil and next(U.Get_Map()) == nil'), true, 'a Map is no way in');
assert.equal(bvalue('local w = U.Get_World() return type(w.send) == "function" and w.n'), 1, 'a record the engine builds keeps its functions');
{
  let got;
  const probe = vm.environment({ Take: t => ((got = t), 0) });
  vm.run('function P() return Take({ __proto__ = { polluted = 1 }, a = 1 }) end', 'p', probe);
  vm.call(probe, 'P');
  assert.equal(Object.getPrototypeOf(got), Object.prototype, 'a __proto__ key stays data');
  assert.equal(got.polluted, undefined);
  assert.deepEqual(got.__proto__, { polluted: 1 });
}
assert.throws(() => vm.member(engine, '__entity'), /no function/);
assert.throws(() => vm.member(engine, 'Inherited'), /no function/);
assert.equal(reached, 0, 'no page function was reached');
console.log('lua sandbox ok');
