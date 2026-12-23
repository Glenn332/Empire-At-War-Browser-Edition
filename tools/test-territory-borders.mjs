// Borders on the galaxy map, which a mod asks for with <Territory_Borders> in <Map_Rules>: whose ground is whose, where the
// lines run, that they show what the player knows only, and that nothing is there without such a mod.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const mod = process.argv.indexOf('--mod'),
  archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), mod < 0 ? [] : [process.argv[mod + 1]]);
let script = null;
const SCRIPT = 'DATA\\XML\\MODSCRIPTS\\BORDERS.XML';
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys(), ...(script ? [SCRIPT] : [])].filter(name => pattern.test(name))));
  }
  const name = decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]);
  if (script && /borders\.xml$/i.test(name)) return new Response(script);
  const key = archive.resolve(name),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const { drawTerritory, outlinesOf, ownerAt, rounded, territoryOf, usualGap } = await import('../public/js/game/territory.js');

// ---- whose ground is whose ----
const place = (x, owner, weight = 1, y = 0) => ({ x, y, owner, weight }),
  frame = { x: -300, y: -300, width: 2700, height: 600 },
  at = (territory, x, y = 0) => ownerAt(territory, Math.floor((x + 300) / 10), Math.floor((y + 300) / 10));
const row = [place(0, 'A'), place(100, 'A'), place(300, 'B'), place(400, 'B'), place(2000, 'C'), place(2100, 'C')];
assert.equal(usualGap(row), 100);
assert.equal(usualGap([place(0, 'A')]), 1);
const land = territoryOf(row, frame, 10, 210);
assert.deepEqual([0, 180, 220, 400, 1000, 2050].map(x => at(land, x)), ['A', 'A', 'B', 'B', null, 'C']);
assert.equal(at(land, 0, 250), null);
const stronger = territoryOf([place(0, 'A', 2.5), place(400, 'B')], frame, 10, 300);
assert.equal(at(stronger, 220), 'A', 'a stronger place holds more than half of the way');

// ---- the outlines ----
assert.deepEqual(land.grounds.map((_, number) => outlinesOf(land, number).length), [1, 1, 1]);
const apart = territoryOf([place(0, 'A'), place(900, 'A')], frame, 10, 150);
assert.equal(outlinesOf(apart, 0).length, 2, 'two islands');
const ring = [0, 1, 2, 3, 4, 5].map(step => place(250 * Math.cos((step * Math.PI) / 3), 'A', 1, 250 * Math.sin((step * Math.PI) / 3))),
  around = territoryOf([...ring, place(0, 'B')], { x: -600, y: -600, width: 1200, height: 1200 }, 10, 220);
assert.equal(outlinesOf(around, 0).length, 2, 'ground around another has an outline inside too');
assert.equal(outlinesOf(around, 1).length, 1);
{
  // a border at an angle is a straight line that both sides share, and not a staircase
  const both = territoryOf([place(0, 'A'), place(300, 'B', 1, 300)], { x: -500, y: -500, width: 1400, height: 1400 }, 10, 400);
  for (const number of [0, 1]) {
    const shared = outlinesOf(both, number)
      .flat()
      .map(([x, y]) => [x * 10 - 500, y * 10 - 500])
      .filter(([x, y]) => Math.hypot(x, y) < 250 && Math.hypot(x - 300, y - 300) < 250);
    assert.ok(shared.length > 20);
    assert.ok(Math.max(...shared.map(([x, y]) => Math.abs(x + y - 300))) < 1);
  }
}
// a border cut off by the frame still closes
const cut = outlinesOf(territoryOf([place(0, 'A')], { x: 0, y: -50, width: 100, height: 100 }, 10, 400), 0);
assert.equal(cut.length, 1);
assert.ok(cut[0].every(([x, y]) => x >= -0.5 && x <= 10.5 && y >= -0.5 && y <= 10.5));
assert.equal(rounded(cut[0]).length, cut[0].length * 4);

