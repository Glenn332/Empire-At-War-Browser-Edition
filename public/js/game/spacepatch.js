import { UNIT, SHOT } from './spacerecord.js';
import { changes, patched } from './campaignstream.js';

// Space poses are Float32 rows keyed by the first column. Copy unchanged
// columns by row even when a ship dies and all following rows shift.
function packRows(previous, current, width) {
  const offsets = new Map();
  for (let offset = 0; offset < previous.length; offset += width) offsets.set(previous[offset], offset);
  const bytes = new Uint8Array(current.length * 4 + current.length / width * 4);
  const data = new DataView(bytes.buffer);
  let cursor = 0;
  for (let offset = 0; offset < current.length; offset += width) {
    const source = offsets.get(current[offset]);
    const reference = source === undefined ? 0 : source / width + 1;
    data.setUint16(cursor, reference, true);
    const header = cursor + 2;
    cursor += 4;
    let mask = 0;
    for (let index = 0; index < width; index++) {
      const value = current[offset + index];
      if (reference && value === previous[source + index]) continue;
      mask |= 1 << index;
      data.setFloat32(cursor, value ?? NaN, true);
      cursor += 4;
    }
    data.setUint16(header, mask, true);
  }
  let binary = '';
  for (let start = 0; start < cursor; start += 8192)
    binary += String.fromCharCode(...bytes.subarray(start, Math.min(cursor, start + 8192)));
  return btoa(binary);
}

function unpackRows(previous, encoded, width) {
  const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
  const data = new DataView(bytes.buffer);
  const rows = [];
  let cursor = 0;
  while (cursor < bytes.length) {
    const source = (data.getUint16(cursor, true) - 1) * width;
    const mask = data.getUint16(cursor + 2, true);
    cursor += 4;
    if (source >= previous.length || (source < 0 && mask !== (1 << width) - 1)) throw new Error('Invalid pose reference');
    for (let index = 0; index < width; index++) {
      if (mask & (1 << index)) {
        const value = data.getFloat32(cursor, true);
        rows.push(Number.isFinite(value) ? value : null);
        cursor += 4;
      } else rows.push(previous[source + index]);
    }
  }
  return rows;
}

export function tacticalChanges(before, after) {
  const previous = before.snapshot;
  const current = after.snapshot;
  if (!current?.units || before.tick === after.tick || previous.units.length / UNIT > 65535 ||
      previous.shots.length / SHOT > 65535) return changes(before, after);
  const patch = changes(before, { ...after, snapshot: { ...current, units: previous.units, shots: previous.shots } });
  patch.poses = [packRows(previous.units, current.units, UNIT), packRows(previous.shots, current.shots, SHOT)];
  return patch;
}

export function tacticalPatched(before, patch) {
  if (!patch.common?.poses) return patched(before, patch);
  const { poses, ...common } = patch.common;
  const result = patched(before, { ...patch, common });
  const previous = before.common.snapshot;
  result.common.snapshot = {
    ...result.common.snapshot,
    units: unpackRows(previous.units, poses[0], UNIT),
    shots: unpackRows(previous.shots, poses[1], SHOT)
  };
  return result;
}
