// The gain and panner of a sound that has ended serve the next one, as new: a battle plays some fifty a second, and the browser deletes used-up
// nodes all at once.
import assert from 'node:assert/strict';
import { ObjType, db } from '../public/js/gamedata.js';
import { Audio } from '../public/js/audio.js';

const made = { gain: 0, panner: 0 };
class Param {
  constructor() {
    this.value = 1;
    this.planned = 0;
  }
  setTargetAtTime() {
    this.planned++;
  }
  setValueAtTime(value) {
    this.value = value;
  }
  cancelScheduledValues() {
    this.planned = 0;
  }
}
class Node {
  constructor(context) {
    this.context = context;
    this.to = null;
  }
  connect(node) {
    this.to = node;
  }
  disconnect() {
    this.to = null;
  }
}
const contextOf = () => ({
  currentTime: 0,
  state: 'running',
  started: [],
  createBufferSource() {
    const source = new Node(this);
    source.playbackRate = new Param();
    source.start = () => this.started.push(source);
    source.stop = () => {};
    return source;
  },
  createGain() {
    made.gain++;
    return Object.assign(new Node(this), { gain: new Param() });
  },
  createPanner() {
    made.panner++;
    return Object.assign(new Node(this), { positionX: new Param(), positionY: new Param(), positionZ: new Param() });
  }
});
const shot = new ObjType('SFXEvent', 'Test_Shot');
for (const [key, value] of Object.entries({
  Samples: 'shot.wav',
  Is_3D: 'Yes',
  Max_Instances: 100,
  Volume_Saturation_Distance: 700,
  Min_Volume: 100,
  Max_Volume: 100
}))
  shot.props.set(key.toLowerCase(), [String(value)]);
db.sfx.set('TEST_SHOT', shot);

const audio = new Audio();
audio.ctx = contextOf();
audio.master = new Node(audio.ctx);
audio.buffer = async () => ({ duration: 1 });
audio.headphones = false;
audio.space3D = { sat: 1, roll: 2, pull: 0 };
Object.assign(audio.ear, { placed: true, x: 0, y: 0, z: 0 });
const play = async (x, y = 0) => {
  audio.play('Test_Shot', x, y);
  await new Promise(resolve => setTimeout(resolve, 0));
  return audio.ctx.started.at(-1);
};

const first = await play(100),
  gain = first.to,
  panner = gain.to;
assert.equal(panner.to, audio.master);
const second = await play(200);
assert.notEqual(second.to, gain, 'two sounds at a time have their own');
gain.gain.setTargetAtTime(0.5, 0, 1);
first.onended();
assert.ok(!first.to && !gain.to && !panner.to, 'what has ended is let go of');

const third = await play(300);
assert.equal(third.to, gain);
assert.equal(gain.to, panner);
assert.equal(panner.to, audio.master);
assert.equal(panner.positionX.value, 300, 'where the new sound is');
assert.equal(gain.gain.planned, 0, 'and nothing left of what the old one was going to do');
assert.deepEqual(made, { gain: 2, panner: 2 });

// one that is cut off fades out first, and its nodes serve again once it is over
const [cut] = [...audio.positional].filter(({ source }) => source === second),
  faded = second.to;
audio.stopInstance(cut);
assert.equal(faded.gain.planned, 1);
assert.equal(audio.chains.length, 0);
second.onended();
assert.equal((await play(400)).to, faded);
assert.equal(faded.gain.planned, 0, 'as loud as the new one is');

for (let n = 0; n < 200; n++) (await play(n)).onended();
assert.equal(made.gain, 3, 'a hundred shots one after the other make no more');

// a panner for headphones glides from its last place, so a sound takes one that was heard from the same side
audio.headphones = true;
audio.chains.length = 0;
const right = await play(500),
  ear = right.to;
assert.equal(ear.to.panningModel, 'HRTF');
right.onended();
const left = await play(-500);
assert.notEqual(left.to, ear);
assert.equal((await play(600)).to, ear);
left.onended();
// the panner that has waited longest makes room, but its gain, which has no side, serves whatever comes
audio.chains.length = 0;
for (const at of [[500], [-500], [0, 500], [0, -500]]) {
  for (const { source } of [...audio.positional]) source.onended();
  const many = [];
  for (let n = 0; n < 30; n++) many.push(await play(...at));
  for (const source of many) source.onended();
}
assert.equal(audio.chains.length, 96);
assert.ok(audio.gains.length > 20);
const before = { ...made },
  behind = await play(500, 500);
assert.equal(behind.to.context, audio.ctx);
assert.deepEqual(made, { gain: before.gain, panner: before.panner + 1 });
behind.onended();
audio.headphones = false;
audio.chains.length = 0;

// nodes belong to the context they were made in, and one that ends after a change is not kept
const late = await play(700);
audio.ctx = contextOf();
late.onended();
assert.equal((await play(1)).to.context, audio.ctx);
assert.equal(audio.chains.length, 0);
console.log('audio node reuse: ok');
