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
const named = (hulls, n) => hulls.filter(h => h.o.u.type.name === n);
const frontEdge = hulls => Math.max(...hulls.map(h => h.along + h.a));
{
  // A small fleet's line is no wider than its guns cover: at most 0.6 of the Star Destroyer's reach (2000) to each side
  // of the middle. Five Star Destroyers make a line of four with the fifth behind.
  const hulls = laid(fleet({ Star_Destroyer: 5 })),
    rows = [...new Set(hulls.map(h => h.along.toFixed(3)))].map(Number).sort((a, b) => b - a),
    front = hulls.filter(h => near(h.along, rows[0], 0.01));
  assert.deepEqual([rows.length, front.length], [2, 4], 'five Star Destroyers: four abreast and one behind');
  const half = Math.max(...front.map(h => Math.abs(h.left) + h.b));
  assert(half <= 0.6 * 2000, `the line reaches ${half.toFixed(0)} to each side, within 1200`);
}
{
  // A big fleet widens its line rather than be more than half as deep as it is wide.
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
  // The toughest in the front line and in its middle; one of each type opposite another across the heading.
  const hulls = laid(fleet({ Calamari_Cruiser: 3, Star_Destroyer: 4 })),
    front = Math.max(...hulls.map(h => h.along)),
    cruisers = named(hulls, 'Calamari_Cruiser');
  assert(
    cruisers.every(h => near(h.along, front)),
    'the Calamari Cruisers (10500 health and shields to the Star Destroyer 9500) take the front line'
  );
  assert(
    cruisers.some(h => near(h.left, 0)),
    'one of them in its middle'
  );
  const mirrored = hulls.every(h => hulls.some(g => g.o.u.type === h.o.u.type && near(g.along, h.along) && near(g.left, -h.left)));
  assert(mirrored, 'every ship has one of its type opposite it across the heading, or stands on it');
}
{
  // The Empire fleet by role. The Star Destroyers make the line; the Victories, Acclamators and Tartans, less than half
  // as long, stand on its flanks rather than behind it.
  const hulls = laid(empire),
    caps = named(hulls, 'Star_Destroyer'),
    frigates = [...named(hulls, 'Victory_Destroyer'), ...named(hulls, 'Acclamator_Assault_Ship')],
    tartans = named(hulls, 'Tartan_Patrol_Cruiser'),
    broadsides = named(hulls, 'Broadside_Class_Cruiser'),
    fighters = named(hulls, 'TIE_Fighter_Squadron'),
    bombers = named(hulls, 'TIE_Bomber_Squadron'),
    transports = named(hulls, 'Imperial_Landing_Craft');
  const first = caps.filter(c => near(c.along, Math.max(...caps.map(h => h.along)), 0.01)),
    bow = frontEdge(first),
    stern = Math.min(...first.map(c => c.along - c.a)),
    smalls = [...frigates, ...tartans];
  assert.equal(first.length, 4, 'four Star Destroyers in the front line');
  assert(
    smalls.every(h => h.along + h.a <= bow + 1e-6 && h.along - h.a >= stern - 1e-6),
    'every small ship stands in the front line, between the bows and the sterns of its Star Destroyers'
  );
  const beside = first.map(c => smalls.filter(h => Math.abs(h.left - c.left) < c.b + 400));
  assert(
    beside.every(list => list.length > 0),
    'every Star Destroyer of the front line has a small ship beside it'
  );
  assert(
    tartans.every(t => smalls.filter(h => near(h.left, t.left, 1) && !tartans.includes(h)).every(h => h.along < t.along)),
    'the Tartans, built against fighters and bombers, stand nearest the bows in their columns'
  );
  // The Broadsides reach 3000, a thousand further than the Star Destroyers: they stand that far back, and their guns
  // still reach past the front line.
  assert(
    broadsides.every(b => bow - (b.along + b.a) >= 1000 - 1e-6 && bow - b.along < 3000),
    'the Broadsides stand at least 1000 behind the front, within their reach of it'
  );
  const ships = [...caps, ...smalls, ...broadsides];
  assert(
    fighters.every(h => h.along - h.a > frontEdge(ships)),
    'fighters lead ahead of every ship'
  );
  assert(
    bombers.every(h => h.along + h.a < stern),
    'bombers, which enemy fighters and corvettes go for first, wait behind the front line'
  );
  const behind = Math.min(...[...ships, ...bombers].map(h => h.along - h.a));
  assert(
    transports.every(h => h.along + h.a < behind),
    'transports, which nearly every priority set takes first, follow behind everything'
  );
}
{
  // A lone capital ship leads a line, not a column: the smaller ships stand at its sides, none behind it.
  const hulls = laid(fleet({ Star_Destroyer: 1, Victory_Destroyer: 2, Acclamator_Assault_Ship: 1 })),
    sd = named(hulls, 'Star_Destroyer')[0],
    others = hulls.filter(h => h !== sd);
  assert(
    others.every(
      h => Math.abs(h.left - sd.left) >= sd.b + h.b && h.along + h.a <= sd.along + sd.a + 1e-6 && h.along - h.a >= sd.along - sd.a - 1e-6
    ),
    'the Victories and the Acclamator stand beside the Star Destroyer, within its length'
  );
  assert(
    named(hulls, 'Victory_Destroyer').some(v => v.left > sd.left) && named(hulls, 'Victory_Destroyer').some(v => v.left < sd.left),
    'a Victory at either side'
  );
}
{
  // Small ships the line has no room for guard the transports: a Star Destroyer's sides hold four Tartans each.
  const hulls = laid(fleet({ Star_Destroyer: 1, Tartan_Patrol_Cruiser: 10, Imperial_Landing_Craft: 3 })),
    sd = named(hulls, 'Star_Destroyer')[0],
    tartans = named(hulls, 'Tartan_Patrol_Cruiser'),
    transports = named(hulls, 'Imperial_Landing_Craft'),
    dist = (p, q) => Math.hypot(p.along - q.along, p.left - q.left),
    level = tartans.filter(t => t.along - t.a >= sd.along - sd.a - 1e-6);
  assert.equal(level.length, 8, 'eight Tartans beside the Star Destroyer');
  assert.equal(level.filter(t => t.left > sd.left).length, 4, 'four at each side');
  assert(
    tartans.filter(t => !level.includes(t)).every(t => Math.min(...transports.map(l => dist(t, l))) < dist(t, sd)),
    'the other two stand nearer the transports than the Star Destroyer'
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
