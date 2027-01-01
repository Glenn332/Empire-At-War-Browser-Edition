// Fleets travel without a hyperspace lane only between planets within MaximumFleetMovementDistance. A mod that leaves
// the setting out keeps its fleets on the lanes.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { openGame } from './megfs.mjs';
let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const archive = openGame(gameDir);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes || null, { status: bytes ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData, startingGalaxy } = await import('../public/js/game/galaxy.js');
const { findPath } = await import('../public/js/game/fleets.js');
const campaigns = await loadCampaignData(),
  campaign = campaigns.campaigns.get('SANDBOX_EQUAL_FOOTING_EMPIRE');

function galaxyWithReach(reach) {
  const setting = 'maximumfleetmovementdistance';
  if (reach === null) db.constants.props.delete(setting);
  else db.constants.props.set(setting, [String(reach)]);
  db.constants._raw?.clear();
  db.constants._num?.clear();
  return startingGalaxy(campaigns, campaign);
}
const offLaneLinks = galaxy =>
  galaxy.links.flatMap((links, from) =>
    links.filter(link => !link.route && link.to > from).map(link => ({ from, to: link.to, distance: link.cost }))
  );

const near = offLaneLinks(galaxyWithReach(100));
assert(near.length > 0, 'the base game setting links nearby planets that have no lane');
assert(near.every(link => link.distance <= 100));
const { from, to } = near[0];
assert.deepEqual(findPath(galaxyWithReach(100), from, to), [to], 'a fleet flies straight to a nearby planet without a lane');

for (const reach of [1, null]) {
  const galaxy = galaxyWithReach(reach);
  assert.equal(offLaneLinks(galaxy).length, 0, `only lanes with the setting at ${reach}`);
  assert(galaxy.links.flat().length > 0, 'the lanes stay');
  assert.notDeepEqual(findPath(galaxy, from, to), [to], 'the fleet has to follow the lanes');
}
console.log(`off-lane travel: ${near.length} nearby pairs without a lane at 100, none at 1 or without the setting`);
