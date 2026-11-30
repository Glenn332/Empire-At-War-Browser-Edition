import assert from 'node:assert/strict';
import { localFolder } from '../public/js/localfolder.js';

// The server supplies native child paths; the frontend must treat them as opaque.
for (const root of ['/Users/test/Steam Mods/1126880602', '/home/test/Steam Mods/1129810972', 'C:\\Steam Mods\\1126880602']) {
  const sep = root.startsWith('C:') ? '\\' : '/';
  const data = root + sep + 'Data';
  const xml = data + sep + 'Méga files #1.xml';
  const bytes = new TextEncoder().encode('hello');
  const seen = [];
  globalThis.fetch = async (url, options = {}) => {
    const [endpoint, query] = url.split('?');
    const path = new URLSearchParams(query).get('path');
    seen.push(path);
    if (endpoint === 'api/local/list' && path === root) return Response.json([['Data', true, 0, data]]);
    if (endpoint === 'api/local/list' && path === data) return Response.json([['Méga files #1.xml', false, 5, xml]]);
    if (endpoint === 'api/local/file' && path === xml) {
      assert.equal(options.headers.Range, 'bytes=0-4');
      return new Response(bytes);
    }
    return new Response('', { status: 403 });
  };
  const folder = localFolder(root);
  const dir = await folder.getDirectoryHandle('data');
  const file = await dir.getFileHandle('méga files #1.XML');
  assert.equal(await (await file.getFile()).text(), 'hello');
  assert.deepEqual(seen, [root, data, xml]);
}
console.log('local folder native paths and encoded requests: ok');
