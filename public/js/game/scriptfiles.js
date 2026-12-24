// The Lua files of the game and its mods, by the names scripts call each other.
const REQUIRED = /require\s*\(?\s*["']([^"']+)["']/g;
export const moduleName = name =>
  name
    .replace(/\.lua$/i, '')
    .replace(/[\\.]/g, '/')
    .toUpperCase();

// Every script under each name it can be asked for: with its folders, or without some of them. Those of the library win.
export function scriptIndex(files) {
  const index = new Map(),
    order = file => (/\\LIBRARY\\/.test(file) ? 0 : 1);
  for (const file of files.slice().sort((a, b) => order(a) - order(b))) {
    const parts = file
      .replace(/^.*?\\SCRIPTS\\/, '')
      .replace(/\.LUA$/, '')
      .split('\\');
    for (let first = 0; first < parts.length; first++) {
      const name = parts.slice(first).join('/');
      if (!index.has(name)) index.set(name, file);
    }
  }
  return index;
}

export const requiredBy = text => [...(text || '').matchAll(REQUIRED)].map(match => moduleName(match[1]));
