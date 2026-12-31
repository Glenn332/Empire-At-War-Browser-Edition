// What a game page has around it that a server does not: the document, input, sound and drawing. The game classes ask
// globalThis.headlessHost before they build any of it, and get these stand-ins instead: they accept every call, hold
// nothing and draw nothing.
const isWrapper = key => key === Symbol.toPrimitive || key === Symbol.iterator || key === 'then' || key === 'length';

// An object that takes any call, property or assignment and answers with itself. Read as a number it is 0, as a list
// it is empty, and it is never mistaken for a promise.
export const silent = new Proxy(function () {}, {
  get(target, key) {
    if (!isWrapper(key)) return silent;
    if (key === Symbol.toPrimitive) return hint => (hint === 'string' ? '' : 0);
    if (key === Symbol.iterator) return function* () {};
    return key === 'length' ? 0 : undefined;
  },
  set: () => true,
  apply: () => silent,
  construct: () => silent
});

// The same, with real answers for the few things a game does read.
export const withAnswers = own =>
  new Proxy(silent, {
    get: (target, key) => (key in own ? own[key] : silent[key]),
    set: (target, key, value) => ((own[key] = value), true)
  });

// The settings of a page live in its checkboxes and sliders. A server has the ones its owner can choose (modeoptions.mjs),
// as `settingInputs` of the window, and every other setting keeps its default.
const SETTING = /^(opt|gfx)/;

function settingInput(window, id) {
  const value = window.settingInputs?.[id];
  return value === undefined ? null : { value: String(value), checked: value === true };
}

function memoryStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(String(key)) ?? null,
    setItem: (key, value) => void values.set(String(key), String(value)),
    removeItem: key => void values.delete(String(key))
  };
}

const settled = value => () => Promise.resolve(value);
export const silentAudio = withAnswers({ audioXml: settled(null), useAudioMode: settled(null), isVoice: () => false });

// The address the stand-in pages claim to be at: the game asks for its files relative to it.
export const PAGE = 'http://localhost/';

// `window` is the global object to furnish: the process's own, or a frame's (realm.mjs) with the window it is in.
export function installPageStandIns(
  window = globalThis,
  { address = PAGE + 'play.html', parent = window, storage = memoryStorage() } = {}
) {
  const pageEvents = new EventTarget(),
    { href, origin, pathname, hostname, protocol, search } = new URL(address);
  Object.assign(window, {
    window,
    self: window,
    parent,
    // (always hidden: a hidden page steps its battles from a timer instead of from drawn frames)
    document: withAnswers({
      hidden: true,
      getElementById: id => (SETTING.test(id) ? settingInput(window, id) : silent),
      querySelectorAll: () => [],
      pointerLockElement: null,
      hasFocus: () => false
    }),
    location: { search: search ? search + '&nowarm' : '?nowarm', href, origin, pathname, hostname, protocol },
    history: silent,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    focus() {},
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 720,
    localStorage: storage,
    sessionStorage: memoryStorage(),
    matchMedia: () => silent,
    getComputedStyle: () => silent,
    addEventListener: pageEvents.addEventListener.bind(pageEvents),
    removeEventListener: pageEvents.removeEventListener.bind(pageEvents),
    dispatchEvent: pageEvents.dispatchEvent.bind(pageEvents),
    HTMLElement: class {},
    HTMLCanvasElement: class {},
    Element: class {},
    Image: class {
      set src(address) {
        setTimeout(() => this.onerror?.(new Event('error')), 0);
      }
    },
    ImageData: class {
      constructor(data, width, height) {
        Object.assign(this, { data, width, height });
      }
    }
  });
}
