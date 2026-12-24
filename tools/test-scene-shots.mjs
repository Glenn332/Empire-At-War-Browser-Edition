// The moving scenes of a mod (sceneshots.js): what a script may ask for, where a ship is during its jump, and a camera that
// keeps out of hulls and shows the ship it is about.
import assert from 'node:assert/strict';
import { backdropOf, cameraAt, craftOf, hullOf, judge, outside, pictureOf, placeIn, planShot, planWide, shotOf, shotsOf, viewOf, viewsOf } from '../public/js/game/sceneshots.js';
import { sceneOf } from '../public/js/game/controlscreens.js';

// ---- the tables of a script, or what another page sent, within limits ----
const [place] = viewOf([{ From: { Ahead: 2, Beside: 0.5, Nonsense: 4 }, Lens: [200, 1] }]);
assert.equal(place.From.Ahead, 2);
assert(!('Nonsense' in place.From));
assert.deepEqual(place.To, place.From, 'a camera without a second place stays');
assert(place.Lens[0] <= 90 && place.Lens[1] >= 8);
assert.equal(place.Follows, false);
assert.deepEqual(viewsOf(null), {});
assert.equal(shotOf(null), null);
assert.deepEqual(shotOf({ units: [4, 'x', 7], craft: 'Theirs', views: ['Side'], length: 1000 }), {
  units: [4, 7], all: false, craft: null, beyond: [], views: ['Side'], length: 60, title: null, detail: null
});
assert(shotsOf(Array.from({ length: 500 }, () => ({}))).length < 100);
assert.equal(backdropOf({ views: [] }), null);
assert.equal(backdropOf({ views: ['Side'] }).length, 9);

// a scene without any of it is the one every mod had before
assert.deepEqual(sceneOf({ title: 'Hello', at: { unit: 3 } }), {
  title: 'Hello', detail: '', length: 6, at: { unit: 3 }, size: null, shots: [], isWon: null, shakes: false, stays: false, letsGo: false
});

// ---- where ships are ----
const ship = (id, x, y, more = {}) => ({ id, x, y, z: 0, heading: 0, speed: 0, hitA: 500, hitB: 150, hitC: 80, hitZ: 10, player: { id: 0 }, ...more });
const sailing = ship(1, 0, 0, { speed: 20 });
assert.deepEqual(placeIn(sailing, 3), { x: 60, y: 0, z: 0, h: 0 });
const arriving = ship(2, -9000, 0, { hyper: { f: 0, tx: 1000, ty: 0, h: 0, shown: false } });
assert(Math.abs(placeIn(arriving, 10).x - 1000) < 1, 'it ends at its place');
assert(placeIn(arriving, 0).x > -5000, 'the camera is not dragged along the streak');
assert(placeIn(arriving, 0).x <= placeIn(arriving, 3).x);

const box = hullOf(sailing);
assert.equal(outside(0, 0, 0, placeIn(sailing), box), 0);
assert(Math.abs(outside(0, 250, 0, placeIn(sailing), box) - 100) < 1e-9);

// ---- the shot that is chosen ----
const views = Object.entries(
  viewsOf({
    Side: [{ From: { Ahead: 0.6, Across: 3, Up: 0.5 }, To: { Ahead: -0.6, Across: 3, Up: 0.5 }, Look: { Ahead: 0 }, Lens: [40, 40], Follows: true }],
    Inside: [{ From: { Ahead: 0 }, Look: { Ahead: 1 }, Follows: true }]
  })
);
const still = { length: 4, aspect: 1.6, random: () => 0.5 };
const alone = planShot({ units: [sailing] }, [sailing], [], views, still);
assert.equal(alone.name, 'Side', 'never from inside the hull');
for (const seconds of [0, 2, 4]) {
  const at = placeIn(sailing, seconds),
    camera = cameraAt(alone, seconds, at),
    seen = pictureOf(camera, still.aspect)([at.x, at.y, at.z]);
  assert(seen.ahead > 0 && Math.abs(seen.across) < 0.3 && Math.abs(seen.up) < 0.4, `the ship is in the middle after ${seconds} s`);
  assert(outside(...camera.eye, at, hullOf(sailing)) > 100);
}
assert.equal(planShot({ units: [sailing] }, [sailing], [], views.slice(1), still), null, 'no shot rather than a bad one');

// a wall on one side sends the camera to the other
const wallOn = side => ship(9, 0, side * 900, { hitA: 2500, hitB: 500, hitC: 2000 });
for (const side of [1, -1]) {
  const shot = planShot({ units: [sailing, wallOn(side)] }, [sailing], [], views, still);
  assert(shot && Math.sign(cameraAt(shot, 0, placeIn(sailing)).eye[1]) === -side);
}

// all ships at once
const fleet = [ship(1, 0, 0), ship(2, 1500, 800), ship(3, -1200, 900)],
  wide = planWide({ units: fleet }, fleet, still),
  seeAll = pictureOf(cameraAt(wide, 0, wide.middle), still.aspect);
assert.equal(wide.name, 'All');
assert(fleet.filter(unit => { const seen = seeAll([unit.x, unit.y, unit.z]); return seen.ahead > 0 && Math.abs(seen.across) < 1 && Math.abs(seen.up) < 1; }).length >= 2);
assert(Number.isFinite(judge(alone, [], still.aspect, { x: 0, y: 0, z: 1 })));

// a craft of the side that is asked for, and none that is still on its way
const craft = (id, side, more) => ({ id, x: 1500, y: 0, z: 0, heading: 0, isFighter: true, player: { id: side }, ...more });
const world = { units: [sailing, craft(20, 0), craft(21, 1), craft(22, 0, { hyper: { f: 0, tx: 0, ty: 0, h: 0, shown: false } })] };
assert.equal(craftOf(world, unit => unit.player.id === 1).id, 21);
assert.equal(craftOf(world, unit => unit.player.id === 0).id, 20);
assert.equal(craftOf(world, () => false), null);
console.log('scene shots ok');
