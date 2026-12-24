// What the deploy screen of a mod keeps between battles on this computer (Deploy_Screen.Save and Load): short texts and
// numbers by name, for each script its own.
const STORE = 'swr-page-notes';
const MOST = 60;
const LONGEST = 200;

function readAll() {
  try {
    const all = JSON.parse(localStorage.getItem(STORE));
    return all && typeof all === 'object' ? all : {};
  } catch {
    return {};
  }
}

const nameOf = name => String(name ?? '').slice(0, LONGEST);

export function loadNote(script, name) {
  const all = readAll(),
    notes = Object.hasOwn(all, script) ? all[script] : null;
  return notes && Object.hasOwn(notes, nameOf(name)) ? notes[nameOf(name)] : undefined;
}

// Without a value the note is thrown away. False when there is no room for another.
export function saveNote(script, name, value) {
  const all = readAll(),
    notes = new Map(Object.entries((Object.hasOwn(all, script) && all[script]) || {})),
    kept = typeof value === 'number' && Number.isFinite(value) ? value : String(value ?? '').slice(0, LONGEST);
  if (value === undefined || value === null) notes.delete(nameOf(name));
  else if (notes.size >= MOST && !notes.has(nameOf(name))) return false;
  else notes.set(nameOf(name), kept);
  try {
    localStorage.setItem(STORE, JSON.stringify({ ...all, [script]: Object.fromEntries(notes) }));
    return true;
  } catch {
    return false;
  }
}
