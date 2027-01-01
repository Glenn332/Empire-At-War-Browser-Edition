// Art that is still coming when a battle is left stops there: the game that is left holds nothing any more (main.js forgetParts).
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8').replace(/\r/g, ''),
  from = source.indexOf('  async fetchArt('),
  body = source.slice(from, source.indexOf('\n  }\n', from) + 4);
assert(from > 0);

let frames = 0,
  leaveAt = 0,
  game = null;
const pictures = Array.from({ length: 4 }, () => ({ image: {} })),
  sent = [];
const leave = () => {
  for (const name of Object.keys(game)) if (game[name] && typeof game[name] === 'object') game[name] = null;
  game.ended = true;
};
const parts = {
  THREE: {
    Group: class {
      add() {}
      traverse() {}
    }
  },
  modelsForType: (type, factions, out) => out.add('A').add('B'),
  isTacticalSuperweapon: () => false,
  preloadModels: async () => {},
  getModelData: () => ({}),
  buildModel: () => ({ root: {} }),
  texturesReady: async () => pictures,
  requestAnimationFrame: go => (++frames === leaveAt && leave(), queueMicrotask(go))
};
const fetchArt = new Function(...Object.keys(parts), `return ({ ${body.trim()} }).fetchArt`)(...Object.values(parts));
const start = () => {
  frames = sent.length = 0;
  return (game = {
    renderer: { renderer: { initTexture: t => sent.push(t), compileAsync: async () => {} }, shotModels: { prepareSpace: async () => {} } },
    artSeen: new Set(),
    artNames: new Set(),
    warmColor: () => null,
    loadClips: async () => {},
    loadSuperweaponClips: async () => {}
  });
};

leaveAt = 0;
await fetchArt.call(start(), [{}], true);
assert.equal(sent.length, 4, 'all pictures go to the card');
const all = frames;
for (leaveAt = 1; leaveAt <= all; leaveAt++) await fetchArt.call(start(), [{}], true); // (none may throw)
leaveAt = 5; // (two models, two shapes, the first picture)
await fetchArt.call(start(), [{}], true);
assert.equal(sent.length, 1, 'nothing more goes to the card once the battle is left');
console.log('art of a battle that is left ok');
