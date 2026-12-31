// What the deploy screen and the scoreboard of a mod keep between battles on this computer (Save and Load): short texts
// and numbers by name. Each script has notes of its own, unless its mode names a book they share (<Shared_Notes>).
const STORE = 'swr-page-notes';
const MOST = 60;
const MOST_SHARED = 600;
const LONGEST = 200;

function readAll() {
  try {
    const all = JSON.parse(localStorage.getItem(STORE));
    return all && typeof all === 'object' ? all : {};
  } catch {
    return {};
  }
}

// Whose notes a script of this mode writes: the book of its mode, or its own.
export const bookOf = (mode, script) => (mode?.sharedNotes ? '@' + mode.sharedNotes : script);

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
  else if (notes.size >= (script.startsWith('@') ? MOST_SHARED : MOST) && !notes.has(nameOf(name))) return false;
  else notes.set(nameOf(name), kept);
  try {
    localStorage.setItem(STORE, JSON.stringify({ ...all, [script]: Object.fromEntries(notes) }));
    return true;
  } catch {
    return false;
  }
}
