// Cockpits in the light of the battle (<Lit>, <Light> in cockpitfiles.js): a mod's own compiled shader draws them, and the
// script of their lights sets what it reads and which meshes show.
import assert from 'node:assert/strict';
import { readCockpits } from '../public/js/game/cockpitfiles.js';
import { CockpitLight } from '../public/js/game/cockpitlight.js';
import { CockpitScreens } from '../public/js/game/cockpitscreens.js';
import { refreshModEffects } from '../public/js/d3d9/material.js';
import { loadFengari } from '../public/js/lua.js';

// A shader made for this test: float4 Lamps[3], of which it draws the last.
const TINY = Buffer.from(
  'AQn//hwBAAAAAAAAAwAAAAIAAABgAAAAbAAAAAAAAAAEAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAHAAAAdG9DbGlwAAAUAAAAV09STERWSUVXUFJPSkVDVElPTgADAAAAAQAAANAAAAAAAAAAAwAAAAQAAAABAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABgAAAExhbXBzAAAAAQAAABAAAAAEAAAAAAAAAAAAAAAAAAAAAgAAAA8AAAAEAAAAAA' +
    'AAAAAAAAAAAAAAAgAAAHAAAAACAAAAdAAAAAIAAAABAAAAAwAAAAMAAAAEAAAAIAAAAAAAAAAAAAAAhAAAAKAAAAAAAAAAAAAAABQBAAAAAAAAAQAAAAwB' +
    'AAAAAAAAAgAAAJIAAAAAAAAA4AAAANwAAACTAAAAAAAAAPgAAAD0AAAAAAAAAAIAAAAAAAAAAAAAAP////8BAAAAAAAAAMQAAAAAAv///v8rAENUQUIcAA' +
    'AAfwAAAAAC//8BAAAAHAAAAACBACB4AAAAMAAAAAIAAAADAAAAOAAAAEgAAABMYW1wcwCrqwEAAwABAAQAAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABwc18yXzAATWljcm9zb2Z0IChSKSBITFNMIFNoYWRlciBDb21waWxlciAxMC4xAKsBAAACAAgPgAIA5K' +
    'D//wAAAAAAAAAAAAD/////AAAAAAAAAAAUAQAAAAL+//7/LwBDVEFCHAAAAI8AAAAAAv7/AQAAABwAAAAAgQAgiAAAADAAAAACAAAABAAAADgAAABIAAAA' +
    'dG9DbGlwAKsDAAMABAAEAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAH' +
    'ZzXzJfMABNaWNyb3NvZnQgKFIpIEhMU0wgU2hhZGVyIENvbXBpbGVyIDEwLjEAqx8AAAIAAACAAAAPkAkAAAMAAAHAAADkkAAA5KAJAAADAAACwAAA5JAB' +
    'AOSgCQAAAwAABMAAAOSQAgDkoAkAAAMAAAjAAADkkAMA5KD//wAA',
  'base64'
);
const fengari = await loadFengari();
globalThis.location = { href: 'http://localhost/', pathname: '/', search: '', hash: '' };
globalThis.document = { createElement: () => ({ getContext: () => null }), baseURI: 'http://localhost/' };
const file = body => ({
  ok: true,
  status: 200,
  headers: new Headers(),
  arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length)
});
globalThis.fetch = async url =>
  /tiny\.fxo/i.test(String(url)) && !/base/.test(String(url))
    ? file(TINY)
    : {
        ok: false,
        status: 404,
        headers: new Headers(),
        arrayBuffer: async () => new ArrayBuffer(0),
        json: async () => null,
        text: async () => ''
      };

// ---- the file ----
const [plain, lit] = readCockpits(`<Cockpits><Cockpit Name="A"><Model>A.alo</Model></Cockpit>
  <Cockpit Name="B"><Model>B.alo</Model><Lit>Yes</Lit><Light Script="Cockpits\\Lights.lua" Rate="500" /></Cockpit></Cockpits>`).list;
assert.deepEqual([plain.lit, plain.light.script], [false, ''], 'as before without the tags');
assert.deepEqual([lit.lit, lit.light], [true, { script: 'COCKPITS/LIGHTS', rate: 60 }]);

