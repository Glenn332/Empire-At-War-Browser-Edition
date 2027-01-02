// How a battle over land looks and sounds, from the <Ground_Look> of its file in Data/XML/Grounds. groundview.js draws it.
// Everything has a value of its own, so a file without one looks as it should.
//
//   <Ground_Look Haze="2500, 19000" Sun="1.3" Dimmest="0.56" Water_Setting="Detailed_Water" Many_Props="Yes">
//     <Low_Flight Over="Dust" Event="..." Volume="0.75" />    a sound of flying low over: Dust, Snow, Water
//     <Air Haze="1" Streaks="1" />                         haze and streaks that a pilot flies through (groundair.js)
//       <Layer Height="120" Spread="95" ... />              in it: haze that lies at a height (hazelayers.js)
//       <Mist Thick="0.35" ... />                        and mist in hollows (hollowmist.js)
//     <Land_Sky Clouds="1" Glow="1" />                    a sky for eyes low over the land (landsky.js)
//     <Low_Dust Engines="Yes" />                         finer dust and spray under low craft (lowdust.js, enginewash.js)
//     <Depths From="0" To="-600" Haze="0.05 0.14 0.16" />  another haze and shade further down (grounddepths.js)
//     <Ground_Detail Close="1" Contrast="1.2" />         ground made to be flown over low (grounddetail.js)
//     <Sharper_Pictures Most="1024" />                   its pictures are larger (groundpictures.js)
//     <Plants Fuller="1" Sway="1" Bend="1" />              fuller trees and bushes that move (groundleaves.js, groundsway.js)
//     <Cliffs Relief="1" Ledges="0.6" />                 steep rock has relief (groundcliffs.js)
//     <Foot_Shade Strength="1" />                        the ground is darker at the foot of things (groundfoot.js)
//     <Shore Wet="1" Foam="1" />                         wet ground and foam along the water (groundshore.js)
//     <Craft_Light Shade="1" Least="0.3" />            how much shade the craft over it take (craftshade.js)
//     <Water_Weather Rain="1" Snow="1" Dust="1" />       what the weather does to water (waterweather.js)
//     <Shield Unit="..." Color="0, 0.62, 1" />                the building whose shield a dome looks like
//   </Ground_Look>
//
// A <Ground_Look> with `Lands` counts for those kinds of land, and one in a <Ground> for that map alone. What it does not
// say is as in the one before it.
import { fetchText } from '../vfs.js';
import { parseXML } from '../xml.js';
import { colorOf, file, hazeOf, isYes, number, words } from './effectrows.js';
import { readCliffs } from './groundcliffs.js';
import { readDepths } from './grounddepths.js';
import { readGroundDetail } from './grounddetail.js';
import { readFootShade } from './groundfoot.js';
import { readGroundLamps } from './groundlamps.js';
import { readPlants } from './groundleaves.js';
import { readSharperPictures } from './groundpictures.js';
import { readShore } from './groundshore.js';
import { readHazeLayers } from './hazelayers.js';
import { readMist } from './hollowmist.js';
import { readLandSky } from './landsky.js';
import { readWaterWeather } from './waterweather.js';

export const LOW_FLIGHT_OVER = ['Dust', 'Snow', 'Water'];
const MOST_AIR = 4; // times the usual thickness
const BRIGHTEST = 6; // sun of a map, and colour of a shield
const PLAIN = {
  haze: [2500, 19000],
  sun: 1.3,
  dimmest: 0.56,
  waterSetting: '',
  manyProps: false, // the solid things of each tile are drawn as one block (groundprops.js)
  lowFlight: {},
  air: null,
  hazeLayers: [],
  mist: null,
  lamps: null,
  lowDust: false,
  engineWash: false, // by what the engines are
  depths: null,
  cliffs: null,
  plants: null,
  footShade: null,
  shore: null,
  waterWeather: null,
  detail: null,
  sharper: null,
  sky: null,
  shieldUnit: '',
  shieldColor: [0, 0.62, 1]
};

