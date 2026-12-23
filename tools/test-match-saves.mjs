import assert from 'node:assert/strict';
import { slotFaction, MAX_SLOTS } from '../public/js/game/slotrows.js';
import { validMatchSetup, matchesSnapshot } from '../public/js/game/matchdata.js';
import { packSave, unpackMatchSave, unpackSave, validate } from '../public/js/game/savegame.js';
import { Lockstep, TURN } from '../public/js/game/netgame.js';

const players = [
  { human: true, peer: 0, team: 0, faction: 'Custom_Faction' },
  { human: true, peer: 3, team: 1, faction: 'Other' }
];
const setup = { mode: 'space', mapFile: 'Custom Map.ted', players, teamFactions: players.map(player => player.faction), cheats: true };
const entity = { type: 'Mod_Unit', p: -1, x: -124.25, y: 120 };
const makeSave = (settings, data) => ({
  format: 'sw-revival-save',
  version: 2,
  mode: settings.mode,
  setup: { ...settings, cheats: false },
  multiplayer: { type: settings.type || settings.mode, slots: players },
  ...data
});
const space = makeSave(setup, {
  battle: { kind: 'space', time: 1, entities: [entity], players, teams: [{}, {}] }
});
const landSetup = { ...setup, mode: 'land', type: 'control' };
const land = makeSave(landSetup, {
  battle: { kind: 'land', time: 1, squads: [{ type: 'Company', side: 0, members: [entity] }], sites: [{}] }
});
const campaign = { mode: 'galactic', type: 'campaign', campaign: 'Campaign_Name', players };
const sides = players.map(player => player.faction);
const fullCampaign = Array.from({ length: 100 }, (_, peer) => ({ human: true, peer, faction: slotFaction(sides, peer) }));
assert.equal(MAX_SLOTS, 100);
assert.equal(fullCampaign[8].faction, sides[0]);
assert.equal(fullCampaign[99].faction, sides[1]);
assert.ok(validMatchSetup({ ...campaign, players: fullCampaign }, false, null, 99));
assert.ok(!validMatchSetup({ ...campaign, players: [...fullCampaign, { ...fullCampaign[0], peer: 100 }] }, false));

const galaxy = makeSave(campaign, {
  galaxy: { campaign: campaign.campaign, players, planets: [{}], fleets: [{ planet: -1, units: [] }] }
});

