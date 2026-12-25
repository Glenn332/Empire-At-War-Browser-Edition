// Shrink a canvas's backing store to 0x0 and detach it so GPU/IOSurface memory is released immediately
// instead of waiting for GC across scene transitions.
export function releaseCanvas(cv) {
  if (!cv) return;
  try {
    if (cv.width) cv.width = 0;
    if (cv.height) cv.height = 0;
  } catch {}
  try {
    cv.remove?.();
  } catch {}
}
