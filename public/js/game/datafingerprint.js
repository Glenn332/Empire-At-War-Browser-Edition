// Tells whether two players have the same game data: every type with all its values, as one short text.
import { db } from '../gamedata.js';

export function dataFingerprint() {
  let h = 0x811c9dc5;
  const mix = s => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
  };
  for (const [name, t] of db.types) {
    mix(name);
    for (const [k, v] of t.props) {
      mix(k);
      for (const x of v) mix(x);
    }
  }
  return (h >>> 0).toString(16) + ':' + db.types.size;
}
