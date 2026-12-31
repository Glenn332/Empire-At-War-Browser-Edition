// A model's STEALTH meshes are what a cloaked ship wears: they start hidden, and the drawing knows them, to show them while it is cloaked.
import assert from 'node:assert/strict';
import { Unit } from '../public/js/game/sim.js';
import { intact } from '../public/js/game/shipdisplay.js';

const model = () => ({
  meshByName: new Map(['HULL', 'STEALTH', 'STEALTH#2', 'STEALTH_WING'].map(name => [name, { visible: true, userData: {}, children: [] }]))
});
const shown = ({ meshByName }) => [...meshByName].filter(([, mesh]) => mesh.visible).map(([name]) => name);

const ship = { model: model(), engineMeshes: [], stealthMeshes: [] };
Unit.prototype.sortModelMeshes.call(ship);
assert.deepEqual(shown(ship.model), ['HULL', 'STEALTH_WING']);
assert.deepEqual(ship.stealthMeshes, [ship.model.meshByName.get('STEALTH'), ship.model.meshByName.get('STEALTH#2')]);
assert.deepEqual(shown(intact(model())), ['HULL', 'STEALTH_WING'], 'a ship on display wears none');
console.log('stealth meshes ok');