export function readGroundLook(node) {
  const look = { ...PLAIN, lowFlight: {} };
  if (!node) return look;
  look.haze = hazeOf(node.attrs.Haze) || PLAIN.haze;
  look.sun = Math.min(BRIGHTEST, number(node, 'Sun', PLAIN.sun));
  look.dimmest = Math.min(1, number(node, 'Dimmest', PLAIN.dimmest));
  look.waterSetting = file(node, 'Water_Setting');
  look.manyProps = isYes(node.attrs.Many_Props);
  for (const row of node.all('Low_Flight')) {
    const over = LOW_FLIGHT_OVER.find(kind => kind.toLowerCase() === file(row, 'Over').toLowerCase());
    if (over && file(row, 'Event')) look.lowFlight[over] = { event: file(row, 'Event'), volume: Math.min(1, number(row, 'Volume', 0.75)) };
  }
  const air = node.child('Air');
  if (air) {
    look.hazeLayers = readHazeLayers(air);
    look.mist = readMist(air.child('Mist'));
    // (one with these has nothing else unless it says so)
    const usual = look.hazeLayers.length || look.mist ? 0 : 1,
      haze = Math.min(MOST_AIR, number(air, 'Haze', usual)),
      streaks = Math.min(MOST_AIR, number(air, 'Streaks', usual));
    if (haze || streaks) look.air = { haze, streaks };
  }
  look.sky = readLandSky(node.child('Land_Sky'));
  look.lamps = readGroundLamps(node);
  const lowDust = node.child('Low_Dust');
  look.lowDust = !!lowDust;
  look.engineWash = isYes(lowDust?.attrs.Engines);
  look.depths = readDepths(node.child('Depths'));
  look.detail = readGroundDetail(node.child('Ground_Detail'));
  look.sharper = readSharperPictures(node.child('Sharper_Pictures'));
  look.cliffs = readCliffs(node.child('Cliffs'));
  look.plants = readPlants(node.child('Plants'));
  look.footShade = readFootShade(node.child('Foot_Shade'));
  look.shore = readShore(node.child('Shore'));
  look.waterWeather = readWaterWeather(node.child('Water_Weather'));
  const craftLight = node.child('Craft_Light');
  if (craftLight)
    look.craftLight = { shade: Math.min(1, number(craftLight, 'Shade', 0.5)), least: Math.min(1, number(craftLight, 'Least', 0.3)) };
  const shield = node.child('Shield');
  if (shield) {
    look.shieldUnit = file(shield, 'Unit');
    look.shieldColor = colorOf(shield.attrs.Color, BRIGHTEST) || PLAIN.shieldColor;
  }
  return look;
}

const bare = map =>
  (map || '')
    .trim()
    .toUpperCase()
    .replace(/^.*[\\/]/, '')
    .replace(/\.TED$/, '');

// The rows of a file that count for a map of this kind of land, from the widest to its own.
function rowsFor(grounds, map, land) {
  const landsOf = row => words(row.attrs.Lands),
    rows = grounds.all('Ground_Look'),
    own = grounds.all('Ground').find(ground => bare(ground.attrs.Map) === bare(map));
  return [
    rows.find(row => !landsOf(row).length),
    rows.find(row => landsOf(row).includes((land || '').toUpperCase())),
    map && own?.child('Ground_Look')
  ].filter(Boolean);
}

// The look a file has for one map: map is its file, land its kind of land.
export function groundLookFor(grounds, { map = '', land = '' } = {}) {
  let rows = grounds ? rowsFor(grounds, map, land) : [];
  const alone = rows.findLastIndex(row => isYes(row.attrs.Alone));
  if (alone > 0) rows = rows.slice(alone);
  if (rows.length < 2) return readGroundLook(rows[0]);
  const nearest = [...rows].reverse();
  return readGroundLook({
    attrs: Object.assign({}, ...rows.map(row => row.attrs)),
    child: tag => nearest.map(row => row.child(tag)).find(Boolean),
    all: tag => rows.flatMap(row => row.all(tag))
  });
}

// The look in a file of Data/XML/Grounds, for a map.
export async function loadGroundLook(name, place) {
  const text = await fetchText(`DATA/XML/GROUNDS/${name.toUpperCase()}.XML`).catch(() => null);
  return groundLookFor(text && parseXML(text).child('Grounds'), place);
}