for (const [settings, save] of [
  [setup, space],
  [landSetup, land],
  [campaign, galaxy]
]) {
  assert.ok(validMatchSetup(settings, settings.cheats));
  assert.equal(validate(save), null);
  assert.deepEqual(await unpackMatchSave(await packSave(save), settings), save);
  assert.deepEqual(await unpackMatchSave({ json: JSON.stringify(save) }, settings), save);
  assert.ok(!matchesSnapshot({ ...save, multiplayer: null }, settings));
  assert.ok(!matchesSnapshot({ ...save, multiplayer: { ...save.multiplayer, slots: [] } }, settings));
  assert.ok(!validMatchSetup({ ...settings, restore: {} }, settings.cheats));
  assert.ok(!validMatchSetup({ ...settings, net: {} }, settings.cheats));
  assert.ok(!validMatchSetup({ ...settings, cheats: !settings.cheats }, settings.cheats));
}
assert.ok(!validMatchSetup({ ...setup, cheats: 'false' }, false));
assert.ok(!validMatchSetup(setup, true, null, 9));
assert.ok(validMatchSetup({ ...setup, spectators: [9] }, true, null, 9));
assert.ok(validMatchSetup({ ...setup, spaceShooter: true, players: [{ ...players[0], peers: [9] }, players[1]] }, true, null, 9));
assert.ok(!matchesSnapshot({ ...galaxy, setup: { ...campaign, players: players.slice().reverse() } }, campaign));
assert.ok(!validMatchSetup({ ...setup, players: [players[0], players[0]] }, true));
assert.ok(!validMatchSetup({ ...setup, players: [{ ...players[0], team: 2 }] }, true));
assert.ok(validMatchSetup({ ...setup, players: [players[0], { ...players[1], peers: [3, 5] }] }, true, setup));
assert.ok(
  !validMatchSetup(
    {
      ...setup,
      players: [
        { ...players[0], peer: 3 },
        { ...players[1], peer: 0 }
      ]
    },
    true,
    setup
  )
);
assert.ok(!validMatchSetup({ ...setup, mapFile: 'Other' }, true, setup));
assert.ok(!validMatchSetup({ ...setup, spectators: [0] }, true));
assert.ok(!matchesSnapshot({ ...land, battle: { ...land.battle, squads: [null] } }, landSetup));
assert.ok(!matchesSnapshot({ ...space, battle: { ...space.battle, entities: [{ ...entity, x: null }] } }, setup));
assert.ok(!matchesSnapshot({ ...galaxy, galaxy: { ...galaxy.galaxy, campaign: 'Other' } }, campaign));
// A loaded campaign may get more seats, and its players may change to any side of the saved galaxy (co-op included).
const reseated = [
  { human: true, peer: 0, faction: 'Other' },
  { human: true, peer: 3, faction: 'Other' },
  { human: true, peer: 5, faction: 'custom_faction' }
];
assert.ok(matchesSnapshot(galaxy, { ...campaign, players: reseated }));
assert.deepEqual(await unpackMatchSave(await packSave(galaxy), { ...campaign, players: reseated }), galaxy);
assert.ok(!matchesSnapshot(galaxy, { ...campaign, players: [...reseated, { human: true, peer: 6, faction: 'Not_In_Save' }] }));
assert.ok(!matchesSnapshot(galaxy, { ...campaign, players: [{ peer: 0, faction: 'Other' }] }));
assert.ok(!matchesSnapshot({ ...space, setup: { ...setup, players: [...players, players[1]] } }, { ...setup, players: [...players, players[1]] }));
const invalid = async save => assert.rejects(unpackMatchSave(await packSave(save), setup));
await invalid({ ...space, version: 500 });
await invalid({ ...space, format: 'different' });
await invalid({ ...space, version: '2' });
await invalid({ ...space, setup: { ...setup, mapFile: 'Other' } });
await invalid(land);
await invalid({ bad: 6, orders: [] });
await assert.rejects(unpackSave({ json: '{}', gz: 'anything' }));

// Only one restore or report decode may be in flight for the same sender.
const session = { on: () => () => {}, send() {}, broadcast() {} };
let restored = 0;
const game = { setup, message() {} };
const guest = new Lockstep(game, {
  session,
  me: 3,
  relaunch() {
    restored++;
  }
});
try {
  const update = { to: 1, setup, save: { json: JSON.stringify(space) } };
  guest.resyncFrom(0, { ...update, to: 3 });
  guest.resyncFrom(0, { ...update, setup: { ...setup, cheats: false } });
  assert.equal(restored, 0);
  guest.resyncFrom(0, update);
  guest.resyncFrom(0, update);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(restored, 1);
} finally {
  guest.close();
}

// One client drifted after the second battle, then another after the third.
// Remaining in agreement with one other player must not hide both mismatches.
{
  const messages = [];
  const seats = [0, 1, 2, 4].map(peer => ({ human: true, peer, faction: 'Faction' + peer }));
  const campaignGame = { galactic: true, setup: { ...campaign, players: seats }, message() {} };
  const leader = new Lockstep(campaignGame, {
    session: { ...session, send: (peer, message) => messages.push([peer, message]), broadcast: message => messages.push(['all', message]) },
    me: 0,
    relaunch() {}
  });
  const check = (turn, second) => {
    leader.hashes.set(turn, 100);
    leader.heardHash(1, turn, 200);
    leader.heardHash(2, turn, second);
    leader.heardHash(4, turn, 100);
  };
  try {
    check(7300, 100);
    check(7310, 100);
    assert.deepEqual(messages.map(([peer, message]) => [peer, message.alone]), [[1, 1]]);
    assert.ok(!leader.desynced);
    check(9430, 300);
    assert.equal(leader.desyncAt, 9430);
    assert.equal(messages.at(-1)[0], 'all');
    assert.equal(messages.at(-1)[1].k, 'desync');
    assert.equal(leader.collected.at(-1)[1].c, 'desyncdump');
    assert.deepEqual(campaignGame.setup.peerDesyncs, { 1: 1, 2: 1 });
  } finally {
    leader.close();
  }
}

