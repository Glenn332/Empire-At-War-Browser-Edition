import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

// Synthetic Lua script corpus modeled after Thrawn's Revenge scale:
// 240+ Lua files across nested folders -> 650+ moduleAliases entries.
const scripts = new Map();
const files = [];

const addScript = (path, content) => {
  files.push(path);
  scripts.set(path.replace(/\\/g, '/').toUpperCase(), content);
};

// Build INIT packages (triggers prefetchModules) and multi-segment library/story/AI scripts.
const families = ['EMPIRE', 'REBEL', 'UNDERWORLD', 'EOTH', 'PENTASTAR', 'ZSINJ', 'MALDROOD', 'ERIADU', 'CSA', 'HAPES'];
const subdirs = ['GALACTIC', 'TACTICAL', 'ECONOMY', 'STORY', 'UNITS', 'HEROES'];

for (const fam of families) {
  addScript(`DATA\\SCRIPTS\\LIBRARY\\${fam}\\INIT.LUA`, `return { family = "${fam}" }\n`);
  for (const sub of subdirs) {
    for (let i = 0; i < 4; i++) {
      const modName = `${fam}_${sub}_HANDLER_${i}`;
      const nextMod = `${fam}_${sub}_HANDLER_${(i + 1) % 4}`;
      const path = `DATA\\SCRIPTS\\LIBRARY\\${fam}\\${sub}\\${modName}.LUA`;
      const body = [
        `require("${fam}/${sub}/${nextMod}")`,
        `require("..\\\\..\\\\Custom${fam}")`,
        `local loader = ModContentLoader.get("${sub}_HANDLER_${i}")`,
        `local partial = ModContentLoader.get("LER_${i}")`,
        `local prefixA = "${fam}/${sub}/"`,
        `local prefixB = "${fam}_${sub}_"`,
        `local repeatPrefix = "${fam}_"`,
        `local repeatPrefix2 = "${fam}_"`,
        `local pkgInit = "${fam}"`,
        `local aliasRef = "${nextMod}"`,
        `${modName} = {}`,
        `return ${modName}`
      ].join('\n');
      addScript(path, body);
    }
  }
}

// Root Data Lua files reached via require("../../Custom<FAM>")
for (const fam of families) {
  addScript(`DATA\\CUSTOM${fam}.LUA`, `return { name = "${fam}" }\n`);
}

// Entry story scripts that fan out across the whole corpus
for (let i = 0; i < 4; i++) {
  const fam = families[i];
  addScript(
    `DATA\\SCRIPTS\\STORY\\STORY_SANDBOX_${fam}.LUA`,
    [
      `require("GameScoring")`,
      ...families.map(f => `local p_${f} = "${f}_"`),
      ...families.map(f => `local d_${f} = "${f}/"`),
      ...families.map(f => `local m_${f} = ModContentLoader.get("${f}_GALACTIC_HANDLER_0")`),
      ...families.map(f => `local pkg_${f} = "${f}"`),
      'local dup = "EMPIRE_"',
      'local dup2 = "EMPIRE_"',
      'local dup3 = "EMPIRE_"'
    ].join('\n')
  );
}
addScript('DATA\\SCRIPTS\\GAMEOBJECT\\GAMESCORING.LUA', 'return { scoring = true }\n');

// Edge case: script with ModContentLoader partial suffix and duplicate assignments
addScript(
  'DATA\\SCRIPTS\\STORY\\EDGE_CASE.LUA',
  [
    'require("GAMEOBJECT/GAMESCORING")',
    'local x = ModContentLoader.get("NDLER_3")',
    'local y = "PENTASTAR/HEROES/"',
    'local z = "NONEXISTENT_PREFIX_"',
    'STORY_SANDBOX_EMPIRE = true'
  ].join('\n')
);

