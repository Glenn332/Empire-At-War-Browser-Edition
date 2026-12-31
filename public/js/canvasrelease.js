// Gives back the memory of a canvas and takes it off the page. The browser would keep that memory until it next clears up,
// which can be several battles later. The HUDs, screens and videos of game/ call this for theirs when
// they close, dds.js and icons.js for the ones they only needed for a moment, and main.js between two scenes.
export function releaseCanvas(canvas) {
  if (!canvas) return;
  try {
    if (canvas.width) canvas.width = 0;
    if (canvas.height) canvas.height = 0;
  } catch {}
  try {
    canvas.remove?.();
  } catch {}
}
