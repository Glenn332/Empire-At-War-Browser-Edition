import assert from 'node:assert/strict';
import { ObjType, db } from '../public/js/gamedata.js';
import { Audio } from '../public/js/audio.js';

function soundEvent(name, fields) {
  const event = new ObjType('SFXEvent', name);
  for (const [key, value] of Object.entries(fields)) event.props.set(key.toLowerCase(), [String(value)]);
  db.sfx.set(name.toUpperCase(), event);
  return event;
}

class FakeParam {
  constructor(value = 1) {
    this.value = value;
  }
  cancelScheduledValues() {}
  setTargetAtTime(value) {
    this.value = value;
  }
  linearRampToValueAtTime(value) {
    this.value = value;
  }
}
class FakeNode {
  connect() {}
  disconnect() {}
}
class FakeSource extends FakeNode {
  constructor(context) {
    super();
    this.context = context;
    this.playbackRate = new FakeParam();
    this.onended = null;
  }
  start() {
    this.context.started.push(this);
  }
  stop() {}
  end() {
    this.onended?.();
  }
}
const param = () => new FakeParam(0);
const context = {
  currentTime: 0,
  started: [],
  panners: [],
  state: 'running',
  listener: { positionX: param(), positionY: param(), positionZ: param(), forwardX: param(), forwardY: param(), forwardZ: param(), upX: param(), upY: param(), upZ: param() },
  createBufferSource() {
    return new FakeSource(this);
  },
  createGain() {
    const node = new FakeNode();
    node.gain = new FakeParam();
    return node;
  },
  createStereoPanner() {
    const node = new FakeNode();
    node.pan = new FakeParam(0);
    return node;
  },
  createPanner() {
    const node = new FakeNode();
    node.positionX = param();
    node.positionY = param();
    node.positionZ = param();
    this.panners.push(node);
    return node;
  }
};

const audio = new Audio();
audio.ctx = context;
audio.master = new FakeNode();
audio.buffer = async () => ({ duration: 1, length: 44100, sampleRate: 44100, numberOfChannels: 1 });
audio.space3D = { sat: 1.5, roll: 2, pull: 60 };
const camera = { matrixWorld: { elements: [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, -800, 600, 1] } };
audio.listenFrom(camera);
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

soundEvent('Test_Fighter_Flyby', { Samples: 'Test_Flyby.wav', Is_3D: 'Yes', Max_Instances: 4, Volume_Saturation_Distance: 200, Min_Volume: 100, Max_Volume: 100 });
const fighter = { x: 100, y: 0, dead: false };
audio.playAt(null, 'Test_Fighter_Flyby', 110, 5, fighter);
await settle();
const panner = context.panners.at(-1);
assert.equal(panner.positionX.value, 110, 'the sound starts where it was played');
fighter.x = 500;
fighter.y = 300;
audio.listenFrom(camera);
assert.equal(panner.positionX.value, 510, 'the sound moves with the craft and keeps its offset');
assert.equal(panner.positionY.value, 305, 'on both axes');

audio.play('Test_Fighter_Flyby', 0, 0);
await settle();
const still = context.panners.at(-1);
fighter.x = 900;
audio.listenFrom(camera);
assert.equal(still.positionX.value, 0, 'a sound played without a source stays put');
assert.equal(panner.positionX.value, 910, 'while the followed one keeps moving');

fighter.dead = true;
fighter.x = 2000;
audio.listenFrom(camera);
assert.equal(panner.positionX.value, 910, 'a dead craft leaves its sound where it died');
assert.equal(audio.following.size, 0, 'and stops being followed');

soundEvent('Test_Engine_Loop', { Samples: 'Test_Engine.wav', Is_3D: 'Yes', Max_Instances: 4, Volume_Saturation_Distance: 400, Max_Volume: 100 });
const ship = { x: 0, y: 0, dead: false };
audio.setLoops([{ id: 7, event: 'Test_Engine_Loop', x: 0, y: 0, unit: ship }]);
await settle();
const loop = audio.loops.get(7);
assert.ok(loop.panner, 'the engine loop is placed');
ship.x = 250;
audio.listenFrom(camera);
assert.equal(loop.panner.positionX.value, 250, 'an engine loop follows its ship every frame, between loop refreshes');

