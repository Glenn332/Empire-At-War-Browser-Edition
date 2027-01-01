// Lighter models and draw distances for props of a land map (<Prop_Far>): a tower or tree swaps to simpler models of the
// mod further from the eye, and stops drawing past `Seen`. The shadow is that of the model that is seen, or from near by on that of
// a row with Shadow="Yes"; hits keep using the near model. Nothing of the page and no three.js in here.
//
//   <Ground Map="MY_MAP">
//     <Prop_Far Type="My_Tower" Model="My_Tower_Far" From="1600" Seen="9000" />
//   </Ground>
//
// More than one row for a type gives more distance steps. In <Grounds> rows count for all maps of the file, and rows for
// the same type in a <Ground> take their place.

export const FAR_LIMITS = {
  from: [100, 100000], // (units)
  seen: [100, 100000], // (units)
  defaultFrom: 3400 // (units)
};

const upper = text => (text || '').trim().toUpperCase();
const clamp = (value, [least, most]) => Math.min(most, Math.max(least, value));
const modelFile = text => {
  const name = (text || '').trim();
  return name ? name.replace(/\.alo$/i, '') + '.ALO' : '';
};

function positiveNumber(text) {
  const value = parseFloat(text);
  return Number.isFinite(value) && value > 0 ? value : null;
}

// Reads <Prop_Far> rows from `nodes` (most specific first: [ground, root]). Rows for a type in an earlier node replace
// those in later nodes. Returns [{ type, seen, steps: [{ model, from, shadow }] }].
export function readPropFar(nodes, warn = text => console.warn(text)) {
  const rules = new Map();
  for (const node of nodes) {
    if (!node) continue;
    const here = new Map();
    for (const { attrs } of node.all('Prop_Far')) {
      const type = upper(attrs.Type);
      if (!type) {
        warn('Prop_Far: Type is missing');
        continue;
      }
      if (rules.has(type)) continue;
      const model = modelFile(attrs.Model);
      let seen = null;
      if (attrs.Seen !== undefined && attrs.Seen.trim() !== '') {
        const value = positiveNumber(attrs.Seen);
        if (value === null) warn(`Prop_Far: bad Seen "${attrs.Seen}" for ${type}`);
        else seen = clamp(value, FAR_LIMITS.seen);
      }
      if (!model && seen === null) {
        warn(`Prop_Far: ${type} needs Model or Seen`);
        continue;
      }
      let rule = here.get(type);
      if (!rule) here.set(type, (rule = { type, seen: null, byFrom: new Map() }));
      if (seen !== null) rule.seen = rule.seen === null ? seen : Math.max(rule.seen, seen);
      if (model) {
        let from = FAR_LIMITS.defaultFrom;
        if (attrs.From !== undefined && attrs.From.trim() !== '') {
          const value = positiveNumber(attrs.From);
          if (value === null) warn(`Prop_Far: bad From "${attrs.From}" for ${type}`);
          else from = clamp(value, FAR_LIMITS.from);
        }
        rule.byFrom.set(from, { model, ...(/^\s*(yes|true|1)\s*$/i.test(attrs.Shadow || '') && { shadow: true }) });
      }
    }
    for (const [type, { seen, byFrom }] of here) {
      const steps = [...byFrom.entries()]
        .sort(([first], [second]) => first - second)
        .filter(([from, { model }]) => {
          const isDrawn = seen === null || from < seen;
          if (!isDrawn) warn(`Prop_Far: ${model} of ${type} is never drawn, as its From ${from} is not below the Seen ${seen}`);
          return isDrawn;
        })
        .map(([from, step]) => ({ ...step, from }));
      rules.set(type, { type, seen, steps });
    }
  }
  return [...rules.values()];
}

// Distance ranges for a tile with a <Prop_Far> rule, given the default `reach` of its height.
export function farStepsFor(far, reach) {
  if (!far) return { reach, nearTo: reach, steps: [] };
  const limit = far.seen ?? reach,
    active = far.steps.filter(step => step.from < limit);
  if (!active.length) return { reach: limit, nearTo: limit, steps: [] };
  return {
    reach: limit,
    nearTo: active[0].from,
    steps: active.map(({ from, ...step }, i) => ({
      ...step,
      near: from,
      reach: i + 1 < active.length ? active[i + 1].from : limit
    }))
  };
}
