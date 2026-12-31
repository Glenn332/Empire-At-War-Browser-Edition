// The skies a mode with <Skies> has its space battles fought under, in place of those of the maps, for games whose maps
// are mostly dark. Each map always has the same one, so all players of a multiplayer battle see it without asking the
// host. Only the picture changes, the lights stay those of the map. No mode shipped with the game has it.
import { db } from '../gamedata.js';
import { numberIn, words } from './effectrows.js';
import { isForThisGame } from './standinsounds.js';

const BRIGHTEST = 4;
const namesIn = text => (text || '').split(/[\s,|]+/).filter(Boolean);

export function readSkies(node) {
  if (!node) return null;
  const rows = node.all('Sky').filter(({ attrs }) => attrs.Type).map(({ attrs }) => {
    const brightness = parseFloat(attrs.Brightness);
    return { type: attrs.Type.trim(), brightness: brightness >= 0 ? Math.min(BRIGHTEST, brightness) : 1, markers: namesIn(attrs.Game) };
  });
  return rows.length ? rows : null;
}

// How the sky of a space battle is drawn (<Space_Sky>, spacesky.js): how many stars, how strong the finer nebula, and words in
// the names of sky models that are kept.
const MOST = 3;
export function readSpaceSky(node) {
  if (!node) return null;
  const amount = given => numberIn(given, 1, 0, MOST);
  return {
    stars: amount(node.attrs.Stars),
    depth: amount(node.attrs.Depth),
    keep: words(node.attrs.Keep)
  };
}

// A number that is the same for all players of a map.
export function skyNumber(map) {
  let number = 0;
  for (const letter of String(map.file || map.planet || '')) number = (Math.imul(number, 31) + letter.charCodeAt(0)) >>> 0;
  return number;
}

// Puts one of the skies in the place of the first of each environment. A map that has one of them already keeps its own.
export function changeSkies(map, rows) {
  const here = rows.filter(row => isForThisGame(row) && db.type(row.type)?.has('Space_Model_Name')),
    names = new Set(here.map(row => row.type.toUpperCase()));
  if (!here.length || map.ground) return;
  const { type, brightness } = here[skyNumber(map) % here.length],
    sky = db.type(type);
  const changed = environment => {
    const { skydomes } = environment;
    if (!skydomes?.length || skydomes.some(({ name }) => names.has(name.toUpperCase()))) return environment;
    return { ...environment, skydomes: [sky, ...skydomes.slice(1)], skyBrightness: { sky, brightness } };
  };
  const { environment, environments = [] } = map,
    at = environments.indexOf(environment);
  map.environments = environments.map(changed);
  if (environment) map.environment = map.environments[at] || changed(environment);
}

// One material of a sky, the sky's own copy. What shines in it, such as a sun, keeps its brightness.
export function dimSky(material, brightness) {
  if (material.userData.additive) return;
  for (const name of ['diffuse', 'emissive', 'specular']) material.uniforms[name]?.value?.multiplyScalar?.(brightness);
}
