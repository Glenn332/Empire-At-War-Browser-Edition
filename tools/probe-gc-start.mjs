// Runs a galactic start headless for a while and prints the lines scripts wrote with _CustomScriptMessage.
// node tools/probe-gc-start.mjs --mod <folder> --campaign <name> --faction <human faction> [--file <log name>] [--seconds 30]
//   [--income PLANET,PLANET]   also print those planets' income terms at the end
//   [--values KEY,KEY]         also print those script GlobalValue entries at the end
//   [--track]                  print the human player's income, credits and political values once a second
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const arg = (k, d = null) => {
  const i = process.argv.indexOf(k);
  return i < 0 ? d : process.argv[i + 1];
};
const mod = arg('--mod'),
  campaignName = String(arg('--campaign', '')).toUpperCase(),
  human = arg('--faction', 'Rebel'),
  file = arg('--file', null),
  seconds = +arg('--seconds', 30),
  incomePlanets = String(arg('--income', ''))
    .split(',')
    .map(s => s.trim().toUpperCase())
    .filter(Boolean);

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), mod ? [mod] : []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(n => re.test(n))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};

const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData, startingGalaxy } = await import('../public/js/game/galaxy.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { GalacticStoryHost } = await import('../public/js/game/galacticstory.js');
const { GalacticAI } = await import('../public/js/game/galacticai.js');
const { GalacticBattles } = await import('../public/js/game/galacticbattles.js');
const { GalacticVictory } = await import('../public/js/game/galacticvictory.js');
const { PendingBattle } = await import('../public/js/game/galacticpending.js');
const { stepVisibility } = await import('../public/js/game/galacticfog.js');
const { GTICK } = await import('../public/js/game/galacticnet.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { loadBlackMarket } = await import('../public/js/game/blackmarket.js');

const nothing = new Proxy(function () {}, {
  get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : nothing),
  apply: () => nothing
});
const data = await loadCampaignData();
await loadBlackMarket().catch(() => null);
const campaign = data.campaigns.get(campaignName);
if (!campaign) throw new Error('no campaign ' + campaignName);
const sides = [
  ...new Set(
    [...campaign.tuples('Starting_Credits'), ...campaign.tuples('Home_Location')]
      .map(t => db.faction(t[0])?.name)
      .filter(f => f && db.faction(f).bool('Is_Playable'))
  )
];
const players = sides.map(faction =>
  faction.toUpperCase() === human.toUpperCase()
    ? { human: true, peer: 0, name: 'P0', faction, color: '#ffffff' }
    : { human: false, faction, difficulty: 'medium', color: '#ffffff' }
);
const setup = { mode: 'galactic', type: 'campaign', campaign: campaign.name, faction: human, difficulty: 'medium', seed: 4242, players };
const game = Object.create(GalacticGame.prototype);
Object.assign(game, { setup, progress() {}, audio: nothing, galacticLog: nothing, fleetViews: new Map(), listeners: [], holds: new Map(), speed: 1, paused: false, over: false });
const proto = GalacticGame.prototype;
for (const k of ['fleetView', 'syncFleetViews', 'message', 'refreshLanguage', 'fit', 'showMessage', 'showStoryDialog', 'showScreenText', 'attachParticle', 'detachParticle']) {
  const d = Object.getOwnPropertyDescriptor(proto, k);
  if (!d || typeof d.value === 'function') game[k] = () => {};
}
for (const k of ['ui', 'overview', 'radar', 'planetInfo', 'scriptUI', 'movies', 'neutralizePopup']) {
  let d = null;
  for (let o = proto; o && !d; o = Object.getPrototypeOf(o)) d = Object.getOwnPropertyDescriptor(o, k);
  if (!d || 'value' in d) game[k] = nothing;
}
game.data = data;
seedSim(setup.seed >>> 0);
const g = (game.galaxy = startingGalaxy(data, campaign));
g.active = db.faction(human)?.name || human;
g.budgetCreditChange = (owner, amount) => game.ai?.creditChange?.(owner, amount);
g.storyEntry = (fleet, planet) => !!game.story?.entryAllowed?.(fleet, planet);
g.onBounce = (fleet, to) => game.story?.fleetBounced?.(fleet, g.planets[to]);
g.onDepart = () => {};
game.victory = new GalacticVictory(game);
game.me = g.active;
stepVisibility(g, game.me);
game.story = await GalacticStoryHost.create(game, { warm: false });
game.ai = await GalacticAI.create(game);
if (game.story?.unwarmed) {
  game.story.unwarmed = false;
  await game.story.warm();
}
game.battles = new GalacticBattles(game);
game.pendingBattle = new PendingBattle(game);
const track = process.argv.includes('--track') && (await import('../public/js/game/galacticeconomy.js'));
let nextTrack = 0;
for (let t = 0; t < seconds; t += GTICK) {
  if (game.story.pending?.size) await Promise.all([...game.story.pending.values()]);
  game.simulate(GTICK);
  if (track && (g.time || 0) >= nextTrack) {
    nextTrack += 1;
    const me = g.planets.filter(p => p.owner === g.active);
    console.log(`TRACK|${(g.time || 0).toFixed(2)}|income=${track.playerIncome(g, g.active)}|credits=${g.players.find(p => p.faction === g.active)?.credits}|` +
      me.map(p => `${p.name}=${p.politicalValue ?? '-'}`).join(','));
  }
}
const messages = game.story.messages || new Map();
for (const [name, lines] of messages) {
  if (file && name.toLowerCase() !== file.toLowerCase()) continue;
  console.log(`== ${name} (${lines.length} lines)`);
  for (const l of lines) console.log(l);
}
if (incomePlanets.length) {
  const { planetIncome } = await import('../public/js/game/galacticeconomy.js');
  for (const p of g.planets.filter(p => incomePlanets.includes(String(p.name).toUpperCase()))) {
    const terms = [];
    const total = planetIncome(g, p, p.owner, null, terms);
    console.log(`INCOME|${p.name}|${p.owner}|${total}|` + terms.map(t => `${t.label}=${t.value}`).join('|'));
  }
}
for (const k of String(arg('--values', ''))
  .split(',')
  .map(s => s.trim())
  .filter(Boolean)) {
  const v = game.story.values instanceof Map ? game.story.values.get(k) : game.story.values?.[k];
  console.log(`VALUE|${k}|${JSON.stringify(v)}`);
}
