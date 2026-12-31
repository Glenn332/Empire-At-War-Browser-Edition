// The weather a mode chooses for its battles over land (<Weathers>, battleweather.js): what the file says, which one a
// setting and the kind of land give, how far missiles, guns and pilots reach in it, and what scripts are told.
import assert from 'node:assert/strict';
import {
  gunReach,
  isInWeather,
  missileReach,
  underWeather,
  weatherOn,
  weathersFor,
  weatherState,
  wetnessAt,
  windAt
} from '../public/js/game/battleweather.js';
import { readGroundFile } from '../public/js/game/groundfiles.js';
import { canFight } from '../public/js/game/pilotsenses.js';

const read = text => readGroundFile(`<Grounds>${text}<Ground Map="A" /></Grounds>`).grounds[0].weathers;
assert.equal(read(''), undefined, 'as before without the tag');
const weathers = read(`<Weathers Setting="Sky">
  <Weather Value="1" Name="Clear" />
  <Weather Value="2" Name="Rain" Scenario="Rain_Constant" Lands="Temperate, Forest" Missile_Range="0.8" Gun_Reach="0.5" Sight="1400" />
  <Weather Value="3" Name="Snow" Scenario="Snow_Constant" Lands="Arctic" />
  <Weather Name="No_Value" />
</Weathers>`);
assert.equal(weathers.rows.length, 3);
const at = (value, land) => weatherOn(weathersFor(weathers, { Sky: value }), land);
assert.equal(weathersFor(weathers, { Sky: 0 }), null, 'a value without a row leaves the map its own');
assert.equal(weathersFor(undefined, { Sky: 2 }), null);
const clear = read('<Weathers Setting="Sky"><Weather Value="0" Name="Clear" /></Weathers>');
for (const none of [undefined, null, ''])
  assert.equal(weathersFor(clear, { Sky: none }), null, 'a setting without a value asks for nothing');
assert.equal(weathersFor(clear, { Sky: 0 })[0].name, 'Clear');
assert.deepEqual(
  [at(1, 'Arctic').name, at(2, 'Forest').name, at(2, 'Arctic').name, at(3, 'Temperate').name, at(2, 'Volcanic')],
  ['Clear', 'Rain', 'Snow', 'Rain', null],
  'one the land cannot have gives one it can'
);

const rain = {
    ...at(2, 'Forest'),
    phases: [
      { name: 'rain', strength: 1, seconds: 10, ease: 10 },
      { name: 'clear', strength: 0, seconds: 10, ease: 10 }
    ]
  },
  space = { time: 0 },
  wet = { time: 0, ground: { weather: rain } };
assert.deepEqual(
  [missileReach(space, 1000), missileReach({ ground: {} }, 1000), missileReach(wet, 1000), gunReach(wet, 1000)],
  [1000, 1000, 800, 500]
);
const craft = (world, x, team, isFighter = true) => ({ world, x, y: 0, z: 0, isFighter, player: { id: team, team } });
for (const [world, x, isFighter, hidden] of [
  [space, 9000, true, false],
  [wet, 1300, true, false],
  [wet, 1500, true, true],
  [wet, 9000, false, false]
])
  assert.equal(isInWeather(craft(world, 0, 0), craft(world, x, 1, isFighter)), hidden);
assert.equal(isInWeather(craft(wet, 0, 0), craft(wet, 1500, 1), 1.1), false, 'a target is kept a little longer');
assert.deepEqual(
  [1300, 1500].map(x => canFight(craft(wet, 0, 0), craft(wet, x, 1))),
  [true, false],
  'computer pilots see no farther either'
);
assert.equal(weatherState(space), undefined);
assert.deepEqual(
  [0, 15, 25].map(time => weatherState({ ...wet, time }).Level),
  [1, 0.5, 0]
);
assert.equal(weatherState(wet).Name, 'Rain');

// ---- its wind ----
const blown = attrs => read(`<Weathers Setting="Sky"><Weather Value="1" Name="A" ${attrs} /></Weathers>`).rows[0].wind;
assert.equal(blown('Gusts="1"'), null, 'no wind without a strength');
for (const wrong of ['', 'word', '-7', '1e9', '1e400', 'NaN', '-1e300'])
  for (const attrs of [
    `Wind="${wrong}"`,
    `Wind="1" Gusts="${wrong}"`,
    `Wind="1" Wind_From="${wrong}"`,
    `Wind="${wrong}" Gusts="${wrong}" Wind_From="${wrong}"`
  ])
    for (const seed of [0, 7, 4294967295])
      for (const time of [0, 100000]) {
        const { x, y, strength, blown: way } = windAt(blown(attrs), seed, time);
        assert.ok(Math.abs(Math.hypot(x, y) - 1) < 1e-9 && strength >= 0 && strength <= 2 && Number.isFinite(way), attrs);
      }
assert.deepEqual(
  [blown('Wind="9"'), blown('Wind="0.5" Gusts="0.4" Wind_From="90"')],
  [
    { strength: 2, gusts: 0, from: null },
    { strength: 0.5, gusts: 0.4, from: 90 }
  ]
);
const steady = windAt(blown('Wind="0.5" Wind_From="90"'), 7, 30),
  gusts = Array.from({ length: 600 }, (_, time) => windAt(blown('Wind="0.8" Gusts="0.5"'), 5000, time).strength);