// ---- the drawing ----
{
  const strokes = [],
    context = { moves: 0, save() {}, restore() {}, beginPath() {}, closePath() {}, moveTo() { this.moves++; }, lineTo() {}, clip: rule => strokes.push(rule), stroke() { strokes.push(this.strokeStyle); } };
  drawTerritory(context, apart, owner => (assert.equal(owner, 'A'), [1, 0.5, 0, 1]), 2, { line: 1, glow: 9, strength: 1 });
  assert.equal(context.moves, 2, 'each outline is a path of its own');
  assert.deepEqual([strokes.length, strokes[0], strokes.at(-1)], [11, 'evenodd', 'rgba(255,128,0,0.95)']);
}

// ---- only for a mod that asks, and only what the player knows ----
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { combinedRules, readMapRules } = await import('../public/js/game/battlerules.js'),
  { readModScripts } = await import('../public/js/game/gamemodes.js');
const rulesOf = xml => readModScripts(`<Mod_Scripts><Mod_Script Name="A">${xml}</Mod_Script></Mod_Scripts>`)[0].mapRules;
assert.deepEqual(rulesOf(''), []);
assert.deepEqual(readMapRules(null), []);
assert.deepEqual(rulesOf('<Battle_Rules><Territory_Borders /></Battle_Rules>'), [], 'it is no rule of battles');
const [rule] = rulesOf('<Map_Rules><Territory_Borders Setting="Borders" Reach="3" /></Map_Rules>');
assert.deepEqual(rule, { name: 'territoryBorders', value: { reach: 3 }, setting: 'Borders' });
assert.equal(combinedRules([{ rules: [rule], settings: { Borders: false } }]), null);
assert.deepEqual([undefined, '-5', '99', 'x'].map(reach => rulesOf(`<Map_Rules><Territory_Borders ${reach ? `Reach="${reach}"` : ''} /></Map_Rules>`)[0].value.reach), [2.1, 0.5, 10, 2.1]);

const { TerritoryBorders, knownPlaces } = await import('../public/js/game/territoryborders.js'),
  { loadCampaignData, startingGalaxy } = await import('../public/js/game/galaxy.js'),
  { intelligence, stepVisibility } = await import('../public/js/game/galacticfog.js');
const data = await loadCampaignData(),
  galaxy = startingGalaxy(data, data.campaigns.get(mod < 0 ? 'SANDBOX_EQUAL_FOOTING_EMPIRE' : process.argv[mod + 2]));
stepVisibility(galaxy, galaxy.active);
const planets = galaxy.planets.filter(planet => !planet.background),
  spot = ({ pos }) => ({ x: pos[0], y: pos[1] }),
  known = () => knownPlaces(galaxy, planets, spot);
const mine = planets.find(planet => planet.owner === galaxy.active),
  seen = planet => known().find(({ x, y }) => x === planet.pos[0] && y === planet.pos[1]);
assert.ok(known().length > 1);
assert.ok(known().every(({ owner }) => !db.faction(owner).bool('Is_Neutral')));
assert.equal(seen(mine).owner, db.faction(galaxy.active).name);
const facts = intelligence(galaxy, mine);
const { discovered, ownerKnown } = facts;
facts.ownerKnown = false;
facts.rememberedOwner = 'Rebel';
assert.equal(seen(mine).owner, 'Rebel', 'out of sight the last known owner counts');
facts.discovered = false;
assert.equal(seen(mine), undefined, 'an unexplored planet has no border');
Object.assign(facts, { discovered, ownerKnown });

// nothing is made without the rule
assert.equal(await TerritoryBorders.for({ galaxy }), null);

// how long the ground of this whole map takes, with every planet known
const all = planets.filter(planet => planet.owner && !db.faction(planet.owner)?.bool('Is_Neutral')).map(planet => ({ ...spot(planet), owner: planet.owner, weight: 1 })),
  reach = usualGap(all) * 2.1,
  xs = all.map(({ x }) => x),
  ys = all.map(({ y }) => y),
  size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + reach * 2.4;
let took = Infinity;
for (let run = 0; run < 5; run++) {
  const started = performance.now(),
    whole = territoryOf(all, { x: Math.min(...xs) - reach * 1.2, y: Math.min(...ys) - reach * 1.2, width: size, height: size }, size / 420, reach);
  whole.grounds.forEach((_, number) => outlinesOf(whole, number).map(loop => rounded(loop)));
  took = Math.min(took, performance.now() - started);
}
console.log(`territory borders ok (${all.length} planets of ${new Set(all.map(({ owner }) => owner)).size} factions in ${took.toFixed(1)} ms)`);
