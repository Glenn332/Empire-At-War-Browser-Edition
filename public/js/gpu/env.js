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

export function gpuFallbackReason() {
  if (!dropped()) return null;
  try {
    return sessionStorage.getItem(LOSS_REASON) || 'Previous device loss';
  } catch {
    return 'Previous device loss';
  }
}

// Only an explicit retry from the menu can undo the fallback. Automatic reloads must keep it.
export function retryMenuGraphics() {
  try {
    sessionStorage.removeItem(DROPPED);
    sessionStorage.removeItem(LOSS_REASON);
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
    sessionStorage.setItem(LOSS_REASON, String(reason).slice(0, 512));
  } catch {}
  window.swrLeaving = true;
  location.reload();
}
