// The space and ground tabs of the galaxy map's build bar (galactichud.js) each show only the picture of their own state.
// The pictures of the base game show both tabs at once, so exactly one may be drawn.
import assert from 'node:assert/strict';
import { GalacticBar } from '../public/js/game/galactichud.js';

const SPACE = {
    Icon_Texture_Name: 'i_tab_space.tga',
    Mouse_Over_Texture_Name: 'i_tab_space_over.tga',
    Icon_Offset: '0 -26',
    Mouse_Over_Offset: '0 -26',
    Swap_Texture: 'True'
  },
  GROUND = {
    Icon_Texture_Name: 'i_tab_land.tga',
    Mouse_Over_Texture_Name: 'i_tab_planet_over.tga',
    Disabled_Texture_Name: 'i_tab_land_disabled.tga',
    Icon_Offset: '0 32',
    Mouse_Over_Offset: '0 32',
    Disabled_Offset: '0 32',
    Swap_Texture: 'True'
  };

globalThis.devicePixelRatio = 1;
function shown({ tab, hover = null, reachable = true, space = SPACE, ground = GROUND }) {
  const components = { b_space_tab: space, b_planet_tab: ground };
  const picture = () => ({ style: {} });
  const bar = Object.assign(Object.create(GalacticBar.prototype), {
    tab,
    tabHover: hover,
    tabArt: { space: picture(), ground: picture() },
    tabDisabled: kind => kind === 'ground' && !reachable,
    comp: name => ({ val: tag => components[name][tag] || '', num: (tag, fallback) => fallback }),
    shell: new Map([
      ['B_SPACE_TAB', { origin: { x: 282, y: 93 } }],
      ['B_PLANET_TAB', { origin: { x: 283, y: 35 } }]
    ]),
    picture: name => (name ? { url: name, rect: { w: 60, h: 116 } } : { url: '', rect: null })
  });
  bar.showTabArt();
  return Object.values(bar.tabArt)
    .filter(img => !img.hidden)
    .map(img => img.src + ' ' + img.style.bottom);
}

assert.deepEqual(shown({ tab: 'space' }), ['i_tab_land.tga 9px'], 'space open');
assert.deepEqual(shown({ tab: 'ground' }), ['i_tab_space.tga 9px'], 'ground open');
assert.deepEqual(shown({ tab: 'space', hover: 'ground' }), ['i_tab_planet_over.tga 9px'], 'pointing at the closed ground tab');
assert.deepEqual(shown({ tab: 'ground', hover: 'space' }), ['i_tab_space_over.tga 9px'], 'pointing at the closed space tab');
assert.deepEqual(shown({ tab: 'space', hover: 'space' }), ['i_tab_land.tga 9px'], 'pointing at the open tab');
assert.deepEqual(shown({ tab: 'space', reachable: false }), ['i_tab_land_disabled.tga 9px'], 'a planet without a ground');
assert.deepEqual(shown({ tab: 'space', hover: 'ground', reachable: false }), ['i_tab_land_disabled.tga 9px']);

// a mod or a faction's own command bar with a picture for the open tab: it stands at the button, Icon_Offset is not for it
const lit = { ...SPACE, Icon_Texture_Name: 'own_space.tga', Selected_Texture_Name: 'own_space_lit.tga' };
assert.deepEqual(shown({ tab: 'space', space: lit }), ['own_space_lit.tga 35px', 'i_tab_land.tga 9px']);
assert.deepEqual(shown({ tab: 'ground', space: lit }), ['own_space.tga 9px']);
assert.deepEqual(shown({ tab: 'space', ground: { ...GROUND, Swap_Texture: '' } }), [], 'other tabs are drawn as ordinary buttons');
console.log('galaxy map tabs ok');
process.exit(0);
