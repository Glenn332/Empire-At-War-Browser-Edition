// The corruption mission maps hold the mission once for each faction that can own the planet; a mission plays only the
// defender's version. Story missions keep everything on their map.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(name => pattern.test(name)));
  }
  const name = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = name && archive.read(name);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadMap } = await import('../public/js/ted.js');
const { authoredMapOwner, keepDefendersVersion, ensureMissionPlayers, missionMapActor } = await import('../public/js/game/linktactical.js');

const missionSetup = (mode, attacker, defender) => ({
  mode,
  teamFactions: [attacker, defender],
  players: [{ human: true, team: 0 }, { team: 1 }],
  linkedTactical: { attacker, defender },
  onlyDefendersVersion: true
});
const actorOwners = (setup, map) =>
  new Set(map.objects.filter(object => missionMapActor(setup, object)).map(object => authoredMapOwner(setup, object)));

const corruptionMaps = new Set();
for (const planet of db.types.values())
  for (let choice = 1; choice <= 3; choice++) {
    const file = planet.str(`Corruption_${choice}_Tactical_Map_Name`).trim();
    if (file) corruptionMaps.add(file);
  }
assert(corruptionMaps.size > 20, 'the corruption missions have their own maps');

let checked = 0;
for (const file of corruptionMaps) {
  const mode = /^_Land/i.test(file) ? 'land' : 'space';
  const whole = await loadMap(file);
  assert(whole.hasFactionVersions, file);
  for (const [defender, other] of [
    ['Empire', 'Rebel'],
    ['Rebel', 'Empire']
  ]) {
    const setup = missionSetup(mode, 'Underworld', defender),
      map = { ...whole };
    const before = actorOwners(setup, map);
    keepDefendersVersion(setup, map);
    ensureMissionPlayers(setup, map);
    const after = actorOwners(setup, map);
    assert(!after.has(other), `${file}: ${other} stays out of a mission against ${defender}`);
    assert.equal(after.has(defender), before.has(defender), `${file}: ${defender} keeps its version`);
    assert.equal(after.has('Underworld'), before.has('Underworld'), `${file}: the attacker keeps its units`);
    assert(!setup.teamFactions.includes(other), `${file}: no third player`);
    const markers = list => list.filter(object => object.type.bool('Is_Marker')).length;
    assert.equal(markers(map.objects), markers(whole.objects), `${file}: markers stay`);
    checked++;
  }
  const savedBefore = { ...whole },
    savedSetup = { ...missionSetup(mode, 'Underworld', 'Empire'), onlyDefendersVersion: undefined };
  keepDefendersVersion(savedSetup, savedBefore);
  assert.equal(savedBefore.objects.length, whole.objects.length, `${file}: a battle saved before the rule keeps its numbering`);
}

const story = await loadMap('EM15_The_Destruction_of_Alderaan.TED'),
  count = story.objects.length;
keepDefendersVersion(missionSetup('space', 'Empire', 'Rebel'), story);
assert.equal(story.objects.length, count, 'a story mission keeps its whole map');
console.log(`corruption maps OK (${checked} missions on ${corruptionMaps.size} maps)`);
process.exit(0);
