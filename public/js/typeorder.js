// Which definition a game object keeps when a mod gives one name to several, as in the original game.
//
// The first one read has the name. Republic at War, for one, has the planet Centerpoint_Station and, in a later file, a
// space prop of the same name: the galaxy still shows the planet. Only a variant can end up with later values: a file
// with a variant whose parent was not there yet is read again, and each object in it that is a variant takes the values
// it finds under its name.
//
// `files` holds the objects of each file in the order they were read. Answers the objects by their names in capitals.
const PARENT = 'variant_of_existing_type';
const LAST_PASS = 9;

export function settleTypes(files) {
  const byName = new Map();
  const all = [];
  let repeated = false;
  for (const file of files) {
    for (const object of file) {
      const key = object.name.toUpperCase();
      const slot = { key, file, object, tag: object.tag, parentName: parentOf(object), ready: false };
      slot.ready = !slot.parentName || !!byName.get(slot.parentName)?.ready;
      all.push(slot);
      if (byName.has(key)) repeated = true;
      else byName.set(key, slot);
    }
  }
  if (repeated) readAgain(files, all, byName);
  return new Map([...byName].map(([key, slot]) => [key, slot.object]));
}

const parentOf = object => object.str('Variant_Of_Existing_Type').trim().toUpperCase();

function readAgain(files, all, byName) {
  const waiting = new Map(files.map(file => [file, []]));
  for (const slot of all) if (!slot.ready) waiting.get(slot.file).push(slot);
  for (let pass = 1; pass <= LAST_PASS && all.some(slot => !slot.ready); pass++) {
    for (const file of files) {
      for (const slot of waiting.get(file)) {
        if (slot.ready) continue;
        // (reading it once more finds nothing new when nothing became ready)
        if (!readFile(file, byName)) break;
      }
    }
  }
}

function readFile(file, byName) {
  let changed = false;
  for (const object of file) {
    const slot = byName.get(object.name.toUpperCase());
    if (!slot.parentName || !byName.get(slot.parentName)?.ready) continue;
    if (!slot.ready) slot.ready = changed = true;
    if (slot.object === object) continue;
    const own = parentOf(object);
    if (own) slot.parentName = own;
    else object.props.set(PARENT, [slot.parentName]);
    object.tag = slot.tag;
    slot.object = object;
  }
  return changed;
}
