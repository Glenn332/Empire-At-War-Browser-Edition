import { inApp } from '../platform.js';

export const env = { programSources: null, lighting: null, softDepth: { name: 'softDepth' }, soft: true };

const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
export const webkit = /AppleWebKit/.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua);

const DROPPED = 'swr-webgpu-dropped';
const LOSS_REASON = 'swr-webgpu-loss-reason';

const dropped = () => {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(DROPPED) === '1';
  } catch {
    return false;
  }
};

// Keep the last failure for reports and leave the optional 3D backdrop off for
// this session. A retry can then use WebGPU for the game the player chooses.
export function lastGpuLoss() {
  try {
    return sessionStorage.getItem(LOSS_REASON);
  } catch {
    return null;
  }
}

export function gpuFallbackReason() {
  if (!dropped()) return null;
  return lastGpuLoss() || 'Previous device loss';
}

// Only an explicit retry from the menu can undo the fallback. Automatic reloads must keep it.
export function retryMenuGraphics() {
  try {
    sessionStorage.removeItem(DROPPED);
  } catch {}
  window.swrLeaving = true;
  location.reload();
}

export function wantGPU() {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.gpu &&
    !(typeof location !== 'undefined' && /[?&]webgl(&|$)/.test(location.search)) &&
    !dropped()
  );
}

const windowsApp = () => inApp() && /Windows NT/.test(navigator.userAgent);

// GCN 5 has lost the device in both the menu and Galactic Conquest on Windows.
// Choose WebGL before requesting a device, without changing the saved settings.
export function needsWebGL(adapterInfo) {
  return windowsApp() && adapterInfo?.vendor === 'amd' && adapterInfo.architecture === 'gcn-5';
}

export async function gameAdapter(wait = 5000) {
  if (!navigator.gpu) return null;
  let timer;
  try {
    const adapter = await Promise.race([
      navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }),
      new Promise(resolve => {
        timer = setTimeout(() => {
          console.warn('webgpu: no adapter in ' + wait + ' ms');
          resolve(null);
        }, wait);
      })
    ]);
    if (!adapter?.features.has('texture-compression-bc') || needsWebGL(adapter.info)) return null;
    return adapter;
  } finally {
    clearTimeout(timer);
  }
}

// The page chooses the canvas orientation before handing it to the render worker.
// The worker cannot see the desktop app marker on the window.
export async function wantWorkerGPU() {
  if (!wantGPU()) return false;
  return !windowsApp() || !!(await gameAdapter().catch(() => null));
}

let dropping = false;
export function dropGPU(reason = 'Device recovery failed') {
  if (dropping) return;
  dropping = true;
  if (typeof window === 'undefined') {
    postMessage({ gpuLost: true, reason });
    return;
  }
  console.warn('webgpu: the graphics device keeps failing, reloading with WebGL');
  try {
    sessionStorage.setItem(DROPPED, '1');
    sessionStorage.setItem(LOSS_REASON, String(reason).slice(0, 1536));
  } catch {}
  window.swrLeaving = true;
  location.reload();
}
