// The frames a game opens (a campaign, its battles, the second front of a Planetary battle), each in a realm of its own.
import { Realm } from './realm.mjs';
import { PAGE, silent, withAnswers } from './standins.mjs';

const SITE = new URL('../public/', import.meta.url).href;
const BOOT = new URL('./frameboot.mjs', import.meta.url).href;

// The game puts some addresses together from its own scripts' place, which here is a folder and not the page's site.
const pageAddress = source => (source.startsWith(SITE) ? PAGE + source.slice(SITE.length) : new URL(source, PAGE).href);

function gameFrame(parent) {
  const listeners = new EventTarget();
  let source = '',
    realm = null;
  const unload = () => {
    realm?.close();
    realm = null;
  };
  const load = async () => {
    unload();
    if (!source || source === 'about:blank') return listeners.dispatchEvent(new Event('load'));
    const opened = (realm = new Realm({ address: pageAddress(source), parent, threads: globalThis.Worker }));
    installFrames(opened.window);
    try {
      await (await opened.import(BOOT)).boot();
      listeners.dispatchEvent(new Event('load'));
    } catch (error) {
      if (!opened.closed) (globalThis.gameFailed || console.error)(error);
    }
  };
  let waiting = false;
  return withAnswers({
    style: {},
    addEventListener: listeners.addEventListener.bind(listeners),
    removeAttribute() {},
    remove: unload,
    get contentWindow() {
      return realm?.window ?? null;
    },
    get src() {
      return source;
    },
    // (the address may be put together in steps before the frame is on the page)
    set src(address) {
      source = String(address);
      if (waiting) return;
      waiting = true;
      setTimeout(() => {
        waiting = false;
        load();
      }, 0);
    }
  });
}

export function installFrames(window) {
  window.document.createElement = kind => (kind === 'iframe' ? gameFrame(window) : silent);
}
