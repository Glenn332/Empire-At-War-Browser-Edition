// Puts the sounds a mode brings for missing events (<Stand_In_Sounds>) among the game's while its battle lasts.
import { db, ObjType } from '../gamedata.js';

const isSilent = event => !event || !event.list('Samples').length;

export function addStandIns(sounds) {
  const before = new Map();
  for (const { event, files, volume, distance, most } of sounds) {
    if (!isSilent(db.sfx.get(event))) continue;
    before.set(event, db.sfx.get(event));
    const sound = new ObjType('SFXEvent', event),
      values = { samples: files, is_3d: 'Yes', min_volume: volume, max_volume: volume, volume_saturation_distance: distance, max_instances: most };
    for (const [name, value] of Object.entries(values)) sound.props.set(name, [String(value)]);
    db.sfx.set(event, sound);
  }
  return function remove() {
    for (const [event, was] of before)
      if (was) db.sfx.set(event, was);
      else db.sfx.delete(event);
    before.clear();
  };
}
