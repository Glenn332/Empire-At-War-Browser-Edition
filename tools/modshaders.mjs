// Which of a mod's shaders the game draws with the mod's own translated effect (d3d9/material.js), and which keep our
// own programs, with the reason.
//
//   node tools/modshaders.mjs <mod folder> [<mod folder>...]
//
// An effect is the mod's own when the original game has no effect of that name, or when the mod's copy takes
// material values the original's does not, or needs a newer shader model. Rebuilt copies of the original shaders
// (most mods carry them) keep our programs.
import path from 'node:path';
import { openGame } from './megfs.mjs';
import { compileEffectBytes, effectInterface } from '../public/js/d3d9/material.js';

const game = process.env.SWR_GAME || path.resolve(import.meta.dirname, '../../Star Wars Empire at War');
const DETAIL = 3;
const original = openGame(game);
const SHADER = /^DATA.ART.SHADERS.*[.]FXO$/;
const fileName = key => key.split(String.fromCharCode(92)).pop().toLowerCase();

function ownEffect(mine, theirs) {
  if (!theirs) return 'new';
  if (Buffer.compare(Buffer.from(mine), Buffer.from(theirs)) === 0) return null;
  const modCopy = effectInterface(new Uint8Array(mine), DETAIL),
    originalCopy = effectInterface(new Uint8Array(theirs), DETAIL);
  if (modCopy.model > originalCopy.model) return 'shader model ' + modCopy.model;
  const added = [...modCopy.parameters].filter(name => !originalCopy.parameters.has(name));
  return added.length ? 'adds ' + added.slice(0, 4).join(', ') : null;
}

function translation(bytes, shader) {
  try {
    return compileEffectBytes(new Uint8Array(bytes), shader, DETAIL) ? 'translates (lit, unskinned model surfaces use it)' : 'our program (fixed function or several passes)';
  } catch (error) {
    return 'our program (' + error.message + ')';
  }
}

for (const mod of process.argv.slice(2)) {
  const withMod = openGame(game, [path.resolve(mod)]);
  console.log(mod);
  for (const key of [...withMod.index.keys()].filter(k => SHADER.test(k)).sort()) {
    const mine = withMod.read(key),
      theirs = original.index.has(key) ? original.read(key) : null;
    const why = ownEffect(mine, theirs);
    if (!why) continue;
    const shader = fileName(key).replace(/\.fxo$/, '.fx');
    console.log(`  ${shader.padEnd(36)} ${why.padEnd(40)} ${translation(mine, shader)}`);
  }
}
