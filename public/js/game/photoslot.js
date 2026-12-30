// Where the drawing code finds photo mode. photomode.js puts itself here when the page loads it, so that drawing alone
// (tools, workers) needs nothing of the page.
export let photoMode = { isOn: false };

export const setPhotoMode = mode => {
  photoMode = mode;
};
