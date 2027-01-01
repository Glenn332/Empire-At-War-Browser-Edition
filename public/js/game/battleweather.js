// The weather a mode chooses for a battle over land: the <Weathers> of its file of Data/XML/Grounds. A setting of the mode
// says which, chance or the host decides it before the battle, and every page has the same one. It falls and is heard as a
// weather of the game (groundweather.js), covers the sky and dims the sun as far as its row says, and can make missiles,
// guns on the ground and pilots see less far. Its wind drives the clouds, and with how wet the land is reaches
// the shaders of a mod.
import { chanceWay, readClouds } from './battleclouds.js';
import { colorOf, numberIn, rowOf, words } from './effectrows.js';
import { weatherAt } from './groundtimes.js';
import { readHazeLayers } from './hazelayers.js';

const FARTHEST_SIGHT = 100000; // more than the length of any map

const share = text => numberIn(text, 1, 0.05, 4);
const between = (text, most, usual) => numberIn(text, usual, 0, most);

// { strength, gusts, from } of a <Weather> with a wind, or null. from: null for one that chance decides.
const windOf = attrs =>
  attrs.Wind === undefined
    ? null
    : {
        strength: between(attrs.Wind, 2, 0),
        gusts: between(attrs.Gusts, 1, 0),
        from: Number.isFinite(parseFloat(attrs.Wind_From)) ? parseFloat(attrs.Wind_From) : null
      };

// { setting, rows } of a <Weathers>, or null. A row: value, name, scenario, lands it can be on (none: all of them), missiles
// and guns (the share of their reach that is left), sight (how far craft are seen, 0: as far as ever), and how it looks: sun
// (the share of it that comes through), sky (the colour of its clouds and haze, or null), haze (how much nearer it is), wind, wet
// (how wet the land gets, 0 to 1, or null), clouds (battleclouds.js) and the layers of haze of its <Air> (hazelayers.js).
export function readWeathers(node) {
  const setting = (node?.attrs.Setting || '').trim();
  if (!setting) return null;
  return {
    setting,
    rows: node
      .all('Weather')
      .map(readWeather)
      .filter(({ value, name }) => Number.isFinite(value) && name)
  };
}

function readWeather(row) {
  const { attrs } = row,
    clouds = readClouds(row.child('Clouds')),
    air = row.child('Air');
  return {
    value: parseFloat(attrs.Value),
    name: (attrs.Name || '').trim(),
    scenario: (attrs.Scenario || '').trim().toUpperCase(),
    lands: words(attrs.Lands),
    missiles: share(attrs.Missile_Range),
    guns: share(attrs.Gun_Reach),
    sight: between(attrs.Sight, FARTHEST_SIGHT, 0),
    sun: share(attrs.Sun),
    sky: colorOf(attrs.Sky),
    haze: share(attrs.Haze),
    wind: windOf(attrs),
    wet: attrs.Wet === undefined ? null : between(attrs.Wet, 1, 0),
    ...(clouds && { clouds }),
    ...(air && { hazeLayers: readHazeLayers(air) })
  };
}

// The rows to choose from when a setting asks for a weather, the one it asks for first. Null when the map keeps its own.
export function weathersFor(weathers, settings) {
  const wished = rowOf(weathers, settings);
  return wished ? [wished, ...weathers.rows.filter(row => row !== wished && row.scenario)] : null;
}

// The first of them that this kind of land can have.
export const weatherOn = (rows, land) =>
  rows?.find(({ lands }) => !lands.length || lands.includes(String(land || '').toUpperCase())) || null;

const SCATTERED = 0.15; // of the light the clouds hold back, what each of the other two lights gets of it: shadows are faint

// The light, haze and sky of a map under this weather. What is dark at night stays so.
export function underWeather(environment, { sun, sky, haze, hazeLayers }) {
  const own = environment.fog?.color,
    day = own ? Math.min(1, 0.35 + 0.75 * Math.max(...own)) : 1,
    held = Math.max(0, 1 - sun) * SCATTERED,
    soft = (light, from) => (held ? { ...light, color: light.color.map((value, index) => value + from.color[index] * held) } : light),
    dimmed = (light, share) => ({
      ...light,
      color: light.color.map(value => value * share),
      specular: (light.specular || [1, 1, 1]).map(value => value * share)
    });
  return {
    ...environment,
    hazeShare: haze,
    ...(hazeLayers && { hazeLayers }),
    ...(environment.lights && {
      clearLights: environment.lights,
      lights: environment.lights.map((light, index) => (index ? soft(light, environment.lights[0]) : dimmed(light, sun)))
    }),
    ...(sky && { cover: sky.map(value => value * day), fog: { ...environment.fog, color: sky.map(value => value * day) } })
  };
}

// The way it blows, as an angle: where chance sends it when the weather does not say.
export const windWay = (wind, seed) => (wind?.from == null ? chanceWay(seed) : ((wind.from + 180) * Math.PI) / 180);

const WIND_SPEED = 60; // units a second at a strength of 1

// The wind at a time of the battle: where it blows, of length 1, how strong it is then, and how far it has blown. It swells up
// to its strength and drops between its gusts, the same for all players: only the clock and the seed of the battle change it.
export function windAt({ strength, gusts, from }, seed, time) {
  const way = windWay({ from }, seed),
    clock = time + (seed % 997),
    swell = 0.5 + 0.28 * Math.sin(clock * 0.43) + 0.22 * Math.sin(clock * 1.13 + 2 * Math.sin(clock * 0.17));
  return {
    x: Math.cos(way),
    y: Math.sin(way),
    strength: strength * (1 - gusts * (1 - swell)),
    blown: time * WIND_SPEED * strength * (1 - gusts / 2)
  };
}

const DRIES = 90, // seconds the land takes to dry once nothing falls any more
  LOOKS_BACK = 5;

// How wet the land is at a time of the battle, 0 to 1, or null when the weather does not say. It gets wet as the rain comes and
// dries slowly after it, the same for all players. A weather of which nothing falls is always as wet as it says.
export function wetnessAt({ wet, phases }, time) {
  if (wet == null || !phases?.length) return wet ?? null;
  let most = 0;
  for (let ago = 0; ago < DRIES && ago <= time; ago += LOOKS_BACK)
    most = Math.max(most, weatherAt(phases, time - ago).level * (1 - ago / DRIES));
  return wet * Math.min(1, most);
}

const of = world => world?.ground?.weather || null;

export const missileReach = (world, reach) => reach * (of(world)?.missiles ?? 1);
export const gunReach = (world, reach) => reach * (of(world)?.guns ?? 1);

// Whether the weather hides one craft from another. `slack`: a target it has already is kept a little longer.
export function isInWeather(craft, other, slack = 1) {
  const sight = of(craft.world)?.sight;
  return !!sight && !!other.isFighter && Math.hypot(craft.x - other.x, craft.y - other.y, (craft.z || 0) - (other.z || 0)) > sight * slack;
}

// What scripts are told of it: its name, how strong it is now, from 0 to 1, and its wind. Nothing without one.
export function weatherState(world) {
  const weather = of(world);
  if (!weather) return undefined;
  return {
    Name: weather.name,
    Level: weather.phases?.length ? weatherAt(weather.phases, world.time).level : 0,
    Wind: weather.wind ? windAt(weather.wind, weather.seed, world.time).strength : 0
  };
}
