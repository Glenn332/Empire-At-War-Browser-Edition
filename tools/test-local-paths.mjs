// The app's disk paths in the page: a folder reads its entries at the paths the app names, and
// paths compare by the rules of the system the app runs on (Windows ignores letter case and
// takes / for \, Linux and macOS keep \ as a letter of a name).
import assert from 'node:assert/strict';
import { localFolder, pathKey, samePath, within, baseName } from '../public/js/localfolder.js';

const as = userAgent => Object.defineProperty(globalThis, 'navigator', { value: { userAgent }, configurable: true });
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Edg/131.0.0.0';

// a fake app: lists folders from a table, naming each entry's path the way the app does, or
// (old) only by name, the way apps did before
function app(tree, { old = false } = {}) {
  const asked = [];
  globalThis.fetch = async url => {
    const path = new URL(url, 'http://app/').searchParams.get('path');
    asked.push(path);
    if (!(path in tree)) return { ok: false, status: 403 };
    const list = tree[path].map(([n, dir, at]) => (old ? [n, dir, 0] : [n, dir, 0, at]));
    return { ok: true, json: async () => list };
  };
  return asked;
}

as(LINUX);
{
  const mod = '/media/u/SteamLibrary/steamapps/workshop/content/32470/1125571106';
  const asked = app({
    [mod]: [['Data', true, mod + '/Data']],
    [mod + '/Data']: [['XML', true, mod + '/Data/XML']],
    [mod + '/Data/XML']: []
  });
  const xml = await (await localFolder(mod).getDirectoryHandle('data')).getDirectoryHandle('XML');
  await xml.entries().next();
  assert.deepEqual(asked, [mod, mod + '/Data', mod + '/Data/XML'], 'a folder reads its entries at the paths the app names');
  assert.equal(localFolder(mod).name, '1125571106');
  assert.equal(localFolder('/a/b\\c/').name, 'b\\c', 'a backslash is a letter of a Linux name');
}
{
  const mod = '/home/u/mods/My Mod';
  const asked = app({ [mod]: [['Data', true]], [mod + '/Data']: [] }, { old: true });
  await (await localFolder(mod).getDirectoryHandle('Data')).entries().next();
  assert.deepEqual(asked, [mod, mod + '/Data'], 'an older app that only names entries gets Linux paths joined with /');
}
assert.ok(samePath('/a/Mods/', '/a/Mods'));
assert.ok(!samePath('/a/Mods', '/a/mods'), 'Linux tells letter cases apart');
assert.ok(!samePath('/a/x\\y', '/a/x/y'), 'a backslash is no separator on Linux');
assert.ok(within('/a/ws/123', '/a/ws/'));
assert.ok(!within('/a/ws2/1', '/a/ws'), 'a sibling whose name starts the same is not inside');
assert.ok(!within('/a/ws\\1', '/a/ws'), 'a sibling whose name goes on with a backslash is not inside');
assert.ok(!within('/a/ws', '/a/ws'), 'a folder is not inside itself');
assert.equal(pathKey('/a/b//'), '/a/b/');
assert.equal(baseName('/a/b/'), 'b');

as(WINDOWS);
{
  const mod = 'C:\\Steam\\steamapps\\workshop\\content\\32470\\1125571106\\';
  const asked = app({ [mod]: [['Data', true]], [mod.slice(0, -1) + '\\Data']: [] }, { old: true });
  await (await localFolder(mod).getDirectoryHandle('Data')).entries().next();
  assert.deepEqual(asked, [mod, mod.slice(0, -1) + '\\Data'], 'an older app on Windows gets paths joined with \\');
  assert.equal(localFolder(mod).name, '1125571106');
}
assert.ok(samePath('C:\\Steam\\Mods', 'c:/steam/mods/'), 'Windows ignores letter case and takes / for \\');
assert.ok(within('C:\\ws\\1', 'c:/WS'));
assert.ok(!within('C:\\ws2\\1', 'C:\\ws'));
assert.equal(baseName('C:/Games/Mods/x\\'), 'x');

console.log('local paths: ok');
