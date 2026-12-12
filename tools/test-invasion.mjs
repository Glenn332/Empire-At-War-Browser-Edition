import assert from 'node:assert/strict';
import { openGame } from './megfs.mjs';
import { fileURLToPath } from 'node:url';
const mod = process.argv.indexOf('--mod');
const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), mod >= 0 ? [process.argv[mod + 1]] : []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(n => re.test(n))));
  }
  const key = decodeURIComponent(path.replace(/^asset\//, ''))
    .replaceAll('/', String.fromCharCode(92))
    .toUpperCase();
  const data = archive.read(key);
  return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
const { loadCampaignData, startingGalaxy, snapshotGalaxy, applyGalaxy, forceKind } = await import('../public/js/game/galaxy.js');
const { embarkGround, canLand, landFriendly, invasionForces, applyInvasionResult, companyTransport, tacticalTransportType } = await import(
  '../public/js/game/invasion.js'
);
await loadGameData();
const { pathfinder, consolidatedCompanies, structureMarkers } = await import('../public/js/game/campaignland.js');

{
  const brigade = db.type('Rebel_Artillery_Brigade'),
    spotter = brigade && db.type(brigade.str('Ignore_For_Reoptimization').trim());
  if (brigade && spotter) {
    const gun = db.type(brigade.list('Company_Units').find(n => n.toUpperCase() !== spotter.name.toUpperCase())),
      squad = (guns, spotters) => [
        { members: [...Array.from({ length: guns }, () => ({ dead: false, type: gun })), ...Array.from({ length: spotters }, () => ({ dead: false, type: spotter }))] }
      ];
    const rec = [{ gid: 'x', type: brigade.name }, { gid: 'y', type: brigade.name }];
    assert.deepEqual(
      consolidatedCompanies(rec, new Map([['x', squad(1, 2)], ['y', squad(1, 0)]])),
      ['y'],
      'artillery brigades pack their guns into the last company, spotters not counted'
    );
    assert.deepEqual(consolidatedCompanies(rec, new Map([['x', squad(0, 2)], ['y', squad(0, 1)]])), [], 'a brigade with only spotters left is lost');
  }
}const { LandWorld } = await import('../public/js/game/land.js');
const { loadMap } = await import('../public/js/ted.js');
const data = await loadCampaignData();
const campaign =
  mod < 0
    ? data.campaigns.get('SANDBOX_EQUAL_FOOTING_REBEL')
    : [...data.campaigns.values()].find(c => c.list('Locations').length > 40 && c.tuples('Starting_Forces').length > 100);
assert(campaign, 'Campaign fixture exists');
const G = () => startingGalaxy(data, campaign);
const own = G().planets.find(p => p.garrison.some(u => db.type(u.type.list('Company_Transport_Unit')[0])));
assert(own);
const g = G(),
  p = g.planets[own.index],
  owner = p.owner;
const before = p.garrison.filter(u => u.owner === owner).length;
const originals = p.garrison.slice();
const f = embarkGround(g, p.index, owner);
assert(f && f.units.some(u => u.carries));
assert(p.garrison.length < before);
assert(canLand(g, f, p.index));
assert(landFriendly(g, f, p.index));
assert.equal(p.garrison.length, before, 'Friendly embark/land round trip preserves companies');
assert(
  originals.every(u => p.garrison.includes(u)),
  'Default round trip preserves original company records'
);
const selective = G(),
  sp = selective.planets[own.index],
  so = sp.owner;
const chosen = sp.garrison.find(u => u.owner === so && companyTransport(u.type));
const groundType = chosen.type,
  transportType = companyTransport(groundType),
  metadata = { story: 'identity probe' };
chosen.storyMetadata = metadata;
chosen.markerId = 913;
chosen.checkContestedSpace = false;
const rest = sp.garrison.filter(u => u !== chosen);
const orbitFleet = slot => ({ owner: so, units: [], planet: sp.index, pos: null, path: [], dest: -1, leg: null, slot });
const existing = orbitFleet(0);
selective.fleets = [existing];
assert.equal(embarkGround(selective, sp.index, so, { records: [] }), null, 'Empty selection moves no companies');
assert.equal(
  embarkGround(selective, sp.index, so, { records: [chosen], fleet: { ...existing } }),
  null,
  'A stale fleet reference cannot receive companies'
);
const slotted = embarkGround(selective, sp.index, so, { records: [chosen], slot: 2 });
assert(slotted && slotted !== existing && slotted.slot === 2, 'An explicit empty slot creates its own fleet');
assert.deepEqual(existing.units, [], 'Embarking into another slot leaves existing ships untouched');
assert.equal(slotted.units[0], chosen);
assert.equal(chosen.type, transportType);
assert.equal(chosen.carries, groundType);
assert.equal(chosen.owner, so);
assert.equal(chosen.storyMetadata, metadata);
assert.equal(chosen.markerId, 913);
assert.equal(chosen.checkContestedSpace, false);
assert.deepEqual(sp.garrison, rest, 'Only selected companies leave the ground');
assert.equal(tacticalTransportType({ type: groundType }), transportType, 'Bare company space roster resolves its authored transport');
assert.equal(tacticalTransportType(chosen), transportType, 'Embarked company resolves the same transport');
const ordinary = [...db.types.values()].find(t => forceKind(t) === 'starship');
assert(ordinary);
assert.equal(tacticalTransportType({ type: ordinary }), ordinary, 'A warship is never converted to a troop transport');
const retainedShip = { type: ordinary };
existing.units.push(retainedShip);
const hostileOwner = db
  .faction(so)
  .list('Enemies')
  .find(n => db.faction(n));
assert(hostileOwner);
const blocker = { ...orbitFleet(1), owner: hostileOwner, units: [{ type: ordinary }] };
selective.fleets.push(blocker);
assert.equal(landFriendly(selective, slotted, sp.index, { records: [chosen] }), false, 'A hostile orbital ship blocks friendly landing');
assert(slotted.units.includes(chosen));
assert(!sp.garrison.includes(chosen));
selective.fleets = selective.fleets.filter(f => f !== blocker);
assert.equal(landFriendly(selective, slotted, sp.index, { records: [] }), false, 'Empty landing selection moves no companies');
assert(landFriendly(selective, slotted, sp.index, { records: [chosen] }));
assert(sp.garrison.includes(chosen));
assert.equal(chosen.type, groundType);
assert.equal(chosen.carries, null);
assert.equal(chosen.storyMetadata, metadata);
assert.equal(chosen.markerId, 913);
assert(!selective.fleets.includes(slotted), 'Landing the last company removes its empty orbital fleet');
const added = embarkGround(selective, sp.index, so, { records: [chosen], fleet: existing });
assert.equal(added, existing);
assert(existing.units.includes(chosen));
assert(existing.units.includes(retainedShip));
const otherCargo = { type: transportType, carries: groundType, owner: so };
existing.units.push(otherCargo);
assert(landFriendly(selective, existing, sp.index, { records: [chosen] }));
assert.deepEqual(existing.units, [retainedShip, otherCargo], 'Selective landing preserves the fleet, its warship and unselected cargo');
assert(!sp.garrison.includes(otherCargo));
assert.equal(chosen.type, groundType);
assert.equal(chosen.storyMetadata, metadata);
const company = p.garrison.find(u => u.type.list('Company_Units').length > 1)?.type;
if (company) {
  const nominal = company.list('Company_Units').length;
  const records = [
    { gid: 'a', type: company.name },
    { gid: 'b', type: company.name }
  ];
  const members = n => [{ members: Array.from({ length: n }, () => ({ dead: false })) }];
  assert.equal(
    consolidatedCompanies(
      records,
      new Map([
        ['a', members(Math.ceil(nominal / 2))],
        ['b', members(0)]
      ])
    ).length,
    1
  );
  assert.equal(
    consolidatedCompanies(
      records,
      new Map([
        ['a', members(Math.floor(nominal / 2) - 1)],
        ['b', members(0)]
      ])
    ).length,
    0
  );
  assert.equal(
    consolidatedCompanies(
      records,
      new Map([
        ['a', members(Math.ceil(nominal / 3))],
        ['b', members(Math.ceil(nominal / 3))]
      ])
    ).length,
    1,
    'Partial companies consolidate before threshold'
  );
}
if (mod < 0) {
  assert.equal(
    pathfinder([
      { gid: 'x', type: 'Rebel_Tank_Buster_Squad' },
      { gid: 'y', type: 'Rebel_Infantry_Squad' }
    ]).gid,
    'y'
  );
  const map = await loadMap('_Land_Planet_Bestine_02.ted');
  assert(map.terrain);
  assert(structureMarkers(map, db.type('U_Ground_Barracks')).length);
  assert(structureMarkers(map, db.type('R_Ground_Base_Shield')).every(m => m.type.name === 'Base Shield Structure Position'));
}
const attack = embarkGround(g, p.index, owner);
const foe = [...db.factions.values()].find(t => t.name !== owner && t.bool('Is_Playable')).name;
const target = g.planets.find(x => x !== p && !x.background && x.type.bool('Planet_Surface_Accessible', true));
target.owner = foe;
target.garrison = [{ type: own.garrison[0]?.type || attack.units.find(u => u.carries).carries, owner: foe }];
target.groundStructures = [];
g.fleets = g.fleets.filter(x => x.planet !== target.index);
attack.planet = target.index;
target.station = p.station;
target.stationOwner = foe;
if (target.station) assert(!canLand(g, attack, target.index), 'Station blocks an ordinary invasion');
target.station = null;
assert(canLand(g, attack, target.index));
if (db.faction(owner)?.list('Enemies').some(n => n.toUpperCase() === foe.toUpperCase())) {
  // A hostile fleet in orbit blocks the landing, but not one that is all stealthed (a smuggler, a cloaked infiltrator).
  const ship = attack.units.find(u => !u.carries)?.type || attack.units[0].type,
    guard = { owner: foe, planet: target.index, units: [{ type: ship, stealth: false }], path: [], dest: -1, leg: null, pos: null };
  g.fleets.push(guard);
  assert(!canLand(g, attack, target.index), 'a visible hostile fleet blocks the landing');
  guard.units[0].stealth = true;
  assert(canLand(g, attack, target.index), 'a stealthed hostile fleet does not block the landing');
  g.fleets.splice(g.fleets.indexOf(guard), 1);
}
const forces = invasionForces(g, target.index, owner);
const ship = attack.units.find(u => !u.carries);
const result = {
  mode: 'land',
  planet: target.index,
  sides: [owner, foe],
  winner: 'attacker',
  participants: forces.map(u => u.gid),
  alive: [forces[0].gid]
};
const credits = g.players.find(p => p.faction === owner)?.credits;
applyInvasionResult(g, result);
assert.equal(target.owner, owner);
assert.equal(target.garrison.length, 1);
assert.equal(target.garrison[0].type.name, forces[0].type);
assert(!attack.units.some(u => u.carries), 'Both dead and landed transports leave the orbital fleet');
if (ship) assert(attack.units.includes(ship), 'Space ships stay in orbit');
const snap = snapshotGalaxy(g),
  restored = G();
applyGalaxy(restored, snap);
assert.deepEqual(snapshotGalaxy(restored), snap, 'Battle restart preserves credits, rewards, cargo, fleets and ownership');
const player = g.players.find(p => p.faction === owner);
if (player && db.faction(owner).bool('Is_Playable')) {
  assert.equal(player.credits, credits + target.type.num('Planet_Capture_Bonus_Reward', 0));
  const credited = player.credits;
  target.owner = foe;
  applyInvasionResult(g, { ...result, participants: [], alive: [] });
  assert.equal(player.credits, credited, 'A recapture never pays the same player twice');
}
const lost = G(),
  source = lost.planets[own.index],
  lf = embarkGround(lost, source.index, source.owner);
const lp = lost.planets.find(p => !p.background && p !== source);
lp.owner = foe;
lf.planet = lp.index;
const ids = invasionForces(lost, lp.index, source.owner);
applyInvasionResult(lost, {
  mode: 'land',
  planet: lp.index,
  sides: [source.owner, foe],
  winner: 'defender',
  participants: ids.map(u => u.gid),
  alive: []
});
assert.equal(lp.owner, foe);
assert(!lost.fleets.some(f => f === lf && f.units.some(u => u.carries)));
const over = G(),
  op = over.planets[own.index],
  of = embarkGround(over, op.index, op.owner),
  cargo = of.units.find(u => u.carries);
over.fleets = over.fleets.filter(f => f === of || f.planet !== op.index || f.owner !== of.owner);
of.units = Array.from({ length: db.constants.num('Max_Ground_Forces_On_Planet', 10) + 2 }, () => ({ ...cargo }));
op.owner = foe;
op.garrison = [];
op.groundStructures = [];
op.station = null;
const os = invasionForces(over, op.index, of.owner),
  oi = os.map(u => u.gid);
applyInvasionResult(over, { mode: 'land', planet: op.index, sides: [of.owner, foe], winner: 'attacker', participants: oi, alive: oi });
assert.equal(op.garrison.length, db.constants.num('Max_Ground_Forces_On_Planet', 10));
assert.equal(
  over.fleets.filter(f => f.planet === op.index && f.owner === of.owner).flatMap(f => f.units).length,
  2,
  'Overflow remains in orbit'
);
{
  const ev = G(),
    ep = ev.planets[own.index],
    ef = embarkGround(ev, ep.index, ep.owner),
    ecargo = ef.units.find(u => u.carries),
    ctypeOwner = ep.owner,
    ctype = ecargo.carries;
  ep.owner = foe;
  ep.garrison = [{ type: ctype, owner: foe }, { type: ctype, owner: foe }];
  const attacker = ef.owner,
    eu = invasionForces(ev, ep.index, attacker).map(u => u.gid),
    // Starting forces may already put the same company type in a transport elsewhere, so only units that appear count.
    had = new Set(ev.fleets.flatMap(f => f.units));
  applyInvasionResult(ev, { mode: 'land', planet: ep.index, sides: [attacker, foe], winner: 'attacker', participants: [...eu, 'g:0', 'g:1'], alive: [...eu, 'g:1'] });
  const out = ev.fleets.filter(f => f.owner === foe).flatMap(f => f.units.filter(u => !had.has(u)));
  assert.equal(out.length, 1, 'a defender that retreated from the surface leaves in its transport');
  assert.equal(out[0].carries, ctype);
  assert(!ep.garrison.some(u => u.owner === foe), 'and is no longer on the surface');
}
// Companies ordered onto the same pad reserve space before leaving orbit.
{
  const point = { x: 500, y: 500, enable: 250, reinforce: true, side: 0 };
  const world = Object.assign(Object.create(LandWorld.prototype), {
    points: [point],
    transports: [],
    units: [{ structure: true, side: 1, x: 640, y: 500, noReinforce: 100 }],
    ally: (first, second) => first === second,
    isOpen: (x, y) => y >= 500,
    sameZone: (startX, startY, x) => x >= 380,
    inPlay: () => true
  });
  const reserve = () => {
    const spot = world.companyLandingSpot(0, point.x, point.y, []);
    const transport = { ...spot, craft: { dead: false }, inOrbit: true, stage: 'land' };
    world.transports.push(transport);
    return transport;
  };
  const first = reserve();
  assert.equal(first.x, point.x);
  assert.equal(first.y, point.y);
  for (let i = 0; i < 3; i++) {
    const next = reserve();
    assert.ok(next.y >= 500 && next.x >= 380);
    assert.ok(!world.reinforcementBlocked(0, next.x, next.y));
    assert.ok(Math.hypot(next.x - point.x, next.y - point.y) <= point.enable);
    for (const other of world.transports)
      if (other !== next) assert.ok(Math.hypot(next.x - other.x, next.y - other.y) >= 100);
  }
  point.enable = 50;
  const queued = reserve();
  assert.equal(queued.x, first.x);
  assert.equal(queued.y, first.y);
  first.inOrbit = queued.inOrbit = false;
  first.stage = 'unload';
  queued.anim = { step: () => true };
  world.updateTransports(1 / 30);
  assert.ok(!queued.landing);
  first.stage = 'leave';
  first.anim = { step: () => true };
  world.updateTransports(1 / 30);
  assert.ok(queued.landing);
  assert.ok(world.transports.slice(1, 4).every(transport => !transport.landing));
}

let finishSpawn;
const pending = { arriving: true, members: [0] },
  transport = {
    stage: 'land',
    pending,
    craft: { dead: false },
    anim: null,
    typeName: company?.name || cargo.carries.name,
    x: 0,
    y: 0,
    heading: 0,
    side: 0
  };
const fake = {
  squads: [pending],
  transports: [transport],
  spawn: () =>
    new Promise(resolve => {
      finishSpawn = resolve;
    }),
  scene: { remove() {} }
};
LandWorld.prototype.updateTransports.call(fake, 0);
assert.equal(transport.stage, 'unload');
assert(fake.squads.includes(pending), 'Unloading company keeps its presence and population reservation');
finishSpawn({ members: [] });
await Promise.resolve();
await Promise.resolve();
assert(!fake.squads.includes(pending));
{
  const { GalacticBattles } = await import('../public/js/game/galacticbattles.js');
  const og = G(),
    home = og.planets[own.index],
    carried = home.garrison.filter(u => u.owner === home.owner && db.type(u.type.list('Company_Transport_Unit')[0]));
  // Some campaigns start no planet with two such companies, so a second one is added.
  if (carried.length < 2) home.garrison.push({ type: carried[0].type, owner: home.owner });
  assert(home.garrison.filter(u => db.type(u.type.list('Company_Transport_Unit')[0])).length >= 2, 'Planet with two transportable companies');
  const b = embarkGround(og, home.index, home.owner),
    a = b && { owner: b.owner, planet: b.planet, units: b.units.splice(b.units.findIndex(u => u.carries), 1), pos: null, path: [], dest: -1, leg: null };
  if (a) og.fleets.push(a);
  assert(a && b && a !== b, 'Two orbiting fleets');
  const battles = new GalacticBattles({ galaxy: og });
  const picked = b.units.find(u => u.carries);
  const roster = battles.landForces(home.index, home.owner, { records: [picked] });
  assert.deepEqual(roster.leads, [picked], 'The dragged company lands first');
  assert.equal(roster.records.length, invasionForces(og, home.index, home.owner).length, 'Every ground company in orbit is in the reinforcement pool');
  assert(a.units.every(u => !u.carries || roster.records.includes(u)), 'Companies in the other fleet are reinforcements too');
}
console.log(
  `PASS: ${mod < 0 ? 'base game' : 'mod'} ${campaign.name}; selective embark/landing, fleet slots, record identity, tactical transports, clear-orbit gate, capture, orbit reinforcement pool, losses, ship retention, reward once and snapshot round trip`
);