// Dynamic content hook so invalidation tests can mutate a script's text.
let overrideText = new Map();
globalThis.fetch = async input => {
  const url = String(input);
  const path = decodeURIComponent(url.replace(/^asset\//, '').split('?')[0])
    .replace(/\//g, '/')
    .toUpperCase();
  const text = overrideText.has(path) ? overrideText.get(path) : scripts.get(path);
  if (text === undefined) return new Response(null, { status: 404 });
  return new Response(new TextEncoder().encode(text), { status: 200 });
};

const { GalacticStoryHost } = await import('../public/js/game/galacticstory.js');
const { provideFile, clearProvided } = await import('../public/js/vfs.js');

const key = s =>
  String(s || '')
    .replace(/\\/g, '/')
    .toUpperCase();
const moduleKey = s => {
  const k = key(s)
    .replace(/\\/g, '/')
    .replace(/\.LUA$/i, '');
  if (!/(^|\/)\.\.\//.test(k)) return k.replace(/\./g, '/');
  const out = ['DATA', 'SCRIPTS', 'LIBRARY'];
  for (const part of k.split('/'))
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  return out[0] === 'DATA' && out[1] === 'SCRIPTS' ? out.slice(2).join('/') : out.join('/');
};

// Verbatim reference implementation from pre-PR main (d2a2ce3)
function runReferencePrefetch(fileList, roots, getText) {
  const index = new Map();
  const prefetchModules = new Map();
  const moduleAliases = new Map();
  for (const path of fileList.slice().sort((a, b) => Number(!/\\LIBRARY\\/i.test(a)) - Number(!/\\LIBRARY\\/i.test(b)))) {
    const parts = key(path)
      .replace(/^.*?\/SCRIPTS\//, '')
      .replace(/\.LUA$/, '')
      .split('/');
    for (let i = 0; i < parts.length; i++) {
      const n = parts.slice(i).join('/');
      if (!index.has(n)) index.set(n, path);
      const aliases = moduleAliases.get(n) || [];
      aliases.push(parts.join('/'));
      moduleAliases.set(n, aliases);
    }
    if (parts.at(-1) === 'INIT')
      for (let i = 0; i < parts.length - 1; i++) {
        const alias = parts.slice(i, -1).join('/'),
          modules = prefetchModules.get(alias) || [];
        modules.push(parts.join('/'));
        prefetchModules.set(alias, modules);
      }
  }
  const seen = new Set();
  const visit = name => {
    const requested = moduleKey(name),
      path = index.get(requested);
    const n = path ? moduleKey(key(path).replace(/^.*?\/SCRIPTS\//, '')) : requested;
    if (seen.has(n)) return;
    seen.add(n);
    if (!path) return;
    const src = getText(path.replace(/\\/g, '/').toUpperCase());
    if (!src) return;
    for (const m of (src || '').matchAll(/require\s*\(?\s*["']([^"']+)["']/g)) visit(m[1]);
    for (const m of (src || '').matchAll(/ModContentLoader\.get\s*\(\s*["']([^"']+)["']/g)) {
      const suffix = '/' + moduleKey(m[1]);
      for (const k of index.keys()) if (k.endsWith(suffix)) visit(k);
    }
    for (const m of (src || '').matchAll(/["']([^"'\r\n]+)["']/g)) {
      const nm = moduleKey(m[1]);
      for (const candidate of moduleAliases.get(nm) || []) visit(candidate);
      for (const candidate of prefetchModules.get(nm) || []) visit(candidate);
      if (/[/_]$/.test(nm))
        for (const [alias, candidates] of moduleAliases) if (alias.startsWith(nm)) for (const candidate of candidates) visit(candidate);
    }
    for (const m of (src || '').matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\s*=/g))
      for (const candidate of moduleAliases.get(moduleKey(m[1])) || []) visit(candidate);
  };
  for (const r of roots) visit(r);
  return { seen, indexSize: index.size, aliasSize: moduleAliases.size };
}

const makeFakeGame = data => ({
  data,
  galaxy: { time: 0, players: [], planets: [], fleets: [] },
  setup: {},
  neutralizePopup: { open() {}, close() {} }
});

const { loadFengari } = await import('../public/js/lua.js');
const fengari = await loadFengari();

const waitForSources = async host => {
  while (host.pending.size > 0) {
    await Promise.all([...host.pending.values()]);
  }
};

const roots = ['STORY_SANDBOX_EMPIRE', 'STORY_SANDBOX_REBEL', 'EDGE_CASE'];
const sharedData = { campaigns: new Map(), routes: new Map(), lines: new Map() };

// 1. Reference (before) timing across 2 galactic entries
const refT0 = performance.now();
const ref1 = runReferencePrefetch(files, roots, p => scripts.get(p));
const refT1 = performance.now();
const ref2 = runReferencePrefetch(files, roots, p => scripts.get(p));
const refT2 = performance.now();

// 2. New implementation (cold entry #1)
const game1 = makeFakeGame(sharedData);
const newT0 = performance.now();
const host1 = new GalacticStoryHost(game1, fengari, files.slice());
for (const r of roots) host1.source(r);
await waitForSources(host1);
const newT1 = performance.now();

// 3. New implementation (warm entry #2, same game.data, fresh files array copy)
const game2 = makeFakeGame(sharedData);
const newT2 = performance.now();
const host2 = new GalacticStoryHost(game2, fengari, files.slice());
for (const r of roots) host2.source(r);
await waitForSources(host2);
const newT3 = performance.now();

// Assert exact parity of every single prefetched script key
const refSorted = [...ref1.seen].sort();
const h1Sorted = [...host1.sources.keys()].sort();
const h2Sorted = [...host2.sources.keys()].sort();

assert.equal(host1.sources.size, ref1.seen.size, `entry #1 count mismatch: ${host1.sources.size} vs ${ref1.seen.size}`);
assert.deepEqual(h1Sorted, refSorted, 'entry #1 prefetched script set must exactly match reference');
assert.deepEqual(h2Sorted, refSorted, 'entry #2 prefetched script set must exactly match reference');
assert.equal(host1.scriptIndex, host2.scriptIndex, 'warm entry #2 must reuse cached scriptIndex');

// 4. Cache invalidation test A: changed files list + updated script content (via vfs.provideFile)
const extraPath = 'DATA\\SCRIPTS\\STORY\\EXTRA_DYNAMIC.LUA';
addScript(extraPath, 'return { extra = true }\n');
const modFiles = files.slice();
provideFile('DATA\\SCRIPTS\\STORY\\EDGE_CASE.LUA', 'require("EXTRA_DYNAMIC")\nreturn {}\n');
const game3 = makeFakeGame(sharedData);
const host3 = new GalacticStoryHost(game3, fengari, modFiles);
host3.source('EDGE_CASE');
await waitForSources(host3);
assert.notEqual(host3.scriptIndex, host1.scriptIndex, 'changed files list must rebuild scriptIndex');
assert.equal(host3.sources.has('STORY/EXTRA_DYNAMIC'), true, 'updated script content must trigger new prefetch');

// 5. Cache invalidation test B: same files list, updated script content (src !== cached.src)
const extra2Path = 'DATA\\SCRIPTS\\STORY\\EXTRA_DYNAMIC_2.LUA';
addScript(extra2Path, 'return { extra2 = true }\n');
const modFiles2 = files.slice();
const game4 = makeFakeGame(sharedData);
const host4 = new GalacticStoryHost(game4, fengari, modFiles2);
host4.source('EDGE_CASE');
await waitForSources(host4);
assert.equal(host4.sources.has('STORY/EXTRA_DYNAMIC_2'), false);

provideFile('DATA\\SCRIPTS\\STORY\\EDGE_CASE.LUA', 'require("EXTRA_DYNAMIC_2")\nreturn {}\n');
const game5 = makeFakeGame(sharedData);
const host5 = new GalacticStoryHost(game5, fengari, modFiles2.slice());
host5.source('EDGE_CASE');
await waitForSources(host5);
assert.equal(host5.scriptIndex, host4.scriptIndex, 'identical files list must reuse scriptIndex');
assert.equal(host5.sources.has('STORY/EXTRA_DYNAMIC_2'), true, 'changed src text must invalidate cached prefetch entry');
clearProvided();

// 6. Cache isolation test: different game.data gets its own index
const otherData = { campaigns: new Map(), routes: new Map(), lines: new Map() };
const host6 = new GalacticStoryHost(makeFakeGame(otherData), fengari, modFiles2.slice());
assert.notEqual(host6.scriptIndex, host5.scriptIndex, 'distinct game.data must have distinct cache entry');

// 7. Report full host timings + reference timing (averaged over 3 cold/warm pairs for stability)
const benchData = { campaigns: new Map(), routes: new Map(), lines: new Map() };
const benchFiles = files.filter(f => f !== extraPath && f !== extra2Path);
const rounds = 3;
let refColdTotal = 0,
  refWarmTotal = 0,
  newColdTotal = 0,
  newWarmTotal = 0;
for (let i = 0; i < rounds; i++) {
  const a0 = performance.now();
  runReferencePrefetch(benchFiles, roots, p => scripts.get(p));
  const a1 = performance.now();
  runReferencePrefetch(benchFiles, roots, p => scripts.get(p));
  const a2 = performance.now();
  refColdTotal += a1 - a0;
  refWarmTotal += a2 - a1;

  const d = { campaigns: new Map(), routes: new Map(), lines: new Map() };
  const b0 = performance.now();
  const hCold = new GalacticStoryHost(makeFakeGame(d), fengari, benchFiles.slice());
  for (const r of roots) hCold.source(r);
  await waitForSources(hCold);
  const b1 = performance.now();
  const hWarm = new GalacticStoryHost(makeFakeGame(d), fengari, benchFiles.slice());
  for (const r of roots) hWarm.source(r);
  await waitForSources(hWarm);
  const b2 = performance.now();
  newColdTotal += b1 - b0;
  newWarmTotal += b2 - b1;
}

const refCold = refColdTotal / rounds,
  refWarm = refWarmTotal / rounds,
  newCold = newColdTotal / rounds,
  newWarm = newWarmTotal / rounds;

console.log(
  JSON.stringify(
    {
      status: 'ok',
      corpus: {
        files: benchFiles.length,
        indexKeys: ref1.indexSize,
        moduleAliases: ref1.aliasSize,
        prefetchedScripts: ref1.seen.size
      },
      before_ref_ms: {
        entry1: +refCold.toFixed(2),
        entry2: +refWarm.toFixed(2),
        total: +(refCold + refWarm).toFixed(2)
      },
      after_full_host_async_ms: {
        entry1_cold: +newCold.toFixed(2),
        entry2_warm: +newWarm.toFixed(2),
        total: +(newCold + newWarm).toFixed(2)
      },
      speedup_entry1_cold: +(refCold / newCold).toFixed(2),
      speedup_entry2_warm: +(refWarm / newWarm).toFixed(2),
      speedup_total: +((refCold + refWarm) / (newCold + newWarm)).toFixed(2)
    },
    null,
    2
  )
);
