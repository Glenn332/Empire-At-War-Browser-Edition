const STORAGE_KEY = 'swr-raw-mouse-input';
let enabled = false;
try {
  enabled = localStorage.getItem(STORAGE_KEY) === '1';
} catch {}

export function rawMouseInput() {
  return enabled;
}

export function setRawMouseInput(checked) {
  enabled = checked;
  try {
    localStorage.setItem(STORAGE_KEY, checked ? '1' : '0');
  } catch {}
}

// Other open battles and the galaxy map can share the setting across frames.
if (typeof window !== 'undefined')
  window.addEventListener('storage', event => {
    if (event.key === STORAGE_KEY || event.key === null) enabled = event.newValue === '1';
  });

export async function lockMouse(element) {
  if (!element?.requestPointerLock || document.pointerLockElement === element) return;
  if (enabled) {
    try {
      await element.requestPointerLock({ unadjustedMovement: true });
      return;
    } catch (error) {
      // Only retry when the platform rejects raw input. Respect a denied capture.
      if (error?.name !== 'NotSupportedError') return;
    }
  }
  try {
    await element.requestPointerLock();
  } catch {}
}