audio.spatial = null;
audio.ear.placed = true;
const speakers = new Audio();
speakers.ctx = { ...context, createPanner: undefined };
speakers.master = new FakeNode();
speakers.buffer = audio.buffer;
speakers.space3D = audio.space3D;
speakers.listenFrom(camera);
const craft = { x: 0, y: 0, dead: false };
speakers.playFrom(craft, 'Test_Fighter_Flyby', 0, 0);
await settle();
const [flat] = [...speakers.following];
assert.ok(flat?.pan, 'without a panner node the sound uses the stereo pan');
craft.x = 1000;
speakers.listenFrom(camera);
assert.ok(flat.pan.pan.value > 0.5, 'and its pan swings toward the craft');

const human = { id: 0 };
audio.human = human;
audio.headphones = true;
soundEvent('Test_Unit_Move', { Samples: 'Test_Move.wav', Is_2D: 'Yes', Is_Unit_Response_VO: 'Yes', Localize: 'No', Max_Instances: 1, Min_Volume: 100, Max_Volume: 100, Overlap_Test: 'Unit_A' });
soundEvent('Test_Advisor', { Samples: 'Test_Advisor.wav', Is_2D: 'Yes', Is_HUD_VO: 'Yes', Is_Ambient_VO: 'Yes', Min_Volume: 100, Max_Volume: 100 });
const cruiser = { x: audio.ear.x, y: audio.ear.y, dead: false };
const before = context.panners.length;
audio.playFor(human, 'Test_Unit_Move', cruiser);
await settle();
assert.equal(context.panners.length, before + 1, 'a unit reply is placed at its ship');
const voicePanner = context.panners.at(-1);
const reply = [...audio.following].find(s => s.voice);
assert.ok(reply, 'and follows it');
assert.equal(voicePanner.rolloffFactor, 0, 'the panner only places it, the voice falloff sets its level');
const near = reply.gain.gain.value;
cruiser.x += 4000;
audio.listenFrom(camera);
assert.equal(voicePanner.positionX.value, cruiser.x, 'the reply moves with the ship');
const far = reply.gain.gain.value;
assert.ok(far < near * 0.6, 'and gets quieter as the ship flies away');
cruiser.x += 100000;
audio.listenFrom(camera);
assert.ok(reply.gain.gain.value >= near * 0.19, 'but a far ship stays audible');
assert.equal(audio.positional.has(reply), false, 'voices never take a battle sound slot');

const flatBefore = context.panners.length;
audio.playFor(human, 'Test_Advisor', cruiser);
await settle();
assert.equal(context.panners.length, flatBefore, 'advisor lines stay flat');
assert.equal(audio.playFor({ id: 1 }, 'Test_Unit_Move', cruiser), false, 'other players never speak to you');

audio.groups.clear();
audio.instances.clear();
audio.voiceUntil = 0;
const talker = { x: audio.ear.x + 3000, y: audio.ear.y, dead: false };
audio.playFor(human, 'Test_Unit_Move', talker);
await settle();
const talking = [...audio.following].find(s => s.voice && s.from === talker);
assert.ok(talking.gain.gain.value < talking.level * 0.6, 'a far reply starts quiet');
audio.setHeadphones(false);
assert.equal(talking.panner.panningModel, 'equalpower', 'switching to Speakers changes the panning of sounds already playing');
assert.equal(loop.panner.panningModel, 'equalpower', 'and of engine loops already running');
audio.listenFrom(camera);
assert.equal(talking.gain.gain.value, talking.level, 'a reply that is still speaking turns flat');
assert.equal(talking.panner.positionX.value, audio.ear.x, 'and sits on the listener');
audio.setHeadphones(true);
assert.equal(loop.panner.panningModel, 'HRTF', 'switching back restores head related panning');

