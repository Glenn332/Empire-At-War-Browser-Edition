// Voices in the Starfighter modes where a game's own data leaves one out or gets it wrong. Sound only: nothing here is
// part of the simulation.

import { db } from '../gamedata.js';
import { sfIdentity, sfSource } from './sffactions.js';

const FOTR = '1976399102';

// A craft with no voice of its own speaks with another craft's, by source and type name (a squadron or its craft).
const VOICE_OF = {
  [FOTR]: { VULPUS_SQUADRON_MP: 'Belbullab24', GINIVEX_VULPUS_ESCORT: 'Belbullab24' }
};

// A craft's voice line for `tag` (SFXEvent_Select and the like), or another's that stands in for it. '' for none.
export function craftVoice(type, tag) {
  const own = type?.str?.(tag);
  if (own) return own;
  const other = VOICE_OF[sfSource()]?.[String(type?.name || '').toUpperCase()];
  return (other && db.type(other)?.str(tag)) || '';
}

// A side's own lines for winning and losing, by identity, where its faction borrows another side's announcer.
const OWN_END = {
  CIS: ['CIS_Battle_Victory', 'CIS_Battle_Lost'],
  REPUBLIC: ['Republic_Battle_Victory', 'Republic_Battle_Lost']
};
const has = n => !!n && db.sfx.has(n.toUpperCase());

// The line `faction` speaks for the end of a battle (`tag` is SFXEvent_HUD_Won_Space_Battle or the like), without any
// of its recordings named for the other result (a mod's defeat line that holds a victory, say).
export function sfEndLine(faction, tag) {
  const won = !/LOST/i.test(tag),
    own = OWN_END[sfIdentity(faction?.name)]?.[won ? 0 : 1],
    name = has(own) ? own : faction?.str?.(tag) || '';
  const ev = db.sfx.get(name.toUpperCase());
  if (!ev) return name;
  const wrong = won ? /DEFEAT|LOST|LOSE/i : /VICTORY|WIN/i,
    all = ev.list('Samples'),
    keep = all.filter(s => !wrong.test(s));
  if (!keep.length || keep.length === all.length) return name;
  const key = 'SF_' + name.toUpperCase();
  if (!db.sfx.has(key)) {
    const only = Object.create(ev);
    only.list = k => (k === 'Samples' ? keep : ev.list(k));
    db.sfx.set(key, only);
  }
  return key;
}
