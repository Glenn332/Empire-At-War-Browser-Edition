// Sky ships per type (Tweaks, Battlefront mode): the standard sky is the one battles always had, 0 empties it, a
// galactic conquest battle never has ships in its sky, and a multiplayer client flies the host's value.
import assert from 'node:assert/strict';
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const { SKY, SKY_SHIPS, skyShipsPerType, skyScaled, noSkyShipsInConquest } = await import('../public/js/game/skywar.js');
const { skyLimits } = await import('../public/js/game/skysettings.js');

const game = setup => ({ setup });

// the standard sky is the old one: three squadrons, six dogfighters a side
delete globalThis.shooterSkyShips;
assert.equal(skyShipsPerType(game({})), SKY_SHIPS.standard);
assert.equal(skyScaled(skyLimits({}).skyFighters, SKY_SHIPS.standard), 3);
assert.equal(skyScaled(SKY.perSide, SKY_SHIPS.standard), 6);
assert.equal(Math.min(skyLimits({}).skyCapitals, SKY_SHIPS.standard), 1);

// the setting, read live, clamped
globalThis.shooterSkyShips = 0;
assert.equal(skyShipsPerType(game({})), 0);
assert.equal(skyScaled(SKY.perSide, 0), 0);
globalThis.shooterSkyShips = 8;
assert.equal(skyShipsPerType(game({})), 8);
assert.equal(skyScaled(skyLimits({}).skyFighters, 8), 8);
globalThis.shooterSkyShips = 99;
assert.equal(skyShipsPerType(game({})), SKY_SHIPS.max);

// galactic conquest: none, whatever the setting or the host's value
globalThis.shooterSkyShips = 8;
assert.equal(noSkyShipsInConquest(game({ campaign: { planet: 3 } })), true);
assert.equal(skyShipsPerType(game({ campaign: { planet: 3 } })), 0);
assert.equal(skyShipsPerType(game({ campaign: { planet: 3 }, skyShips: 5 })), 0);
assert.equal(noSkyShipsInConquest(game({})), false);

// multiplayer: the host's value, sent with the setup; a client of a host without it flies the standard sky
globalThis.shooterSkyShips = 1;
assert.equal(skyShipsPerType(game({ skyShips: 5, shooterNet: { role: 'client' } })), 5);
assert.equal(skyShipsPerType(game({ skyShips: 0, shooterNet: { role: 'client' } })), 0);
assert.equal(skyShipsPerType(game({ shooterNet: { role: 'client' } })), SKY_SHIPS.standard);

delete globalThis.shooterSkyShips;
console.log('sky ships per type ok');
