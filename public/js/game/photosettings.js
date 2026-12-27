// What the player sets in photo mode, and the rows its panel shows. The look, the shape and the size are kept for the
// next time; where the camera is, its lens and what it is focused on belong to the picture.
import { ownText } from '../ownlabels.js';
import { LENS } from './photocamera.js';

const STORE = 'swr-photo-mode';
const NEUTRAL = [0.5, 0.5, 0.5];

// How a filter changes the picture: saturation and contrast on top of the player's own, and the colours the dark and
// the light parts take.
export const FILTERS = [
  { id: 'none', name: () => ownText('None') },
  { id: 'cinema', name: () => ownText('Cinema'), contrast: 1.1, saturation: 0.95, toning: 0.22, shade: [0.32, 0.52, 0.68], light: [0.66, 0.54, 0.38] },
  { id: 'holo', name: () => ownText('Hologram'), contrast: 1.15, saturation: 0, toning: 0.75, shade: [0.3, 0.42, 0.66], light: [0.32, 0.6, 0.86] },
  { id: 'mono', name: () => ownText('Black and white'), contrast: 1.12, saturation: 0 },
  { id: 'old', name: () => ownText('Old film'), contrast: 0.92, saturation: 0.55, toning: 0.35, shade: [0.58, 0.5, 0.42], light: [0.64, 0.54, 0.36] },
  { id: 'cold', name: () => ownText('Cold'), contrast: 1.04, saturation: 0.8, toning: 0.24, shade: [0.4, 0.5, 0.66], light: [0.44, 0.52, 0.6] },
  { id: 'warm', name: () => ownText('Warm'), contrast: 1.02, saturation: 1.05, toning: 0.24, shade: [0.58, 0.48, 0.42], light: [0.62, 0.53, 0.38] },
  { id: 'vivid', name: () => ownText('Vivid'), contrast: 1.12, saturation: 1.35 }
];
export const SHAPES = [
  { id: 'window', name: () => ownText('Whole screen'), aspect: 0 },
  { id: 'cinema', name: () => '21:9', aspect: 21 / 9 },
  { id: 'wide', name: () => '16:9', aspect: 16 / 9 },
  { id: 'classic', name: () => '4:3', aspect: 4 / 3 },
  { id: 'square', name: () => '1:1', aspect: 1 },
  { id: 'portrait', name: () => '4:5', aspect: 4 / 5 },
  { id: 'phone', name: () => '9:16', aspect: 9 / 16 }
];
export const GUIDES = [
  { id: 'none', name: () => ownText('Off') },
  { id: 'thirds', name: () => ownText('Thirds') },
  { id: 'cross', name: () => ownText('Centre') }
];
// longest: pixels along the longer side, 0 for what the screen shows
export const SIZES = [
  { id: 'screen', name: () => ownText('As on the screen'), longest: 0 },
  { id: 'hd', name: () => 'Full HD', longest: 1920 },
  { id: '4k', name: () => '4K', longest: 3840 },
  { id: '8k', name: () => '8K', longest: 7680 }
];
const LISTS = { filter: FILTERS, shape: SHAPES, guides: GUIDES, size: SIZES };

const START = {
  fov: 50, roll: 0, follow: false,
  blur: 0, focus: 500,
  speed: 100,
  pace: 100, glide: 25,
  filter: 'none', exposure: 0, contrast: 0, saturation: 0, warmth: 0, vignette: 0, grain: 0,
  shape: 'window', guides: 'none', size: '4k'
};
const KEPT = ['pace', 'glide', 'filter', 'exposure', 'contrast', 'saturation', 'warmth', 'vignette', 'grain', 'shape', 'guides', 'size'];

const percent = value => `${Math.round(value)}%`,
  signed = value => (value > 0 ? '+' : '') + Math.round(value),
  degrees = value => `${Math.round(value)}°`;

