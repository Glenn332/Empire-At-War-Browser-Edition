// Pen.Draw_Picture draws a mod picture file fitted into a box, returns true while loading or drawn, and false when missing.
import assert from 'node:assert/strict';
import { CockpitPen, setPictureLoader } from '../public/js/game/cockpitpen.js';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function makePen() {
  const drawn = [];
  const context = {
    drawImage(image, x, y, w, h) {
      drawn.push({ image, x, y, w, h });
    }
  };
  return { pen: new CockpitPen(context, 800, 600).functions(), drawn };
}

// ---- loading, drawing fitted into box, and caching ----
{
  const logo = { width: 200, height: 100 };
  let calls = 0;
  setPictureLoader(async name => {
    calls++;
    return name.toLowerCase() === 'my_logo.png' ? logo : null;
  });
  const { pen, drawn } = makePen();

  assert.equal(pen.Draw_Picture('My_Logo.png', 10, 20, 100, 100), true, 'returns true while loading');
  assert.equal(drawn.length, 0, 'does not draw before the file finishes loading');
  await flush();

  assert.equal(pen.Draw_Picture('My_Logo.png', 10, 20, 100, 100), true, 'returns true once loaded');
  assert.equal(drawn.length, 1, 'draws the picture once loaded');
  assert.deepEqual(drawn[0], { image: logo, x: 10, y: 45, w: 100, h: 50 }, 'fits aspect ratio centered in box');

  assert.equal(pen.Draw_Picture('MY_LOGO.PNG', 0, 0, 40, 40), true, 'reuses cached picture case-insensitively');
  assert.equal(calls, 1, 'loads each file only once');
}

// ---- missing files, errors and invalid paths ----
{
  let calls = 0;
  setPictureLoader(async name => {
    calls++;
    if (name === 'Broken.png') throw new Error('bad file');
    return null;
  });
  const { pen, drawn } = makePen();

  assert.equal(pen.Draw_Picture('Missing.png', 0, 0, 50, 50), true, 'starts loading an unknown file');
  await flush();
  assert.equal(pen.Draw_Picture('Missing.png', 0, 0, 50, 50), false, 'returns false when the file is missing');

  assert.equal(pen.Draw_Picture('Broken.png', 0, 0, 50, 50), true, 'starts loading a broken file');
  await flush();
  assert.equal(pen.Draw_Picture('Broken.png', 0, 0, 50, 50), false, 'returns false when loading fails');

  const before = calls;
  assert.equal(pen.Draw_Picture('', 0, 0, 50, 50), false, 'empty file name returns false');
  assert.equal(pen.Draw_Picture('../secret.png', 0, 0, 50, 50), false, 'path traversal returns false');
  assert.equal(calls, before, 'invalid names never invoke the loader');
  assert.equal(drawn.length, 0, 'nothing is drawn for missing or invalid files');
}

setPictureLoader();
console.log('pen-picture ok');
