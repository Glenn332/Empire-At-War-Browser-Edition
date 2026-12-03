// The fleet formation (fleetlayout.js arrange) a side's ships take at the start of a campaign space battle and that a
// computer player's call-in takes, laid out with the base game's ships and their models.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';
const mod = process.argv.indexOf('--mod');
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), mod < 0 ? [] : [process.argv[mod + 1]]);
globalThis.fetch = async input => {
  const path = String(input);
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    data = key && archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { Scene, Vector3 } = await import('../public/vendor/three/build/three.module.js');

// Check the default fleet and one unit per distinct travel model on outbound and return legs.
{
  const models = new Map([['default', []]]);
  for (const type of db.types.values()) {
    const model = type.str('Galactic_Fleet_Override_Model_Name');
    if (model) models.set(model, [{ type }]);
  }
  const game = Object.assign(Object.create(GalacticGame.prototype), {
    me: 'Empire', setup: {}, galaxy: { fleets: [] }, scene: new Scene(), fleetViews: new Map(), fleetLoading: new Set()
  });
  for (const [model, units] of models) {
    const fleet = { owner: game.me, units, pos: [0, 0, 0], leg: { dir: [0, 1, 0] } };
    game.galaxy.fleets.push(fleet);
    await game.fleetView(fleet);
    const view = game.fleetViews.get(fleet);
    assert.ok(view, model + ' loads');
    for (const direction of [[0, 1, 0], [3, -4, 2], [-3, 4, -2]]) {
      fleet.leg.dir = direction;
      game.placeFleet(fleet);
      const forward = new Vector3(0, 1, 0).applyQuaternion(view.inst.root.quaternion);
      assert.ok(forward.distanceTo(new Vector3(...direction).normalize()) < 1e-6, model + ' faces the destination');
    }
  }
}
const { preloadModels, getModelData, buildModel } = await import('../public/js/model.js');
const { arrange, footprint, shipClass } = await import('../public/js/game/campaignbattle.js');

const T = n => {
  const t = db.type(n);
  assert(t, n);
  return t;
};
const names = [
  'Star_Destroyer',
  'Victory_Destroyer',
  'Acclamator_Assault_Ship',
  'Tartan_Patrol_Cruiser',
  'Broadside_Class_Cruiser',
  'TIE_Fighter_Squadron',
  'TIE_Bomber_Squadron',
  'Imperial_Landing_Craft',
  'Calamari_Cruiser',
  'Nebulon_B_Frigate',
  'Corellian_Corvette'
];
await preloadModels(
  names
    .flatMap(n => [
      T(n).str('Space_Model_Name'),
      ...T(n)
        .list('Squadron_Units')
        .map(f => db.type(f)?.str('Space_Model_Name'))
    ])
    .filter(Boolean)
);
const fleet = spec => Object.entries(spec).flatMap(([n, k]) => Array.from({ length: k }, () => ({ type: T(n) })));

// Where a unit's hull is, seen from above, for a unit put at x,y facing `facing`: the model's nose points along its
// -Y axis and its left side along +X (the sim turns a model by its heading plus a right angle). A squadron takes its
// footprint round its origin. In the formation's own frame: along the heading, and to its left.
function hullAt(o, at, facing) {
  const t = o.u.type,
    m = getModelData(t.str('Space_Model_Name')),
    dx = o.x - at.x,
    dy = o.y - at.y,
    along0 = dx * Math.cos(facing) + dy * Math.sin(facing),
    left0 = -dx * Math.sin(facing) + dy * Math.cos(facing);
  if (!m) {
    const [len, beam] = footprint(t);
    return { o, along: along0, left: left0, a: len / 2, b: beam / 2, cls: shipClass(t) };
  }
  const { min, max } = buildModel(m, { headless: true }).box,
    k = t.num('Scale_Factor', 1);
  return {
    o,
    along: along0 - ((max.y + min.y) * k) / 2,
    left: left0 + ((max.x + min.x) * k) / 2,
    a: ((max.y - min.y) * k) / 2,
    b: ((max.x - min.x) * k) / 2,
    cls: shipClass(t)
  };
}
const laid = (list, at = { x: 0, y: 0 }, facing = 0) => arrange(list, at, facing).map(o => hullAt(o, at, facing));
const overlaps = hulls => {
  const out = [];
  for (let i = 0; i < hulls.length; i++)
    for (let j = i + 1; j < hulls.length; j++) {
      const p = hulls[i],
        q = hulls[j];
      if (Math.abs(p.along - q.along) < p.a + q.a && Math.abs(p.left - q.left) < p.b + q.b)
        out.push(`${p.o.u.type.name}/${q.o.u.type.name}`);
    }
  return out;
};
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

const empire = fleet({
  Star_Destroyer: 5,
  Victory_Destroyer: 4,
  Acclamator_Assault_Ship: 3,
  Tartan_Patrol_Cruiser: 4,
  Broadside_Class_Cruiser: 2,
  TIE_Fighter_Squadron: 4,
  TIE_Bomber_Squadron: 2,
  Imperial_Landing_Craft: 3
});
const rebel = fleet({ Calamari_Cruiser: 3, Nebulon_B_Frigate: 4, Corellian_Corvette: 6 });

{
  const [h] = laid(fleet({ Star_Destroyer: 1 }));
  assert(near(h.along, 0) && near(h.left, 0), 'a lone ship has the middle of its hull on the anchor');
  assert(!near(h.o.x, 0, 1), 'which for a Star Destroyer is not its origin');
}
for (const [name, list] of [
  ['the Empire fleet', empire],
  ['the Rebel fleet', rebel],
  ['forty Star Destroyers', fleet({ Star_Destroyer: 40 })],
  ['escorts alone', fleet({ Victory_Destroyer: 3, Tartan_Patrol_Cruiser: 5 })]
]) {
  const hulls = laid(list);
  assert.equal(hulls.length, list.length, `${name}: a spot for every unit`);
  assert.deepEqual(overlaps(hulls), [], `${name}: no two hulls overlap`);
}
{
  // The capital ships stand in lines across the heading, wider than deep, centred on the anchor.
  const hulls = laid(fleet({ Star_Destroyer: 12 })),
    width = Math.max(...hulls.map(h => h.left + h.b)) - Math.min(...hulls.map(h => h.left - h.b)),
    depth = Math.max(...hulls.map(h => h.along + h.a)) - Math.min(...hulls.map(h => h.along - h.a));
  assert(width > 2 * depth, `twelve capital ships make a line wider than deep (${width.toFixed(0)} x ${depth.toFixed(0)})`);
  assert(near(Math.max(...hulls.map(h => h.along + h.a)) + Math.min(...hulls.map(h => h.along - h.a)), 0), 'centred along the heading');
  const rows = [...new Set(hulls.map(h => h.along.toFixed(3)))].map(Number).sort((a, b) => b - a);
  assert.equal(rows.length, 2, 'in two lines');
  const front = hulls.filter(h => near(h.along, rows[0], 0.01)).map(h => h.left),
    back = hulls.filter(h => near(h.along, rows[1], 0.01)).map(h => h.left);
  assert.deepEqual([front.length, back.length], [6, 6], 'six in each');
  const place = (Math.max(...front) - Math.min(...front)) / (front.length - 1);
  assert(
    back.every(l => Math.min(...front.map(f => Math.abs(f - l))) > 0.4 * place),
    'and stands in the gaps of the line ahead, none straight behind another'
  );
}
{
  // Biggest in the front line; one of each type opposite another across the heading.
  const hulls = laid(fleet({ Calamari_Cruiser: 3, Star_Destroyer: 4 })),
    front = Math.max(...hulls.map(h => h.along));
  assert(
    hulls.filter(h => h.o.u.type.name === 'Calamari_Cruiser').every(h => near(h.along, front)),
    'the biggest capital ships take the front line'
  );
  const mirrored = hulls.every(h => hulls.some(g => g.o.u.type === h.o.u.type && near(g.along, h.along) && near(g.left, -h.left)));
  assert(mirrored, 'every ship has one of its type opposite it across the heading, or stands on it');
}
{
  // Escorts screen the capital ships, fighters and bombers lead, transports follow.
  const hulls = laid(empire),
    caps = hulls.filter(h => h.cls >= 5),
    escorts = hulls.filter(h => h.cls === 3 || h.cls === 4),
    small = hulls.filter(h => h.cls <= 1),
    transports = hulls.filter(h => h.cls === 2);
  const box = {
    front: Math.max(...caps.map(h => h.along + h.a)),
    back: Math.min(...caps.map(h => h.along - h.a)),
    side: Math.max(...caps.map(h => Math.abs(h.left) + h.b))
  };
  assert(
    escorts.every(h => h.along - h.a > box.front || Math.abs(h.left) - h.b > box.side),
    'each escort stands ahead of the capital ships or beside them'
  );
  assert(
    escorts.every(h => h.along + h.a > box.back),
    'and none behind them'
  );
  const ahead = Math.max(...[...caps, ...escorts].map(h => h.along + h.a));
  assert(
    small.every(h => h.along - h.a > ahead),
    'fighters and bombers lead ahead of every ship'
  );
  const behind = Math.min(...[...caps, ...escorts, ...small].map(h => h.along - h.a));
  assert(
    transports.every(h => h.along + h.a < behind),
    'transports follow behind every other ship'
  );
}
{
  // The formation turns with the facing and moves with the anchor, and comes out the same every time.
  const at = { x: 1000, y: -500 },
    facing = 2;
  const a = laid(empire),
    b = laid(empire, at, facing);
  assert(
    a.every((h, i) => near(h.along, b[i].along, 1e-6) && near(h.left, b[i].left, 1e-6)),
    'the same formation in its own frame, whatever the anchor and facing'
  );
  assert.deepEqual(
    arrange(empire, at, facing).map(o => [o.x, o.y]),
    arrange(empire, at, facing).map(o => [o.x, o.y]),
    'the same spots every time'
  );
}
assert.deepEqual(arrange([], { x: 0, y: 0 }, 0), [], 'no units, no spots');
console.log('ok');
