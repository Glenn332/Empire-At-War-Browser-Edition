// Of bones with the same name the first counts (model.js, posecache.js), a tab of the build bar without a picture for its
// selected state keeps the usual one (galactichud.js), and what an enemy builds on land stays unknown in the fog.
import assert from 'node:assert/strict';
import { buildModel } from '../public/js/model.js';
import { GalacticBar } from '../public/js/game/galactichud.js';
import { siteBarShown } from '../public/js/game/landgame.js';

const place = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
  bone = (name, parent) => ({ name, parent, matrix: place, visible: true }),
  bones = [bone('Root', -1), bone('B_Turret', 0), bone('MuzzleA_00', 1), bone('B_Turret', 0)],
  instance = buildModel({ bones, meshes: [], proxies: [] }, { headless: true });
assert.equal(instance.bone('b_turret'), instance.bones[1]);
assert.equal(instance.bone('MuzzleA_00').parent, instance.bone('B_Turret'), 'the turret that carries the gun');

const asked = tags => {
  const read = [],
    comp = { val: tag => (/_Texture/.test(tag) && read.push(tag), tags[tag] || ''), num: () => 1 };
  const bar = Object.assign(Object.create(GalacticBar.prototype), {
    game: { galaxy: null },
    tab: 'ground',
    tabHover: null,
    tabArt: { ground: {}, space: {} },
    comp: () => comp,
    shell: new Map()
  });
  bar.showTabArt();
  return read;
};
assert(!asked({ Icon_Texture_Name: 'tab.tga' }).slice(-3).includes('Mouse_Over_Texture_Name'));
assert(
  asked({ Icon_Texture_Name: 'tab.tga' }).filter(tag => tag === 'Icon_Texture_Name').length === 2,
  'both tabs show their usual picture'
);
assert(asked({ Icon_Texture_Name: 'tab.tga', Selected_Texture_Name: 'lit.tga' }).filter(tag => tag === 'Icon_Texture_Name').length === 1);

const world = { ally: (a, b) => a === b, viewFogged: x => x > 100 },
  site = (side, x) => ({ x, y: 0, building: { side } });
assert(siteBarShown(world, site(0, 500), 0), 'the own ones always');
assert(siteBarShown(world, site(1, 50), 0));
assert(!siteBarShown(world, site(1, 500), 0));
console.log('named bones, tab pictures and site bars ok');
process.exit(0);
