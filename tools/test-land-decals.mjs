import assert from 'node:assert/strict';
import * as THREE from 'three';
import { db, ObjType } from '../public/js/gamedata.js';
import { provideFile } from '../public/js/vfs.js';
import { Decals } from '../public/js/game/landdecals.js';
import { loadLandTables } from '../public/js/game/landtables.js';
import { families } from '../public/js/gpu/programs.js';
import { env } from '../public/js/gpu/env.js';
import { programSources } from '../public/js/model.js';

env.programSources = programSources;
globalThis.fetch = async () => new Response(null, { status: 404 });
provideFile('Data/XML/TerrainDecalFX.xml', `<TerrainDecals>
  <Decal Name="Red"><Render_Mode>DIFFUSE_ALPHA</Render_Mode><Intensity>0.6</Intensity>
    <Scale>12, 12</Scale><UV_Slot>0,2</UV_Slot><Fadeout_Time>40</Fadeout_Time></Decal>
  <Decal Name="Cyan"><Render_Mode>diffuse_alpha</Render_Mode><Intensity>0.55</Intensity>
    <UV_Slot>1,2</UV_Slot><Fadeout_Time>0</Fadeout_Time></Decal>
  <Decal Name="Glow"><Render_Mode>ADDITIVE</Render_Mode><Intensity>1</Intensity>
    <UV_Slot>2,2</UV_Slot><Slot_Scale>2</Slot_Scale><Fadeout_Time>4</Fadeout_Time></Decal>
  <Decal Name="Track"><Render_Mode>DECAL_BUMP_ALPHA</Render_Mode>
    <UV_Slot>0,0</UV_Slot><UV_Slot>1,0</UV_Slot></Decal>
</TerrainDecals>`);
const tables = await loadLandTables();
const world = { time: 0, terrain: { size: 2, heights: new Float32Array(4) }, tables };
db.constants = new ObjType('GameConstants', 'GameConstants');
const decals = new Decals(world, new THREE.Scene());
assert.deepEqual(tables.decals.get('TRACK').slots, [[0, 0], [1, 0]]);
decals.stamp('track', 8, 8);
assert.equal(decals.colors, null);
assert.equal(decals.look.getY(0), 1);
decals.stamp('red', 8, 8);
decals.stamp('cyan', 8, 8);
decals.stamp('glow', 8, 8);
const colors = decals.colors;
assert.equal(colors.mesh.count, 3);
assert.equal(colors.mesh.material.premultipliedAlpha, true);
assert.equal(colors.mesh.material.blending, THREE.NormalBlending);
assert.equal(colors.mesh.material.uniforms.sheet.value, decals.mesh.material.uniforms.sheet.value);
assert.deepEqual([...colors.uvRect.array.slice(0, 12)], [0, 0.75, 0.25, -0.25, 0.25, 0.75, 0.25, -0.25, 0.5, 1, 0.5, -0.5]);
assert.deepEqual([...colors.look.array.slice(0, 9)], [Math.fround(0.6), 1, 0, Math.fround(0.55), 1, 0, 1, 0, 1]);
const programFor = batch => families.find(program => program.match(batch.mesh.material, true));
assert.equal(programFor(decals).name, 'decals');
assert.equal(programFor(colors).name, 'coloredDecals');
assert.equal(programFor(colors).textures(colors.mesh.material).length, 1);
assert.deepEqual(programFor(colors).attributes(colors.mesh.material, true), programFor(decals).attributes(decals.mesh.material, true));
world.time = 10;
decals.update();
assert.equal(colors.look.getX(0), Math.fround(0.45));
assert.equal(colors.look.getX(1), Math.fround(0.55));
assert.equal(colors.look.getX(2), 0);
decals.dug(8, 8, 30);
assert.equal(colors.look.getX(0), 0);
assert.equal(decals.look.getX(0), 0);
db.constants.props.set('master_decal_slot_count', ['64']);
const larger = new Decals(world, new THREE.Scene());
larger.stamp('cyan', 8, 8);
assert.deepEqual([...larger.colors.uvRect.array.slice(0, 4)], [0.125, 0.375, 0.125, -0.125]);
console.log('Land decal modes, atlas slots, batching and fade passed');
