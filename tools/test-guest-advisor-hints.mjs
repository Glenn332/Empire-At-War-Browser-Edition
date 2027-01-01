// The droid hints of a player who joined a conquest: updates of the host must not restart them or undo the
// Disable Hints choice, while scripts on the host can still switch them, and saved games keep the choice.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
import { CampaignEvents } from '../public/js/game/campaignview.js';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(name => pattern.test(name)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]));
  const bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const { loadGameData, db } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData, startingGalaxy, snapshotGalaxy, applyGalaxy, stampIds } = await import('../public/js/game/galaxy.js');
const { GalacticNet, runCommand } = await import('../public/js/game/galacticnet.js');
const { GalacticLog } = await import('../public/js/game/galacticlog.js');
const { stepVisibility, stepOtherVisibility } = await import('../public/js/game/galacticfog.js');
const data = await loadCampaignData();
const campaign = data.campaigns.get('MULTIPLAYER_SANDBOX_HEART_OF_THE_MAW');
const seats = ['Rebel', 'Empire'].map((faction, peer) => ({ faction, peer, human: true }));
const messages = [];
const games = seats.map(({ peer, faction }) => {
  const session = {
    on: () => () => {},
    send(to, message) { messages.push({ peer, to, message }); },
    broadcast(message) { this.send(1 - peer, message); }
  };
  const game = {
    galactic: true, galaxy: startingGalaxy(data, campaign), me: faction, localPid: peer,
    setup: { mode: 'galactic', players: structuredClone(seats), net: { session, me: peer } },
    paused: false, speed: 1, campaignEvents: new CampaignEvents(),
    syncFleetViews() {}, mpBattles: { receiveBattle() {} },
    order(command) { this.net.lock.command(command); }
  };
  game.galaxy.humans = ['REBEL', 'EMPIRE'];
  stepVisibility(game.galaxy, faction);
  stepOtherVisibility(game.galaxy);
  stampIds(game.galaxy);
  game.net = new GalacticNet(game, game.setup.net);
  game.net.lock.begin();
  game.galacticLog = new GalacticLog(game);
  game.hints = [];
  const message = game.galacticLog.message;
  game.galacticLog.message = function (text, options) {
    game.hints.push(text);
    message.call(this, text, options);
  };
  return game;
});
const [host, guest] = games;
const authority = host.net.lock.campaignStream;
const replica = guest.net.lock.campaignStream;
const empireOf = game => game.galaxy.players.find(player => player.faction === 'Empire');
let now = 0;

async function update(seconds) {
  host.galaxy.time = seconds;
  host.net.lock.tick = Math.round(seconds * 30);
  now += 1000;
  authority.publish(now);
  while (authority.publisher.connections.get(1).sending) await new Promise(resolve => setImmediate(resolve));
  while (messages.length) {
    const { peer, to, message } = messages.shift();
    games[to].net.lock.receive(peer, message);
    await replica.subscriber.queue;
  }
  for (const game of games) game.galacticLog.update(0.2);
}

// The check box of the droid log, without drawing the dialog around it
async function tickHintsBox(game, on) {
  let box;
  await game.galacticLog.renderLog({
    coloredTextList() {}, ctl: () => null, onLanguageRefresh() {}, setText() {}, imageFrame() {}, setImage() {},
    check(id, checked, changed) { box = { checked, changed }; }
  });
  if (on !== undefined) box.changed(on);
  return box.checked;
}

try {
  const interval = db.constants.num('Advisor_Hint_Interval', 300);
  const list = db.faction('Empire').list('Galactic_Advisor_Hints').map(id => db.t(id));
  assert(list.length > 1);
  for (let seconds = 1; seconds <= 60; seconds++) await update(seconds);
  assert.deepEqual(guest.hints, [list[0]], 'one hint in the first minute, not one per update of the host');
  assert.equal(host.hints.length, 1);
  await update(interval + 10);
  await update(interval + 11);
  assert.deepEqual(guest.hints, list.slice(0, 2), 'the next hint follows after the interval of the game data');

  assert.equal(await tickHintsBox(guest, false), true);
  for (let step = 1; step <= 3; step++) await update(interval * (step + 1) + 20);
  assert.equal(guest.hints.length, 2, 'no more hints once they are off');
  assert.equal(await tickHintsBox(guest), false, 'the box is still clear when the log opens again');

  const orders = host.net.lock.collected.filter(([, command]) => command.c === 'advisorHints');
  assert.deepEqual(orders, [[1, { c: 'advisorHints', on: false }]]);
  runCommand(host, 'Empire', orders[0][1]);
  assert.deepEqual(empireOf(host).advisorHints, { Galactic: false, Space: false, Land: false }, 'the host saves the choice');
  const loaded = startingGalaxy(data, campaign);
  applyGalaxy(loaded, snapshotGalaxy(host.galaxy));
  assert.equal(loaded.players.find(player => player.faction === 'Empire').advisorHints.Galactic, false);
  assert.equal(host.galaxy.players.find(player => player.faction === 'Rebel').advisorHints.Galactic, true);

  await update(interval * 5);
  empireOf(host).advisorHints.Galactic = true;
  await update(interval * 5 + 1);
  assert.equal(empireOf(guest).advisorHints.Galactic, true, 'a script on the host switches the hints of a guest');
  assert.equal(empireOf(guest).advisorHints.Space, false);

  // two players on one faction: what one chooses is not for the other
  host.setup.players.push({ faction: 'Empire', peer: 2, human: true });
  runCommand(host, 'Empire', { c: 'advisorHints', on: false });
  assert.equal(empireOf(host).advisorHints.Galactic, true);
  console.log('Guest droid hints: pace, switch, scripts and saves passed');
} finally {
  for (const game of games) game.net.lock.close();
}
