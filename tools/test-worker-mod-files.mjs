import assert from 'node:assert/strict';

// The battle threads have no access to the mod folders the player added: they read them through the page. That only
// works when the link to the page is made before the file reader starts, whatever else a thread imports.
const script = process.argv[2];
if (!script) {
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  for (const name of ['spacebattleworker.js', 'carrierworker.js']) {
    const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), name], { encoding: 'utf8' });
    assert.equal(run.status, 0, `${name}\n${run.stdout}${run.stderr}`);
  }
  console.log('The battle threads read the maps of added mods through the page');
} else {
  const MAP = 'DATA\\ART\\MAPS\\MAP_OF_A_MOD.TED',
    CUSTOM_MAP = 'DATA\\CUSTOMMAPS\\CUSTOM_MAP_OF_A_MOD.TED';
  const listeners = [];
  globalThis.WorkerGlobalScope = class {};
  globalThis.self = globalThis;
  globalThis.onmessage = null;
  globalThis.addEventListener = (type, listener) => type === 'message' && listeners.push(listener);
  globalThis.fetch = async () => new Response(null, { status: 404 });
  const answers = {
    meta: () => ({ names: ['A mod'], whole: false }),
    read: ([key]) => (key === MAP || key === CUSTOM_MAP ? new Uint8Array([1, 2, 3]).buffer : undefined)
  };
  globalThis.postMessage = message => {
    if (message.k !== 'vfs') return;
    const result = answers[message.op]?.(message.args);
    queueMicrotask(() => listeners.forEach(listener => listener({ data: { k: 'vfsr', id: message.id, result } })));
  };
  await import('../public/js/game/' + script);
  const { fetchBinary } = await import('../public/js/vfs.js');
  const bytes = await fetchBinary('Data/Art/Maps/map_of_a_mod.ted');
  assert.equal(bytes?.byteLength, 3, 'the map of an added mod is found');
  // A thread never lists the maps, so it does not know that a map is in the folder for custom maps. (These three bytes
  // are no map to read, only a file to find.)
  const { loadMap } = await import('../public/js/ted.js');
  const refusal = name =>
    loadMap(name).then(
      () => '',
      error => error.message
    );
  assert.doesNotMatch(await refusal('CUSTOM_MAP_OF_A_MOD.TED'), /map not found/, 'a map in the folder for custom maps is found');
  assert.match(await refusal('NO_SUCH_MAP.TED'), /map not found/);
  process.exit(0);
}