assert.deepEqual(
  [Math.round(steady.x) + 0, steady.y, steady.strength, steady.blown],
  [0, -1, 0.5, 900],
  'it blows away from where it comes from'
);
assert.ok(
  Math.min(...gusts) < 0.45 && Math.min(...gusts) >= 0.4 && Math.max(...gusts) > 0.75 && Math.max(...gusts) <= 0.8,
  'it drops between its gusts'
);
assert.notEqual(windAt(blown('Wind="1"'), 5, 0).x, windAt(blown('Wind="1"'), 96, 0).x, 'chance gives it a way');
assert.equal(weatherState({ ground: { weather: { name: 'A', wind: blown('Wind="0.5"'), seed: 1 } }, time: 9 }).Wind, 0.5);

// ---- how wet the land is ----
const damp = attrs => read(`<Weathers Setting="Sky"><Weather Value="1" Name="A" ${attrs} /></Weathers>`).rows[0].wet,
  shower = [
    { name: 'clear', strength: 0, seconds: 100, ease: 10 },
    { name: 'rain', strength: 1, seconds: 50, ease: 10 }
  ],
  wetIn = time => wetnessAt({ wet: 0.8, phases: shower }, time);
assert.deepEqual([damp(''), damp('Wet="7"'), damp('Wet="0.4"')], [null, 1, 0.4]);
assert.equal(wetnessAt({}, 5), null, 'effects keep a value of their own without it');
assert.equal(wetnessAt({ wet: 0.4 }, 5), 0.4, 'puddles without rain');
assert.deepEqual([wetIn(50), wetIn(130)], [0, 0.8], 'the rain wets it');
assert.ok(wetIn(200) < 0.7 && wetIn(200) > 0.3 && wetIn(265) === 0, 'and it dries slowly');

// ---- the light under it ----
const light = value => ({ color: [value, value, value], specular: [1, 1, 1], dir: [0, 0, 1] }),
  fair = { fog: { color: [0.8, 0.8, 0.8], near: 5 }, lights: [light(1), light(0.4), light(0.2)] };
assert.deepEqual([at(3, 'Arctic').sun, at(3, 'Arctic').sky, at(3, 'Arctic').haze], [1, null, 1], 'only what the row says');
const same = underWeather(fair, at(3, 'Arctic'));
assert.deepEqual([same.lights, same.fog, same.cover], [fair.lights, fair.fog, undefined], 'and without it the map has its own');
const grey = read(
    '<Weathers Setting="Sky"><Weather Value="1" Name="A" Sky="0.4 0.5 0.6" Sun="0.5" Haze="0.4" /><Weather Value="2" Name="B" Sky="red" /></Weathers>'
  ).rows,
  under = underWeather(fair, grey[0]);
assert.deepEqual(
  under.lights.map(({ color }) => +color[0].toFixed(3)),
  [0.5, 0.475, 0.275],
  'the sun is dimmed, and a little of it comes from all around'
);
assert.deepEqual([under.cover.map(value => +value.toFixed(2)), under.hazeShare, under.fog.near], [[0.38, 0.48, 0.57], 0.4, 5]);
assert.deepEqual(under.fog.color, under.cover, 'the haze goes over into the sky');
assert.ok(Math.max(...underWeather({ ...fair, fog: { color: [0.1, 0.1, 0.1] } }, grey[0]).cover) < 0.3, 'dark at night');
assert.equal(grey[1].sky, null);
assert.equal(fair.lights[0].color[0], 1, 'the map itself is not touched');
// ---- what falls, in a wide view ----
{
  const { GroundWeather } = await import('../public/js/game/groundweather.js'),
    { PerspectiveCamera } = await import('three');
  const spawned = [],
    particles = { spawn: (name, frame) => (spawned.push(frame), { stop: () => spawned.splice(spawned.indexOf(frame), 1) }) },
    weather = new GroundWeather({ environment: null, particles }),
    camera = new PerspectiveCamera(50, 16 / 9),
    seen = () =>
      spawned.map(
        frame => (frame((weather.frame = {})), [weather.frame.dx, weather.frame.dy, weather.frame.dz].map(value => Math.round(value) + 0))
      );
  Object.assign(weather, { emitter: 'rain', isCube: true, now: { level: 1 } });
  weather.fall(camera);
  assert.deepEqual(seen(), [[0, 0, -1]], 'ahead of the eye, as ever');
  camera.aspect = 3440 / 1440;
  weather.fall(camera);
  weather.fall(camera);
  assert.deepEqual(
    seen(),
    [
      [0, 0, -1],
      [-1, 0, -1],
      [1, 0, -1]
    ],
    'and to both sides of it in a wide view, once each'
  );
  camera.aspect = 16 / 9;
  weather.fall(camera);
  assert.equal(spawned.length, 1, 'gone when the view is narrow again');
  Object.assign(weather, { isCube: false });
  camera.aspect = 3440 / 1440;
  weather.fall(camera);
  assert.equal(spawned.length, 1, 'what falls all about the eye already needs no more');
  weather.now = { level: 0 };
  weather.fall(camera);
  assert.equal(spawned.length, 0);
}
console.log('battle weather ok');
