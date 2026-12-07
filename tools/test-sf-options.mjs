// The Starfighter modes' options (sfoptions.js): each tick reads back once picked, a group with one choice always has just
// one on, and Flash Action offers none.
import assert from 'node:assert/strict';
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { sfOptionGroups, SF_OPTION_DEFAULTS } = await import('../public/js/game/sfoptions.js');
const { SF_MODES } = await import('../public/js/game/sfmodes.js');

for (const kind of Object.keys(SF_MODES))
  for (const multiplayer of [false, true])
    for (const { title, one, ticks } of sfOptionGroups(kind, { multiplayer })) {
      const st = { ...SF_OPTION_DEFAULTS },
        on = () => ticks.filter(t => t.on(st)).length;
      if (one) assert.equal(on(), 1, `${kind} ${title}: one choice at first`);
      for (const t of ticks) {
        t.pick(st, true);
        assert(t.on(st), `${kind} ${title}: ${t.label} is on once picked`);
        if (one) assert.equal(on(), 1, `${kind} ${title}: only ${t.label} is on`);
      }
    }
assert.deepEqual(sfOptionGroups('flash_action', { multiplayer: true }), []);
assert.equal(sfOptionGroups('deep_strike').length, 1, 'on your own the role is picked elsewhere');
console.log('sf options ok');
