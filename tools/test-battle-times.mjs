// The time of day a mode chooses for its battles over land (<Times>, <Light>, <Lamps>, battletimes.js): what the file says,
// which light a setting gives, the weather over it, how bright the lamps are, and what scripts are told.
import assert from 'node:assert/strict';
import { environmentOf, lightFor, timeOfDay } from '../public/js/game/battletimes.js';
import { underWeather } from '../public/js/game/battleweather.js';
import { readGroundFile } from '../public/js/game/groundfiles.js';
import { setGroundLight } from '../public/js/game/groundlight.js';
import { readGroundLook } from '../public/js/game/groundlook.js';
import { groundObject } from '../public/js/game/groundscript.js';
import { lighting, resetLighting } from '../public/js/model.js';

// ---- the file ----
const TIMES =
    '<Times Setting="Hour"><Time Value="1" Name="Day" /><Time Value="2" Name="Dusk" /><Time Value="3" Name="Night" /><Time Name="No_Value" /></Times>',
  read = (lights, shared = TIMES) =>
    readGroundFile(`<Grounds>${shared}<Lamps Names="Windows Signs" /><Ground Map="A">${lights}</Ground></Grounds>`).grounds[0];
assert.deepEqual(Object.keys(read('')), ['map', 'name', 'isOffered', 'numbers'], 'a map without lights is as before');
assert.equal(read('<Light Time="Day" />', '').lights, undefined, 'and so is a file without times');
const { warn } = console,
  told = [];
console.warn = text => told.push(text);
const site = read(
  '<Light Time="Day" /><Light Time="Night" Environment="Late" Haze="1500 9000" Lamps="signs:0.5 Doors:3"><Depths From="0" To="-600" Shade="0.1 0.2 0.3" /></Light><Light />'
);
console.warn = warn;
assert.match(told.join(), /<Light> without a Time/);
assert.deepEqual(site.times, {
  setting: 'Hour',
  rows: [
    { value: 1, name: 'Day' },
    { value: 2, name: 'Dusk' },
    { value: 3, name: 'Night' }
  ]
});
assert.deepEqual(site.lights, [
  { time: 'Day', environment: 'Day', haze: null, lamps: [1, 1], lampNames: ['Windows', 'Signs'], depths: null, hazeLayers: null },
  {
    time: 'Night',
    environment: 'Late',
    haze: [1500, 9000],
    lamps: [1, 0.5],
    lampNames: ['Windows', 'Signs'],
    depths: { from: 0, to: -600, haze: null, shade: [0.1, 0.2, 0.3] },
    hazeLayers: null
  }
]);
assert.equal(read('<Light Time="Day" Haze="900 200" />').lights[0].haze, null, 'a haze that ends before it begins is none');
for (const odd of ['100 Infinity', '100 1e309', 'Infinity Infinity', '100', 'a b'])
  assert(
    (read(`<Light Time="Day" Haze="${odd}" />`).lights[0].haze || []).every(Number.isFinite),
    `no haze from "${odd}" that the drawing cannot count with`
  );

// ---- which one ----
const at = (hour, chance = 0) => lightFor(site, { Hour: hour }, () => chance)?.time;
assert.deepEqual([at(1), at(3)], ['Day', 'Night']);
assert.deepEqual([at(2, 0), at(2, 0.9)], ['Day', 'Night'], 'chance takes one the map has');
assert.equal(at(0), undefined, 'a value without a row leaves the map its own');
const zero = read('<Light Time="Day" />', '<Times Setting="Hour"><Time Value="0" Name="Day" /></Times>');
for (const none of [undefined, null, ''])
  assert.equal(
    lightFor(zero, { Hour: none }, () => 0),
    null,
    'a setting without a value asks for nothing, also when a row has the value 0'
  );
assert.equal(lightFor(zero, { Hour: 0 }, () => 0).time, 'Day');
assert.equal(
  lightFor({}, { Hour: 1 }, () => 0),
  null
);

// ---- its light ----
const light = value => ({ color: [value, value, value], specular: [1, 1, 1], dir: [0, 0, 1] }),
  setting = (name, value) => ({
    name,
    fog: { color: [value, value, value] },
    ambient: [0.1, 0.1, 0.1],
    lights: [light(value), light(0.4), light(0.2)]
  }),
  day = setting('Day', 0.9),
  late = setting('LATE', 0.2),
  land = { environments: [day, late], environment: day },
  night = environmentOf(land, site.lights[1]);
assert.deepEqual([night.name, night.haze, night.lamps], ['LATE', [1500, 9000], [1, 0.5]]);
told.length = 0;
console.warn = text => told.push(text);
assert.equal(environmentOf(land, { environment: 'Noon', haze: null, lamps: [] }).name, 'Day', 'a light the map lacks leaves its own');
console.warn = warn;
assert.match(told.join(), /no light called Noon/);
const wet = underWeather(night, { sun: 0.5, sky: null, haze: 0.4 });
assert.deepEqual([wet.lights[0].color[0], wet.haze, wet.lamps], [0.1, [1500, 9000], [1, 0.5]], 'the weather is laid over it');

const look = readGroundLook(null);
setGroundLight(night, look);
assert.deepEqual([lighting.fogRange.value.x, lighting.fogRange.value.y, lighting.lamps.value], [1500, 9000, [1, 0.5]]);
assert.deepEqual(
  [lighting.deepShade.value.x, lighting.deepShade.value.w, lighting.deepHaze.value.w],
  [0.1, 1, 0],
  'and its own shade far down'
);
setGroundLight(day, { ...look, depths: { from: 9, to: 0, haze: [1, 1, 1], shade: null } });
assert.deepEqual([lighting.deepShade.value.w, lighting.deepHaze.value.w], [0, 1], 'a light without one has that of the look');
setGroundLight(day, look);
assert.deepEqual([lighting.fogRange.value.x, lighting.lamps.value], [look.haze[0], null], 'a map that keeps its own has the usual haze');
setGroundLight(night, look);
resetLighting();
assert.equal(lighting.lamps.value, null);

// ---- scripts ----
const world = { ground: { light: site.lights[1] } };
assert.equal(timeOfDay(world), 'Night');
assert.equal(timeOfDay({ ground: {} }), undefined);
assert.equal(groundObject({ world, game: {}, absent: () => undefined }).Get_Time_Of_Day(), 'Night');

console.log('battle times ok');
