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

export async function lockBattlefrontMouse(canvas) {
  if (!canvas?.requestPointerLock || document.pointerLockElement === canvas) return;
  if (enabled) {
    try {
      await canvas.requestPointerLock({ unadjustedMovement: true });
      return;
    } catch (error) {
      // Only retry when the platform rejects raw input. Respect a denied capture.
      if (error?.name !== 'NotSupportedError') return;
    }
  }
  try {
    await canvas.requestPointerLock();
  } catch {}
}
