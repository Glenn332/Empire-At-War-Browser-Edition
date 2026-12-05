// Control groups: Ctrl+digit stores the selection under that number, the digit selects it again. Space and land both
// keep one of these on their UI. It stays a Map of number to list, as the saves read and write it, and also knows
// the number to show beside each unit: the group it was last put in.
export class ControlGroups extends Map {
  constructor() {
    super();
    this.shown = new Map();
  }

  set(n, list) {
    // set again moves the group to the end, so the latest assignment wins the badge
    super.delete(n);
    super.set(n, list);
    this.index();
    return this;
  }

  delete(n) {
    const had = super.delete(n);
    if (had) this.index();
    return had;
  }

  clear() {
    super.clear();
    this.shown.clear();
  }

  // a unit that turns into another (a land squad replaced by its new form) keeps its groups
  replace(from, to) {
    let hit = false;
    for (const [n, list] of this) {
      const i = list.indexOf(from);
      if (i < 0) continue;
      hit = true;
      if (to && !list.includes(to)) list[i] = to;
      else list.splice(i, 1);
      if (!list.length) super.delete(n);
    }
    if (hit) this.index();
  }

  index() {
    const shown = this.shown;
    shown.clear();
    for (const [n, list] of this) for (const s of list) shown.set(s, n);
  }

  numberOf(s) {
    return this.shown.get(s);
  }
}

// The group number in a small dark plate, its vertical middle at y. right: x is the plate's right edge, else its left.
export function drawGroupBadge(g, n, x, y, h, right = false) {
  const text = String(n);
  g.font = `bold ${h}px "Segoe UI", sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + 4,
    left = Math.round(right ? x - w : x),
    top = Math.round(y - h / 2 - 1);
  g.fillStyle = 'rgba(0,0,0,0.75)';
  g.fillRect(left, top, w, h + 2);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, left + w / 2, top + (h + 2) / 2 + 0.5);
  g.textBaseline = 'alphabetic';
  return w;
}
