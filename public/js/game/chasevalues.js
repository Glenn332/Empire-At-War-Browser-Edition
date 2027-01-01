// How the view from behind a fighter moves, how wide it sees and how far off it is, as a mode's script sets it
// (Control.Set_Chase_Camera), for all craft or for one type. A value left out stays as the view has it without a script.
// chasecamera.js moves the view by them. This is a file of its own because the battle can run in a worker, which draws
// nothing.

// Every value as [least, most]. Angles are degrees, shares are of 1, speeds units a second.
export const CHASE_VALUES = {
  // how fast it comes round after the craft, a second, and while boosting; the most it falls behind sideways, and up and
  // down; how much slower and further behind at speed, as a share, from the first speed (none) to the second (all of it)
  Follow: [0.5, 60],
  Follow_Boost: [0.5, 60],
  Trail_Turn: [0, 60],
  Trail_Climb: [0, 60],
  Trail_Speed: [0, 3],
  Trail_From: [0, 5000],
  Trail_To: [1, 5000],
  // in a turn with the stick all the way over: how far it leans in, and slides to the inside or along with a climb, as
  // shares of its distance
  Lean: [-45, 45],
  Slide: [-1, 1],
  Slide_Climb: [-1, 1],
  // how much further than it flies the craft is drawn banked, for each degree a second it turns, and at most
  Bank: [0, 5],
  Bank_Most: [0, 90],
  // the place ahead of the nose it looks at, in units
  Look_Ahead: [50, 20000],
  // how wide it sees at no speed, and how much wider at top speed, while the craft gains speed hard (and less wide while it
  // slows), in a boost and in a full cruise; and how fast it gets there, a second
  Lens: [15, 110],
  Lens_Throttle: [-40, 40],
  Lens_Gain: [-40, 40],
  Lens_Boost: [-40, 40],
  Lens_Cruise: [-40, 40],
  Lens_Pace: [0.5, 60],
  // how far off it is, in lengths of the craft, and in units at the least; how much further in a boost, and how high over
  // the craft, as shares of that
  Distance: [0.5, 20],
  Distance_Least: [0, 5000],
  Distance_Boost: [-0.9, 3],
  Height: [-1, 1]
};
const MOST_TYPES = 256;

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));

// The values in a table of a script or in a message of the host; null when there are none.
export function chaseValuesFrom(values) {
  const kept = {};
  for (const [name, [least, most]] of Object.entries(CHASE_VALUES))
    if (Number.isFinite(values?.[name])) kept[name] = clamp(values[name], least, most);
  return Object.keys(kept).length ? kept : null;
}

export class ChaseValues {
  constructor() {
    this.all = null;
    this.byType = new Map();
    this.merged = new Map();
  }

  // type: the name of a craft or squadron, whose values go before those for all; values: null for none
  set(type, values) {
    const kept = chaseValuesFrom(values);
    this.merged.clear();
    if (!type) this.all = kept;
    else if (!kept) this.byType.delete(type);
    else {
      if (this.byType.size >= MOST_TYPES && !this.byType.has(type))
        throw new Error(`No more than ${MOST_TYPES} types of craft can have a camera of their own`);
      this.byType.set(type, kept);
    }
  }

  // The values for a craft, those of its squadron before its own, or null.
  of(craft) {
    if (!this.byType.size) return this.all;
    const name = craft.squad && this.byType.has(craft.squad.type.name) ? craft.squad.type.name : craft.type.name,
      own = this.byType.get(name);
    if (!own) return this.all;
    if (!this.merged.has(name)) this.merged.set(name, { ...this.all, ...own });
    return this.merged.get(name);
  }

  netRows() {
    return [this.all, [...this.byType]];
  }

  takeNet(rows) {
    const [all, types] = Array.isArray(rows) ? rows : [];
    this.merged.clear();
    this.all = chaseValuesFrom(all);
    this.byType = new Map(
      (Array.isArray(types) ? types : [])
        .filter(row => Array.isArray(row) && typeof row[0] === 'string')
        .slice(0, MOST_TYPES)
        .map(([type, values]) => [type, chaseValuesFrom(values)])
        .filter(([, values]) => values)
    );
  }
}
