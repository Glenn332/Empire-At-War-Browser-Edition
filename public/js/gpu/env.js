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

// What the page still does before the fallback loads it again, such as saving the game. It gets a limited time, and
// the page is loaded again however it ends.
const BEFORE_RELOAD_MS = 20000;
let beforeReload = null;
export function beforeFallbackReload(task) {
  beforeReload = task;
}

async function finishBeforeReload() {
  let timer;
  const limit = new Promise(resolve => (timer = setTimeout(resolve, BEFORE_RELOAD_MS)));
  try {
    await Promise.race([beforeReload(), limit]);
  } catch (error) {
    console.warn('webgpu: the game could not be kept for the reload', error);
  }
  clearTimeout(timer);
}

let dropping = false;
export async function dropGPU(reason = 'Device recovery failed') {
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
  if (beforeReload) await finishBeforeReload();
  window.swrLeaving = true;
  location.reload();
}
