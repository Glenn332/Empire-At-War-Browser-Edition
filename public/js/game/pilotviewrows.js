// Reads the <Pilot_Views> of a mode, the cameras pilotviews.js places. It is a file of its own because workers read the
// modes too, and they draw nothing.
import { numberIn } from './effectrows.js';

const MOST_VIEWS = 20;
const FARTHEST = 40; // times the size of the craft
const LENS = 68; // degrees, as the view from behind

const numbersOf = text =>
  String(text || '')
    .trim()
    .split(/[\s,]+/)
    .map(part => numberIn(part, 0, -FARTHEST, FARTHEST));
const says = (text, word) =>
  String(text || '')
    .trim()
    .toLowerCase() === word;

export function readPilotViews(node, warn = text => console.warn(text)) {
  if (!node) return null;
  const views = [];
  for (const { attrs } of node.all('View').slice(0, MOST_VIEWS)) {
    const key = String(attrs.Key || '').trim();
    if (!key) {
      warn('Pilot_Views: a view has no Key');
      continue;
    }
    const [ahead = 0, left = 0, up = 0] = numbersOf(attrs.At),
      isUsual = says(attrs.Show, 'behind') || says(attrs.Show, 'cockpit');
    views.push({
      key,
      name: String(attrs.Name || '')
        .trim()
        .slice(0, 40),
      kind: isUsual ? attrs.Show.trim().toLowerCase() : attrs.Round !== undefined ? 'round' : attrs.Wait !== undefined ? 'still' : 'fixed',
      ahead,
      left,
      up,
      // what a fixed one looks at: the craft, or ahead with it
      atCraft: says(attrs.Look, 'craft'),
      noseUp: says(attrs.Top, 'nose'),
      tilt: (numberIn(attrs.Tilt, 0, -89, 89) * Math.PI) / 180,
      lens: numberIn(attrs.Lens, LENS, 15, 110),
      // seconds for once round, and the most seconds in one place
      round: numberIn(attrs.Round, 40, 4, 600),
      wait: numberIn(attrs.Wait, 6, 1, 60)
    });
  }
  return views.length ? views : null;
}