soundEvent('Test_Spin_Away', { Samples: 'Test_Spin.wav', Is_3D: 'Yes', Max_Instances: 4, Volume_Saturation_Distance: 400, Min_Volume: 100, Max_Volume: 100 });
const doomed = { x: 0, y: 0, dead: false };
audio.playFrom(doomed, 'Test_Spin_Away', 0, 0);
await settle();
const spinning = context.panners.at(-1);
doomed.dead = true;
doomed.wreck = { x: 300, y: 40, gone: false };
audio.listenFrom(camera);
assert.equal(spinning.positionX.value, 300, 'a dying ship hands its sound to the wreck that spins away');
doomed.wreck.gone = true;
doomed.wreck.x = 900;
audio.listenFrom(camera);
assert.equal(spinning.positionX.value, 300, 'and the sound stays where the wreck blew up');

audio.headphones = false;
audio.groups.clear();
audio.instances.clear();
const speakersBefore = context.panners.length,
  followedBefore = audio.following.size;
assert.equal(audio.playFor(human, 'Test_Unit_Move', cruiser), true, 'with Speakers chosen the reply still plays');
await settle();
assert.equal(context.panners.length, speakersBefore, 'but flat as the original, without a panner');
assert.equal(audio.following.size, followedBefore, 'and without following the ship');
const flight = new Audio();
flight.ctx = context;
flight.master = audio.master;
flight.buffer = audio.buffer;
flight.space3D = audio.space3D;
flight.listenFrom(camera, { x: 0, y: 0, z: 3000 });
assert.equal(context.listener.positionZ.value, 3000);
soundEvent('Test_Laser', { Samples: 'Laser.wav', Is_3D: 'Yes', Max_Instances: 1, Priority: 4, Volume_Saturation_Distance: 300 });
soundEvent('Test_Battle', { Samples: 'Battle.wav', Is_3D: 'Yes', Max_Instances: 32, Priority: 2 });
for (let i = 0; i < 32; i++) flight.playHigh('Test_Battle', 1, 0, 3000);
await settle();
assert.equal(flight.positional.size, 32);
const started = context.started.length;
flight.playPilotShot('Test_Laser', { x: 8, y: 0, z: 3002 });
flight.playHigh('Test_Laser', 1, 0, 3000);
await settle();
assert.equal(context.started.length, started + 1, 'the pilot gets a voice in a busy battle');
assert.equal(context.panners.at(-1).positionZ.value, 3002, 'the pilot shot keeps its muzzle height and survives competing fire');
assert.equal(flight.positional.size, 32);
flight.listenFrom(camera);
assert.notEqual(context.listener.positionZ.value, 3000, 'leaving the craft restores the camera listener');
console.log('audio follow ok');

