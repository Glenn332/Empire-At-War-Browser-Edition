// The page storage of the server, kept as files: the saved games, and the keys that let it host its join code again.
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function fileStorage(folder) {
  mkdirSync(folder, { recursive: true });
  const fileOf = key => path.join(folder, encodeURIComponent(key) + '.txt'),
    keys = () =>
      readdirSync(folder)
        .filter(name => name.endsWith('.txt'))
        .map(name => decodeURIComponent(name.slice(0, -4)));
  return {
    get length() {
      return keys().length;
    },
    key: index => keys()[index] ?? null,
    getItem(key) {
      try {
        return readFileSync(fileOf(key), 'utf8');
      } catch {
        return null;
      }
    },
    // (written aside first: a server stopped in the middle keeps the file it had)
    setItem(key, value) {
      const file = fileOf(key);
      writeFileSync(file + '.new', String(value));
      renameSync(file + '.new', file);
    },
    removeItem: key => rmSync(fileOf(key), { force: true })
  };
}
