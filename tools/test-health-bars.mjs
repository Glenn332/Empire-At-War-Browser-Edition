import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { parseXML } from '../public/js/xml.js';
import { squadronHealthArt, drawSquadronHealth } from '../public/js/game/grabicon.js';
import { openGame } from './megfs.mjs';
import { spaceBarWidth, landBarWidth, showsHealthBar } from '../public/js/game/healthbars.js';

const squadron = { isSquad: true };
for (const selected of [false, true]) {
  for (const hovered of [false, true]) {
    assert.equal(showsHealthBar(squadron, selected, hovered, true), true, 'visible squadron icon carries health');
    assert.equal(showsHealthBar(squadron, selected, hovered, false), false, 'no detached squadron bar');
    assert.equal(showsHealthBar({}, selected, hovered, true), selected || hovered, 'hero icon alone adds no bar');
    assert.equal(showsHealthBar({}, selected, hovered), selected || hovered, 'ordinary unit');
  }
}

// Plain ships keep the size-driven bar they always had.
for (const r of [0, 10, 40, 79, 80, 200, 260]) assert.equal(spaceBarWidth(r), Math.max(26, Math.min(120, r * 1.5)));
// A hero cruiser carries an icon, but its bar still follows the hull.
assert.equal(spaceBarWidth(90, 22), spaceBarWidth(90), 'a hero cruiser gets the same bar as a plain cruiser of that size');
assert.equal(spaceBarWidth(260, 22), 120);
assert.equal(spaceBarWidth(5, 40), 40, 'a small hero ship is never narrower than its icon bar');
// Squadrons stay with the icon-wide bar.
assert.equal(spaceBarWidth(260, 22, true), 22);
assert.equal(spaceBarWidth(60, 0, true), 90);

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)), []);
const components = parseXML(Buffer.from(archive.read('DATA\\XML\\COMMANDBARCOMPONENTS.XML')).toString());
const component = components.children.flatMap(root => root.children).find(child => child.attrs.Name?.toUpperCase() === 'ST_HEALTH_BAR');
const art = squadronHealthArt(component, name => ({ x: name, y: 0, w: 34, h: 2 }));
assert.deepEqual([art.offsetX, art.offsetY, art.scale, art.maximum], [0, -16, 0.8, 10]);

// At 125% HUD scale the base game textures draw at their original size.
function squadronLayers(fraction) {
  const layers = [];
  const context = {
    drawImage(atlas, texture, sourceY, sourceWidth, sourceHeight, x, y, width, height) {
      layers.push({ texture, x, y, width, height });
    }
  };
  drawSquadronHealth(context, null, art, 100, 120, 1.25, fraction);
  return layers;
}
const background = { texture: 'i_bar_control_wide.tga', x: 83, y: 119, width: 34, height: 2 };
assert.deepEqual(squadronLayers(0), [background]);
for (let level = 1; level <= 10; level++) {
  for (const fraction of [(level - 0.99) / 10, level / 10]) {
    const [base, overlay] = squadronLayers(fraction);
    assert.deepEqual(base, background);
    assert.equal(overlay.texture, `i_bar_health_small${level}.tga`);
    assert.equal(overlay.x, base.x);
    assert.equal(overlay.y, base.y);
    assert.equal(overlay.width, base.width * (level / 10));
    assert.equal(overlay.height, base.height);
  }
}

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

// Every hardpoint a space type lists must be registered, and a variant that names
// none of its own must still see the list of the type it is a variant of.
let heroes = 0;
for (const t of db.types.values()) {
  if (!t.str('Space_Model_Name')) continue;
  const names = t.list('HardPoints');
  for (const n of names) assert.ok(db.hardpoint(n), `${t.name}: hardpoint ${n} is registered`);
  if (t.parent && !t.props.has('hardpoints')) assert.deepEqual(names, t.parent.list('HardPoints'), `${t.name} inherits its hardpoints`);
  if (!(t.bool('Is_Named_Hero') || t.bool('Is_Generic_Hero') || t.bool('Show_Hero_Head'))) continue;
  if (!t.list('CategoryMask').some(c => /^(Corvette|Frigate|Capital)$/i.test(c))) continue;
  heroes++;
  assert.ok(names.length > 0, `${t.name} has hardpoints`);
}
assert.ok(heroes > 0, 'the data has hero cruisers');

// Land: the biggest walkers get the wide bar, everything else keeps its old one.
const unit = name => {
  const type = db.type(name);
  assert.ok(type, name);
  return { type, maxHealth: type.num('Tactical_Health', 0) };
};
const wall = unit('Empire_Wall');
assert.equal(showsHealthBar(wall, false, true), true);
assert.equal(showsHealthBar(wall, true, true), false);
assert.equal(showsHealthBar(wall, true, false), false);
assert.equal(landBarWidth(unit('AT_AT_Walker')), 70);
if (db.type('Veers_AT_AT_Walker')) assert.equal(landBarWidth(unit('Veers_AT_AT_Walker')), 70);
assert.equal(landBarWidth(unit('AT_ST_Walker')), 44);
assert.equal(landBarWidth(unit('Stormtrooper')), 22);
assert.equal(landBarWidth({ structure: {}, maxHealth: 10 }), 70);
assert.equal(landBarWidth({ maxHealth: 200 }), 44);
console.log('health bars ok');
