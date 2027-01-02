// The <Foot_Shade> of a battle over land (groundfoot.js, groundfinish.js): off without the row, and then the shader of the
// ground is word for word what it was; darker at the foot of things and nowhere else; things put there later get theirs.
import assert from 'node:assert/strict';
import { FINISH_GLSL, FINISH_WGSL, finishValues } from '../public/js/game/groundfinish.js';
import { FootShade, footShadesOf } from '../public/js/game/groundfoot.js';
import { readGroundLook } from '../public/js/game/groundlook.js';
import { groundMaterial } from '../public/js/game/terrain.js';
import { families } from '../public/js/gpu/programs.js';
import { parseXML } from '../public/js/xml.js';

globalThis.fetch = async () => new Response(null, { status: 404 }); // there are no pictures

// ---- the row ----
const rowOf = text => readGroundLook(parseXML(`<Ground_Look>${text}</Ground_Look>`).child('Ground_Look')).footShade;
assert.equal(rowOf(''), null, 'off without the row');
assert.deepEqual(rowOf('<Foot_Shade />'), { strength: 1 }, 'the short row is enough');
assert.deepEqual(rowOf('<Foot_Shade Strength="9" />'), { strength: 2 }, 'kept in its limits');

// ---- the shade ----
const box = [-20, -20, 0, 20, 20, 40],
  rock = (x, y) => ({
    x,
    y,
    type: { name: 'My_Rock' },
    model: 'my_rock.alo',
    scale: 1,
    shape: { box },
    matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, 0, 1]
  }),
  ground = {
    halfX: 2000,
    halfY: 2000,
    version: 1,
    things: [
      rock(0, 0),
      { x: 500, y: 0, type: { name: 'My_Tree' }, model: 'my_tree.alo', scale: 1, shape: { box: [-20, -20, 0, 20, 20, 90] } }
    ]
  },
  foot = new FootShade(ground, { strength: 1 }),
  at = (x, y) => foot.dots[Math.floor((y / (2 * foot.reach) + 0.5) * 2048) * 2048 + Math.floor((x / (2 * foot.reach) + 0.5) * 2048)];
assert.ok(at(23, 0) < 200, `dark by the rock: ${at(23, 0)}`);
assert.ok(at(500, 0) < 160, `darkest at a trunk: ${at(500, 0)}`);
assert.equal(at(200, 200), 255, 'none away from things');
assert.equal(at(-900, 300), 255);
const later = turn => foot.follow(performance.now() + turn * 2000);
ground.things.push(rock(-900, 300));
foot.follow();
assert.equal(at(-877, 300), 255, 'nothing new before the ground says so');
ground.version++;
foot.follow();
assert.equal(at(-877, 300), 255, 'things put down one after another are gathered');
later(1);
assert.ok(at(-877, 300) < 200, 'what was put there later has it too');
const once = at(23, 0);
ground.version++;
later(2);
assert.equal(at(23, 0), once, 'and nothing has it twice');
const whole = foot.dots.slice(),
  smaller = foot.texture.mipmaps[3].data.slice();
ground.things.push(rock(30, 0));
ground.version++;
later(3);
assert.ok(at(50, 0) < 200 && foot.texture.mipmaps[3].data.some((value, i) => value !== smaller[i]));
ground.things.pop();
ground.version++;
later(4);
assert.deepEqual(foot.dots, whole, 'where a thing was taken off it is as if it had never stood there');
assert.deepEqual(foot.texture.mipmaps[3].data, smaller, 'from far off too');
const [grass] = footShadesOf({ ...rock(0, 0), type: { name: 'My_GroundCover' } });
assert.ok(!grass.isBox && grass.dark < 0.1 && grass.least > 200, 'grass has only a trace of it, and round');
assert.ok(footShadesOf({ ...rock(0, 0), type: { name: 'My_Hut' }, model: 'my_hut.alo' })[0].isBox, 'and a building has its corners');
assert.equal(footShadesOf({ ...rock(0, 0), shape: { box: [-900, -900, 0, 900, 900, 90] } }).length, 0, 'a piece of land has none');
const { mipmaps } = foot.texture;
assert.equal(mipmaps.length, 12, 'with all its smaller sizes');
assert.ok(mipmaps[4].data[64 * 128 + 64] < 250 && mipmaps[4].data[0] === 255, 'which show it too');

// ---- the shader ----
const layers = [{ texture: 'missing' }],
  plain = await groundMaterial({ layers }, [0], null, 1),
  finished = await groundMaterial({ layers }, [0], null, 1, null, finishValues({ foot })),
  { declared, read: relief, applied } = FINISH_GLSL;
assert.ok(
  finished.fragmentShader.includes(declared) && finished.fragmentShader.includes(relief) && finished.fragmentShader.includes(applied)
);
assert.equal(
  finished.fragmentShader
    .replace(`\n  ${declared}`, '')
    .replace(relief, '')
    .replace(applied, '')
    .replace('vec3 shade =', 'c *=')
    .replace('\n    c *= shade;', ''),
  plain.fragmentShader,
  'without the row the ground is drawn as before'
);
assert.ok(!plain.uniforms.finish && finished.uniforms.foot.value === foot.texture);

// ---- its twin for WebGPU ----
globalThis.GPUShaderStage ||= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
await import('../public/js/gpu/programs-ground.js');
const familyOf = material => families.find(family => ['terrain', 'finished terrain'].includes(family.name) && family.match(material)),
  textOf = material => familyOf(material).code(material, false).replaceAll('\r\n', '\n');
assert.equal(familyOf(plain).name, 'terrain');
assert.equal(familyOf(finished).name, 'finished terrain');
const { declared: declaredThere, applied: appliedThere, read } = FINISH_WGSL;
assert.equal(
  textOf(finished)
    .replace(', finish: vec4f, strata: vec4f, rocky: vec4f, lampAt: vec4f', '')
    .replace(`\n${declaredThere}`, '')
    .replace(`\n  ${read}`, '')
    .replace(appliedThere, '')
    .replace('let shade =', 'c *=')
    .replace('\n  c *= shade;', ''),
  textOf(plain),
  'and there too'
);
assert.notEqual(familyOf(finished).key(finished), familyOf(plain).key(plain));
assert.equal(familyOf(finished).textures(finished).at(-2), foot.texture);
assert.equal(familyOf(finished).block.size, familyOf(plain).block.size + 64);
console.log('ground foot ok');
