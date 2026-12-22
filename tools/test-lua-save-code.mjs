// A save from another player holds Lua state the joiner loads: its functions must be ones this player's own files
// compile to. A changed or added function refuses the save; the genuine save still loads and runs on.
import assert from 'node:assert/strict';
const { LuaVM, loadFengari } = await import('../public/js/lua.js');
const { LuaPersist } = await import('../public/js/luapersist.js');
const F = await loadFengari();

const files = {
  MAIN: `
local Lib = require("Lib")
local step = 10
local message = {name = "Story", event = "Research"}
function FirstField() return (next(message)) end
function Worker()
  local n = 0
  while true do n = n + step; coroutine.yield(Lib.twice(n)) end
end
function Make() local k = 3; Adder = function(x) return x + k end end
`,
  LIB: `
local M = {}
function M.twice(x) return x * 2 end
return M
`
};
const machine = ({ check = true } = {}) => {
  const vm = new LuaVM(F, { source: key => files[key] ?? null });
  const persist = new LuaPersist(vm);
  persist.freezePerms();
  persist.checkCode = () => check;
  return { vm, persist };
};

const A = machine();
const env = A.vm.environment({});
assert.equal(A.vm.run(files.MAIN, 'Main', env), null);
assert.ok(A.vm.call(env, 'Make').ok);
const t = A.vm.thread(env, 'Worker');
A.vm.resume(t);
A.vm.resume(t);
const s = A.persist.begin();
const envEnc = s.enc(A.persist.refValue(env)),
  coEnc = s.enc({ type: 8, value: t.co });
const data = JSON.parse(JSON.stringify(s.end()));
const protos = data.nodes.map((n, i) => [n, i]).filter(([n]) => n.k === 'p');
assert.ok(protos.length >= 4, 'the save holds the functions of both chunks');

// the genuine save loads on a joiner that has never run these scripts, and runs on from where it was
{
  const B = machine();
  const depth = B.vm.lua.lua_gettop(B.vm.L);
  const r = B.persist.restore(structuredClone(data));
  assert.equal(B.vm.lua.lua_gettop(B.vm.L), depth, 'checking leaves the Lua stack as it was');
  const envB = B.persist.newRef(r.value(envEnc));
  const co = { co: r.value(coEnc).value, ref: B.persist.newRef(r.value(coEnc)), started: true };
  assert.deepEqual([A.vm.resume(t).value, B.vm.resume(co).value], [60, 60], 'the coroutine continues the same');
  assert.equal(B.vm.call(envB, 'FirstField').value, A.vm.call(env, 'FirstField').value, 'script messages keep their field order');
  const add = B.vm.call(envB, 'Make');
  assert.ok(add.ok);
}

// The same library may already be loaded under another spelling on the joining machine.
{
  const guest = machine();
  guest.vm.compile(files.LIB, 'lib');
  assert.doesNotThrow(() => guest.persist.restore(structuredClone(data)));
}

const refused = (change, why, what) => {
  const d = structuredClone(data);
  change(d);
  assert.throws(() => machine().persist.restore(d), why, what);
};
const mainWorker = d => d.nodes.find(n => n.k === 'p' && n.src === '@Main' && n.ld > 0 && n.np === 0 && n.code.length > 8);
refused(
  d => {
    const p = mainWorker(d);
    p.kk = p.kk.map(k => (k === 'twice' ? 'rep' : k));
  },
  /game files do not have/,
  'a changed constant'
);
refused(
  d => {
    const p = mainWorker(d);
    p.code = p.code.slice(0, -1) + (p.code.at(-1) === 'A' ? 'B' : 'A');
  },
  /game files do not have/,
  'a changed instruction'
);
refused(
  d => {
    for (const n of d.nodes) if (n.k === 'p' && n.src === '@Lib') n.src = '@Evil';
  },
  /game files do not have/,
  'a function from a script the joiner does not have'
);
refused(
  d => {
    for (const n of d.nodes) if (n.k === 'p' && n.src === '@Lib') n.src = 'return os';
  },
  /game files do not have/,
  'a function compiled from a string'
);
refused(
  d => {
    const [, i] = protos.find(([n]) => n.pp.length);
    d.nodes[i].pp = [i];
  },
  /malformed/,
  'a function nested in itself'
);

// a save from disk is not checked: one written before a mod update still loads
{
  const d = structuredClone(data);
  const p = mainWorker(d);
  p.kk = p.kk.map(k => (k === 'twice' ? 'rep' : k));
  assert.doesNotThrow(() => machine({ check: false }).persist.restore(d));
}
console.log('lua save code ok');