// In flight, sounds are heard at their own height, from the camera. High above the plane a pilot still hears their own
// guns, even with every place for that sound taken by guns far below.
{
  const high = { x: 0, y: 0, z: 6000, dead: false };
  const eye = { matrixWorld: { elements: [0, -1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 0, high.x - 80, high.y, high.z + 20, 1] } };
  const flight = new Audio();
  flight.ctx = context;
  flight.master = new FakeNode();
  flight.buffer = audio.buffer;
  flight.space3D = audio.space3D;
  soundEvent('Test_Blaster', { Samples: 'Test_Blaster.wav', Is_3D: 'Yes', Max_Instances: 2, Volume_Saturation_Distance: 400, Min_Volume: 100, Max_Volume: 100 });
  const gunsBelow = () => {
    for (const x of [300, 600]) flight.play('Test_Blaster', x, 0, undefined, 0);
  };
  flight.listenFrom(eye, null, true);
  assert.equal(flight.ear.z, high.z + 20, 'in flight the ear is at the camera');
  gunsBelow();
  flight.play('Test_Blaster', high.x, high.y, undefined, high.z);
  assert.ok([...flight.instances.get('Test_Blaster')].some(s => s.z === high.z), "the pilot's own guns take a place from guns far below");
  assert.equal(flight.hear(400, high.x, high.y, high.z).gain, 1, 'and are heard at full volume');
  assert.ok(flight.hear(400, 0, 0, 0).gain < 1, 'guns 6,000 below are quieter');
  await settle();
  assert.equal(context.panners.at(-1).positionZ.value, high.z, 'the sound is placed at its height');
  flight.playFrom(high, 'Test_Fighter_Flyby', high.x, high.y);
  await settle();
  const moving = context.panners.at(-1);
  high.z = 6500;
  flight.listenFrom(eye, null, true);
  assert.equal(moving.positionZ.value, 6500, 'and follows its craft up');
  // From above, a sound with no height of its own is heard on the plane; one given a height (upstream's playHigh) keeps it.
  flight.listenFrom(eye);
  assert.equal(flight.soundHeight(0, 0), 0, 'from above, sounds are heard on the plane');
  assert.equal(flight.soundHeight(0, 0, 6000), 6000, 'a sound given a height keeps it');
}
// The pilot's flight feel (sfflightfeel.js): fly-bys are timed from the closest pass, a big ship's engines sit at its
// stern and sound deeper the bigger it is, the warnings sound once as they are crossed, and the hyperspace tunnel's
// quiet always lifts.
{
  const { FlightFeel, closestPass, shipEngine } = await import('../public/js/game/sfflightfeel.js');
  // Head-on at 100 + 100 a second, 400 apart and 30 to the side: nearest in 2 s, 30 apart, closing at 200.
  const a = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, speed: 100 },
    b = { x: 400, y: 30, z: 0, heading: Math.PI, pitch: 0, speed: 100 };
  const pass = closestPass(a, b);
  assert(Math.abs(pass.t - 2) < 1e-9 && Math.abs(pass.gap - 30) < 1e-9 && Math.abs(pass.speed - 200) < 1e-9, 'head-on pass');
  assert(closestPass(a, { ...b, x: -400 }).t < 0, 'a craft already past is behind us (negative time)');
  assert.equal(closestPass(a, { ...a, y: 50 }).t, Infinity, 'flying in formation: no pass');
  // Climbing: pitch carries into the third axis.
  const up = closestPass({ x: 0, y: 0, z: 0, heading: 0, pitch: Math.PI / 2, speed: 100 }, { x: 0, y: 0, z: 300, heading: 0, pitch: 0, speed: 0 });
  assert(Math.abs(up.t - 3) < 1e-9 && up.gap < 1e-6, 'pitch is flown in 3D');

  const small = shipEngine({ x: 0, y: 0, z: 0, heading: 0, pitch: 0, hitA: 100 }),
    big = shipEngine({ x: 0, y: 0, z: 0, heading: 0, pitch: 0, hitA: 1500 });
  assert(small.x < 0 && big.x < small.x && Math.abs(big.y) < 1e-9, 'the engines are at the stern, further back on a longer hull');
  assert(big.rate < small.rate && big.volume > small.volume && big.reach > small.reach, 'a bigger ship sounds deeper, louder and further');
  for (const e of [small, big]) assert(e.rate >= 0.5 && e.rate <= 1.12 && e.volume >= 0.75 && e.volume <= 1.8 && e.reach >= 1 && e.reach <= 5, 'engine sound clamped');
  const turned = shipEngine({ x: 0, y: 0, z: 0, heading: Math.PI / 2, pitch: 0, hitA: 500 });
  assert(turned.y < 0 && Math.abs(turned.x) < 1e-9, 'the stern turns with the ship');

  const said = [];
  const fakeAudio = { sealed: false, ear: { x: 0, y: 0, z: 0 }, play: n => said.push(n), playFrom: () => {} };
  const feel = new FlightFeel(fakeAudio);
  const world = { time: 0, units: [], winner: null };
  const lead = { id: 7, x: 0, y: 0, z: 0, heading: 0, speed: 0, maxShield: 100, shield: 100, maxHealth: 100, health: 100, type: { str: () => '' } };
  const shakes = [];
  const chase = { addShake: k => shakes.push(k), rumble: 0 };
  const step = () => feel.update(world, lead, null, chase);
  step();
  assert.equal(said.length, 0, 'the first reading of a craft is no change');
  lead.shield = 0;
  step();
  assert.deepEqual(said, ['Unit_Shields_Go_Down'], 'shields down: one warning');
  assert(shakes.length === 1, 'and a jolt');
  step();
  lead.shield = 20;
  step();
  assert.equal(said.length, 1, 'shields at 20%: not up yet');
  lead.shield = 25;
  step();
  assert.equal(said.at(-1), 'Unit_Shields_Go_Back_Up', 'shields back at 25%: they are up');
  said.length = 0;
  lead.health = 31;
  step();
  assert.equal(said.length, 0, 'no alarm above 30% hull');
  lead.health = 30;
  step();
  lead.health = 20;
  step();
  assert.deepEqual(said, ['Structure_Orbital_LRS_Alarm'], 'one alarm passing 30%, none again until 15%');
  lead.health = 15;
  step();
  assert.equal(said.length, 2, 'a second alarm at 15%');
  lead.health = 35;
  step();
  lead.health = 10;
  step();
  assert.equal(said.length, 2, 'no new alarm until the hull is repaired past 40%');
  lead.health = 45;
  step();
  lead.health = 25;
  step();
  assert.equal(said.length, 3, 'repaired past 40%, the alarm sounds again');
  // A fresh craft (a respawn) starts its warnings from how it is.
  said.length = 0;
  feel.update(world, { ...lead, id: 8, shield: 0, health: 10 }, null, chase);
  assert.equal(said.length, 0, 'a new craft already hurt is no change');

  // Hyperspace: the battle is sealed out while the pilot rides the tunnel, and lifted on arrival, at the battle's
  // end, when the craft is lost or the view leaves it, and by stop().
  const rider = { ...lead, id: 9, hyper: {} };
  feel.update(world, rider, null, chase);
  assert.equal(fakeAudio.sealed, true, 'riding hyperspace: sealed');
  delete rider.hyper;
  feel.update(world, rider, null, chase);
  assert.equal(fakeAudio.sealed, false, 'out of hyperspace: unsealed');
  assert.equal(said.at(-1), 'Unit_Ship_Hyperspace_Enter', 'and the drop out is heard');
  for (const end of [
    () => (world.winner = {}),
    () => feel.update(world, null, null, chase),
    () => feel.stop()
  ]) {
    world.winner = null;
    rider.hyper = {};
    feel.update(world, rider, null, chase);
    assert.equal(fakeAudio.sealed, true);
    end();
    if (world.winner) feel.update(world, rider, null, chase);
    assert.equal(fakeAudio.sealed, false, 'the tunnel quiet always lifts');
    delete rider.hyper;
    feel.update(world, rider, null, chase);
  }
  world.winner = null;
  // Skimming a hull as the battle is left: the looping rush stops with it, and does not play on in the menu.
  let stops = 0;
  feel.rushSource = { stop: () => stops++ };
  feel.rushGain = { disconnect: () => stops++ };
  feel.stop();
  feel.stop();
  assert.deepEqual([stops, feel.rushGain], [2, null], 'the rush of a skim ends with the battle, once');
  // Audio.reset (leaving the battle mid-jump) lifts it too.
  const real = new Audio();
  real.sealed = true;
  real.reset();
  assert.equal(real.sealed, false, 'leaving the battle lifts the tunnel quiet');
}
console.log('flight feel: ok');
console.log('audio in flight: ok');