// The galaxy still exchanges turns while a client waits for an already finished battle.
{
  const seats = [0, 1, 2].map(peer => ({ human: true, peer, faction: 'Faction' + peer }));
  const makeGame = hash => ({
    galactic: true,
    setup: { ...campaign, players: seats },
    mpBattles: { count: 4, current: { id: 4 } },
    hashState: () => hash,
    netPlayer: index => seats[index],
    message() {}
  });
  const leader = new Lockstep(makeGame(100), { session, me: 0, relaunch() {} });
  const client = new Lockstep(makeGame(200), {
    session: { ...session, send: (peer, message) => leader.receive(1, message) },
    me: 1
  });
  function check(turn, afterHash = () => {}) {
    for (const lock of [leader, client]) {
      lock.started = true;
      lock.tick = turn * TURN;
      lock.turnBegun = false;
      lock.issued = turn;
      lock.turns.set(turn, []);
      lock.ackOf.set(1, turn - 1);
      lock.ackOf.set(2, turn - 1);
      assert.ok(lock.step());
    }
    afterHash();
    client.ackTurn(turn);
    leader.receive(2, { k: 'ack', n: turn, h: 100 });
  }
  try {
    check(18670);
    check(18680, () => { leader.game.mpBattles.current = null; });
    check(18690);
    assert.ok(!leader.desynced, 'loading the same battle or just one late check cannot reload everyone');
    check(18700);
    assert.equal(leader.desyncAt, 18700);
    assert.equal(leader.game.setup.recoveredBattleWait, true);
    assert.equal(leader.nextSetup().recoveredBattleWait, true, 'the recovery limit survives relaunch');
    assert.equal(leader.collected.at(-1)[1].c, 'desyncdump');
  } finally {
    leader.close();
    client.close();
  }
}

// A shared campaign mismatch reloads the same host snapshot on both machines, after combat
// and any scripted choice have finished.
{
  const restoredGames = [];
  const sent = [];
  const makeCampaign = peer => {
    const localGame = {
      galactic: true,
      setup: { ...campaign, players: structuredClone(players) },
      netPlayer: index => players[index],
      galacticSnapshot: () => structuredClone(galaxy),
      message() {}
    };
    return new Lockstep(localGame, {
      session: { ...session, broadcast: message => sent.push(message) },
      me: peer,
      relaunch: next => restoredGames.push(next)
    });
  };
  const leader = makeCampaign(0);
  const client = makeCampaign(3);
  try {
    leader.game.busy = true;
    leader.reportFor = { n: 4310, peers: new Set(), got: new Map() };
    leader.finishReport();
    assert.equal(leader.wantResync, true);
    assert.equal(leader.canRelaunch(), false);
    leader.game.busy = false;
    leader.game.held = true;
    assert.equal(leader.canRelaunch(), false);
    leader.game.held = false;
    assert.equal(leader.canRelaunch(), true);
    leader.started = true;
    const sendState = leader.sendState.bind(leader);
    let transfer;
    leader.sendState = () => (transfer = sendState());
    assert.equal(leader.step(), false);
    await transfer;
    assert.equal(sent[0].k, 'resync');
    client.game.busy = true;
    client.game.modeSuspended = true;
    client.game.mpBattles = { current: { id: 4 } };
    client.receive(0, sent[0]);
    for (let i = 0; i < 100 && restoredGames.length < 2; i++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(restoredGames.length, 2);
    for (const next of restoredGames) {
      assert.equal(next.net.epoch, 1);
      assert.equal(next.resyncs, 1);
      assert.deepEqual(next.restore, galaxy.galaxy);
    }
  } finally {
    leader.close();
    client.close();
  }
}

const host = new Lockstep(game, { session, me: 0 });
try {
  let reads = 0;
  host.reportFor = { n: 9, peers: new Set([3]), got: new Map() };
  host.saveMod = {
    async unpackSave() {
      reads++;
      return { bad: 9, orders: [] };
    }
  };
  await Promise.all([host.gotReport(3, {}), host.gotReport(3, {})]);
  assert.equal(reads, 1);
  assert.equal(host.reportFor.got.size, 1);
} finally {
  host.close();
}
console.log('match saves ok');
