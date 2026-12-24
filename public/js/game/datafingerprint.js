// Tells whether two players have the same game data: every type of its files with all its values, as one short text.
// What a battle makes for itself (shots, buildings on the ground) is left out, or a host in the middle of one would turn
// away everyone who joins later.
import { db } from '../gamedata.js';

export function dataFingerprint() {
  let h = 0x811c9dc5;
  const mix = s => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
  };
  let count = 0;
  for (const [name, t] of db.types) {
    if (db.made.has(name)) continue;
    count++;
    mix(name);
    for (const [k, v] of t.props) {
      mix(k);
      for (const x of v) mix(x);
    }
  }
  return (h >>> 0).toString(16) + ':' + count;
}