// The rows of the panel. A row with a list goes through its entries, one with a range is a slider, the rest are on or off.
// isCurved: the slider's steps grow with the value. when: the row is only there then.
export const GROUPS = [
  {
    title: () => ownText('Camera'),
    rows: [
      { id: 'fov', name: () => ownText('Field of view'), range: [LENS.narrowest, LENS.widest, 1], show: degrees },
      { id: 'roll', name: () => ownText('Roll'), range: [-180, 180, 1], show: degrees },
      { id: 'pace', name: () => ownText('Flying speed'), range: [5, 1000, 1], isCurved: true, show: percent },
      { id: 'glide', name: () => ownText('Glide'), range: [0, 100, 5], show: percent },
      { id: 'follow', name: () => ownText('Follow the unit in focus') }
    ]
  },
  {
    title: () => ownText('Focus'),
    rows: [
      { id: 'blur', name: () => ownText('Background blur'), range: [0, 100, 1], show: percent },
      { id: 'focus', name: () => ownText('Focus distance'), range: [10, 20000, 1], isCurved: true, show: value => String(Math.round(value)) }
    ]
  },
  {
    title: () => ownText('Look'),
    rows: [
      { id: 'filter', name: () => ownText('Filter'), list: FILTERS },
      { id: 'exposure', name: () => ownText('Exposure'), range: [-100, 100, 5], show: signed },
      { id: 'contrast', name: () => ownText('Contrast'), range: [-100, 100, 5], show: signed },
      { id: 'saturation', name: () => ownText('Colour'), range: [-100, 100, 5], show: signed },
      { id: 'warmth', name: () => ownText('Warmth'), range: [-100, 100, 5], show: signed },
      { id: 'vignette', name: () => ownText('Dark corners'), range: [0, 100, 5], show: percent },
      { id: 'grain', name: () => ownText('Film grain'), range: [0, 100, 5], show: percent }
    ]
  },
  {
    title: () => ownText('Picture'),
    rows: [
      { id: 'shape', name: () => ownText('Shape'), list: SHAPES },
      { id: 'guides', name: () => ownText('Guide lines'), list: GUIDES },
      { id: 'size', name: () => ownText('Size'), list: SIZES }
    ]
  },
  {
    title: () => ownText('Battle'),
    rows: [{ id: 'speed', name: () => ownText('Battle speed'), range: [5, 400, 5], show: percent, when: photo => !photo.isShared }]
  }
];

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));

export class PhotoSettings {
  constructor() {
    this.values = { ...START, ...this.kept() };
  }

  kept() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORE) || '{}'),
        fits = id => (LISTS[id] ? LISTS[id].some(entry => entry.id === stored[id]) : Number.isFinite(stored[id]));
      return Object.fromEntries(KEPT.filter(fits).map(id => [id, stored[id]]));
    } catch {
      return {};
    }
  }

  store() {
    try {
      localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(KEPT.map(id => [id, this.values[id]]))));
    } catch {}
  }

  set(row, value) {
    this.values[row.id] = row.range ? clamp(value, row.range[0], row.range[1]) : value;
    if (KEPT.includes(row.id)) this.store();
  }

  // One step up or down; a list goes round.
  step(row, direction) {
    const value = this.values[row.id];
    if (row.list) {
      const at = row.list.findIndex(entry => entry.id === value);
      return row.list[(at + direction + row.list.length) % row.list.length].id;
    }
    if (!row.range) return !value;
    const [, , step] = row.range;
    return row.isCurved ? value * 1.08 ** direction : value + step * direction;
  }

  reset() {
    Object.assign(this.values, Object.fromEntries(KEPT.map(id => [id, START[id]])), { blur: START.blur, roll: START.roll, follow: START.follow });
    this.store();
  }

  entry(id) {
    return LISTS[id].find(entry => entry.id === this.values[id]);
  }

  // What the darkroom pass is set to, see photolens.js.
  get look() {
    const { values } = this,
      filter = this.entry('filter');
    return {
      exposure: values.exposure / 40,
      contrast: (1 + values.contrast / 200) * (filter.contrast ?? 1),
      saturation: (1 + values.saturation / 100) * (filter.saturation ?? 1),
      warmth: values.warmth / 100,
      vignette: (values.vignette / 100) * 0.95,
      grain: (values.grain / 100) * 0.35,
      toning: filter.toning ?? 0,
      shade: filter.shade ?? NEUTRAL,
      light: filter.light ?? NEUTRAL
    };
  }
}
