// Puts the sounds a mode brings (<Stand_In_Sounds>) among the game's while its battle lasts: for events that are missing
// or have no recordings, and with Replace also for others. A row with files is an event like any other. One with As, or
// with a pattern for names, is looked up when an event is played.
import { db, ObjType } from '../gamedata.js';

const isSilent = event => !event || !event.list('Samples').length;

// Rows can be for one game or mod alone: `markers` are types only that one has, of which one is enough.
export const isForThisGame = ({ markers }) => !markers?.length || markers.some(marker => db.type(marker));

const isPattern = name => /[*#]/.test(name);

// A test for names: * is any letters or none, # is a digit.
export function nameTest(names) {
  if (!names.length) return () => false;
  const parts = names.map(name => name.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/#/g, '\\d')),
    test = new RegExp(`^(${parts.join('|')})$`, 'i');
  return name => test.test(name);
}

function soundEvent(name, { files, volume, distance, most }) {
  const event = new ObjType('SFXEvent', name),
    values = { samples: files, is_3d: 'Yes', min_volume: volume, max_volume: volume, volume_saturation_distance: distance, max_instances: most };
  for (const [tag, value] of Object.entries(values)) event.props.set(tag, [String(value)]);
  return event;
}

class StandIns {
  constructor(rows) {
    this.before = new Map();
    this.lookups = [];
    this.found = new Map();
    for (const row of rows.filter(isForThisGame)) {
      if (row.files) for (const name of row.events) if (!isPattern(name)) this.add(name, row);
      const looked = row.files ? row.events.filter(isPattern) : row.events;
      if (looked.length) this.lookups.push({ ...row, fits: nameTest(looked), target: row.as || `STAND_IN_${this.lookups.length}` });
    }
    for (const row of this.lookups) if (row.files) this.set(row.target, soundEvent(row.target, row));
  }

  // The first row for an event is the one that counts.
  add(name, row) {
    if (this.before.has(name) || (!row.replace && !isSilent(db.sfx.get(name)))) return;
    this.set(name, soundEvent(name, row));
  }

  set(name, event) {
    this.before.set(name, db.sfx.get(name));
    db.sfx.set(name, event);
  }

  // The name of the event to play for one: its own, or that of its stand-in.
  resolve(name) {
    const key = name.trim().toUpperCase();
    let target = this.found.get(key);
    if (target === undefined) {
      const isMissing = isSilent(db.sfx.get(key)),
        row = this.before.has(key) ? null : this.lookups.find(({ fits, replace, target: other }) => (replace || isMissing) && fits(key) && db.sfx.has(other.toUpperCase()));
      this.found.set(key, (target = row?.target || ''));
    }
    return target || name;
  }

  remove() {
    for (const [name, was] of this.before)
      if (was) db.sfx.set(name, was);
      else db.sfx.delete(name);
    this.before.clear();
    this.found.clear();
  }
}

// Adds the sounds, and gives the function that takes them away again.
export function addStandIns(rows, audio) {
  const standIns = new StandIns(rows),
    resolve = name => standIns.resolve(name);
  if (standIns.lookups.length) audio.standIn = resolve;
  return function remove() {
    standIns.remove();
    if (audio?.standIn === resolve) audio.standIn = null;
  };
}
