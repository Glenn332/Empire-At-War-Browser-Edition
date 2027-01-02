// VR headsets, a test: whether the player turned them on (Options, Tweaks) and whether this browser has one to offer.
// Everything else about them starts here, so with the setting off nothing of it runs (game/headsetbattle.js).
const KEY = 'swr-vr-headset';

const state = { isWanted: false, isFound: false };
try {
  state.isWanted = localStorage.getItem(KEY) === '1';
} catch {}

async function lookForHeadset() {
  const { xr } = navigator;
  state.isFound = !!xr && (await xr.isSessionSupported('immersive-vr').catch(() => false));
  return state.isFound;
}

let isWatching = false;
// Looks for a headset now and whenever one is connected or taken away. The answer also serves battles that start later.
export async function watchHeadset() {
  if (!state.isWanted || !navigator.xr) return false;
  if (!isWatching) {
    isWatching = true;
    navigator.xr.addEventListener?.('devicechange', lookForHeadset);
  }
  return lookForHeadset();
}

export const headsetSetting = () => state.isWanted;

export function setHeadset(isWanted) {
  state.isWanted = isWanted;
  try {
    localStorage.setItem(KEY, isWanted ? '1' : '0');
  } catch {}
  watchHeadset();
}

// Whether the next battle is to be one that can be seen in a headset: drawn with WebGL, which headsets need here.
export const headsetReady = () => state.isWanted && state.isFound;

// A context a headset can be shown from. Asked for later, it can be lost on a computer with two graphics cards.
export function headsetContext(options) {
  const canvas = document.createElement('canvas'),
    context = canvas.getContext('webgl2', { ...options, alpha: false, depth: true, xrCompatible: true });
  return context ? { ...options, canvas, context } : options;
}
