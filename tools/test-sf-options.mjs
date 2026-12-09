// The Starfighter modes' options (sfoptions.js): each tick reads back once picked, a group with one choice always has just
// one on, and Flash Action offers none.
import assert from 'node:assert/strict';
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { sfOptionGroups, sfOptionsIn, sfSetupOptions, SF_OPTION_DEFAULTS } = await import('../public/js/game/sfoptions.js');
const { SF_MODES, sfSquadsPerSide } = await import('../public/js/game/sfmodes.js');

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
const fleet = st => sfSetupOptions({ ...SF_OPTION_DEFAULTS, ...st }, 'bf2_fleet_battle');
assert.deepEqual(fleet({}), { squads: 64 });
assert.deepEqual(fleet({ fbSquadrons: 32, fbNoCommand: true, fbMoreShips: true, fbNoBackdrop: true }), { squads: 32, noBackdrop: true, noCommand: true, moreShips: true });
assert.deepEqual(fleet({ fbSquadrons: 32, fbHalfBackdrop: true }), { squads: 32, halfBackdrop: true });
assert.deepEqual(fleet({ fbSquadrons: 32, fbHalfBackdrop: true, fbNoBackdrop: true }), { squads: 32, noBackdrop: true });
// Background battle: Full, Half or None, one at a time; the battles after a vote keep it, whatever mode comes between.
{
  const ticks = sfOptionGroups('bf2_fleet_battle').find(g => g.title === 'Background battle').ticks,
    st = { ...SF_OPTION_DEFAULTS },
    shown = () => ticks.map(t => t.on(st));
  assert.deepEqual(shown(), [true, false, false]);
  ticks[1].pick(st, true);
  assert.deepEqual(shown(), [false, true, false]);
  ticks[2].pick(st, true);
  assert.deepEqual(shown(), [false, false, true]);
  ticks[1].pick(st, true);
  const { buildNextSetup } = await import('../public/js/game/sfscoreboard.js'),
    first = { starfighterMode: 'bf2_fleet_battle', sfOptions: sfSetupOptions(st, 'bf2_fleet_battle'), players: [] },
    after = buildNextSetup(buildNextSetup(first, { mode: 'flash_action' }, true, []), { mode: 'bf2_fleet_battle' }, true, []);
  assert.equal(after.sfOptions.halfBackdrop, true);
  ticks[0].pick(st, true);
  assert.deepEqual(shown(), [true, false, false]);
}
assert.equal(sfSquadsPerSide('bf2_fleet_battle', { squads: 84 }), 84);
assert.equal(sfSquadsPerSide('bf2_fleet_battle', { squads: 1000 }), 64, 'a count the mode does not have');
assert.deepEqual(sfOptionsIn({ fbSquadrons: 'x', fbNoCommand: true, other: 1 }), { ...SF_OPTION_DEFAULTS, fbNoCommand: true });
assert.equal(sfOptionsIn({ fbFewer: true }).fbSquadrons, 32, 'fewer squadrons picked in an earlier build');
assert.equal(sfOptionsIn({ fbFewer: true, fbSquadrons: 84 }).fbSquadrons, 84);
assert.deepEqual(sfSetupOptions({ dsVariant: 'station' }, 'deep_strike', 1), { attackerTeam: 1, variant: 'station' });
assert.equal(sfSetupOptions({}, 'flash_action'), undefined);
console.log('sf options ok');