// ---- a surface with a shader of the mod ----
const { loadEffectsOf, surfaceMaterials } = await import('../public/js/model.js');
const surface = { shader: 'tiny.fx', params: { Lamps: [0, 0, 0, 0, 0, 0, 0, 0, 0.5, 0, 0, 1] } };
await loadEffectsOf({ meshes: [{ subs: [{ material: surface }] }] });
const one = surfaceMaterials(surface, 'alD3dVertNU2'),
  two = surfaceMaterials(surface, 'alD3dVertNU2'),
  last = ({ materials: [material] }) => Array.from(material.uniforms.sw_pc.value.subarray(8, 12));
assert.ok(one.values, 'the effect was found and translated');
assert.notEqual(one.materials[0], two.materials[0], 'every surface has values of its own');
assert.deepEqual(last(one), [0.5, 0, 0, 1], 'at first as the model says');

// ---- the script of the lights ----
const light = new CockpitLight(),
  lamp = { visible: true };
light.values.push(one.values);
light.add('Lamp_On', [lamp]);
const sources = new Map([
  [
    'LIGHTS',
    'function Set_Light(Light) runs = (runs or 0) + 1 local all = {} for i = 1, 12 do all[i] = i / 16 end Light.Set_Value("Lamps", unpack(all)) Light.Set_Value("no name!", 1) Light.Set_Value(nil, 1) Light.Set_Value(7, 1) Light.Show_Mesh("lamp_on", false) reach = tostring(Battle) .. Light.Get_Cockpit() end'
  ]
]);
const screens = new CockpitScreens({}, new Set(['LIGHTS']), fengari, sources),
  cockpit = { name: 'B', screens: [], light: { script: 'LIGHTS', rate: 10 } };
screens.use(cockpit);
screens.useLight(cockpit, light);
screens.setLight(1000);
screens.setLight(1050);
refreshModEffects();
assert.deepEqual(last(one), [9 / 16, 10 / 16, 11 / 16, 12 / 16], 'the shader reads what the script set');
assert.deepEqual(last(two), [0.5, 0, 0, 1], 'and no other surface does');
assert.equal(lamp.visible, false);
assert.deepEqual(
  ['no name!', 'undefined', 'null', '7'].filter(name => name in one.values),
  [],
  'only a name is one'
);
const env = screens.scripts.running.get('LIGHTS');
assert.equal(
  screens.scripts.vm.run('assert(runs == 1 and reach == "nilB", tostring(runs) .. reach)', 'check', env),
  null,
  'as often as the file says, with nothing of the battle'
);
screens.close();
screens.setLight(9000);
screens.draw(9000);
assert.equal(screens.light, null);

// ---- the example of the guide ----
{
  const { SNIPPETS } = await import('../public/js/moddocsdata.js'),
    [cockpit] = readCockpits(SNIPPETS['cockpit-file'].code).list,
    shows = new Map(['LAMP_MISSILE', 'LAMP_HULL'].map(name => [name, { visible: null }])),
    lights = new CockpitLight(),
    name = cockpit.light.script;
  assert.equal(name, 'COCKPITS/LIGHTS');
  const values = {};
  lights.values.push(values);
  for (const [mesh, drawn] of shows) lights.add(mesh, [drawn]);
  const scripts = new CockpitScreens(
    {},
    new Set([name]),
    fengari,
    new Map([
      [
        name,
        `Flight = { Get_State = function() return { Missile_Warning = true, Hull = 0.2, Is_Ionized = false } end }\n${SNIPPETS['cockpit-light'].code}`
      ]
    ])
  );
  scripts.use(cockpit);
  scripts.useLight(cockpit, lights);
  scripts.setLight(1000);
  assert.deepEqual([shows.get('LAMP_MISSILE').visible, shows.get('LAMP_HULL').visible, values.Power], [true, true, [1]]);
}
// ---- the glare of the sun ----
const { Renderer } = await import('../public/js/game/render.js');
const isBlocked = cockpit => Renderer.prototype.sunBlocked.call({ cockpit }, { units: [] }, { position: { x: 0, y: 0, z: 0 } });
assert.equal(isBlocked(null), false);
assert.equal(isBlocked({ covers: () => false }), false, 'through the glass');
assert.equal(isBlocked({ covers: () => true }), true, 'a frame of the window hides it');
console.log('cockpit light ok');
