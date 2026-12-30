// The pages load three.js through an import map and the Lua machine as a script. The server uses the same copies.
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

const THREE_ENTRY = new URL('../public/vendor/three/build/three.module.js', import.meta.url).href,
  THREE_ADDONS = new URL('../public/vendor/three/examples/jsm/', import.meta.url).href;
export const FENGARI = new URL('../public/vendor/fengari/fengari-web.js', import.meta.url).href;

export function libraryAddress(specifier) {
  if (specifier === 'three') return THREE_ENTRY;
  return specifier.startsWith('three/addons/') ? THREE_ADDONS + specifier.slice('three/addons/'.length) : null;
}

export function installLibraries() {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const url = libraryAddress(specifier);
      return url ? { url, shortCircuit: true } : nextResolve(specifier, context);
    }
  });
  if (!globalThis.fengari) new Function('window', readFileSync(new URL(FENGARI), 'utf8'))(globalThis);
}
