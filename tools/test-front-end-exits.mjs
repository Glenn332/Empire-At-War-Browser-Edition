// The 3D main menu (startFrontEnd in main.js) gets its exits from mainMenu's `exits` object. A name it takes but is
// not handed is undefined there and throws when the menu starts, which drops the game to the plain lobby menu.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8');
const sig = src.match(/async function startFrontEnd\(mapFile, \{([^}]*)\}\)/);
assert.ok(sig, 'startFrontEnd signature found');
const takes = sig[1].split(',').map(s => s.trim()).filter(Boolean);
const ex = src.match(/const exits = \{([\s\S]*?)\n  \};/);
assert.ok(ex, 'exits object found');
const gives = [...ex[1].matchAll(/^\s{4}([a-zA-Z]+)\s*[,:]/gm)].map(m => m[1]);
for (const name of takes) assert.ok(gives.includes(name), `exits hands startFrontEnd "${name}"`);
assert.ok(takes.includes('academy'), 'the Starfighter Command menu reaches Flight Academy');
console.log('front-end exits ok:', takes.join(' '));
