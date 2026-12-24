// How a battle over land looks and sounds, from the <Ground_Look> of its file in Data/XML/Grounds. groundview.js draws it.
// Everything has a value of its own, so a file without one looks as it should.
//
//   <Ground_Look Haze="2500, 19000" Sun="1.3" Dimmest="0.56" Water_Setting="Detailed_Water">
//     <Low_Flight Over="Dust" Event="..." Volume="0.75" />    a sound of flying low over: Dust, Snow, Water
//     <Shield Unit="..." Color="0, 0.62, 1" />                the building whose shield a dome looks like
//   </Ground_Look>
import { fetchText } from '../vfs.js';
import { parseXML } from '../xml.js';
import { file, number } from './effectrows.js';

export const LOW_FLIGHT_OVER = ['Dust', 'Snow', 'Water'];
const PLAIN = { haze: [2500, 19000], sun: 1.3, dimmest: 0.56, waterSetting: '', lowFlight: {}, shieldUnit: '', shieldColor: [0, 0.62, 1] };

const numbers = (text, count) => {
  const list = (text || '').split(/[\s,]+/).filter(Boolean).map(Number);
  return list.length === count && list.every(value => value >= 0) ? list : null;
};

export function readGroundLook(node) {
  const look = { ...PLAIN, lowFlight: {} };
  if (!node) return look;
  const haze = numbers(node.attrs.Haze, 2);
  if (haze && haze[1] > haze[0]) look.haze = haze;
  look.sun = number(node, 'Sun', PLAIN.sun);
  look.dimmest = number(node, 'Dimmest', PLAIN.dimmest);
  look.waterSetting = file(node, 'Water_Setting');
  for (const row of node.all('Low_Flight')) {
    const over = LOW_FLIGHT_OVER.find(kind => kind.toLowerCase() === file(row, 'Over').toLowerCase());
    if (over && file(row, 'Event')) look.lowFlight[over] = { event: file(row, 'Event'), volume: number(row, 'Volume', 0.75) };
  }
  const shield = node.child('Shield');
  if (shield) {
    look.shieldUnit = file(shield, 'Unit');
    look.shieldColor = numbers(shield.attrs.Color, 3) || PLAIN.shieldColor;
  }
  return look;
}

// The look in a file of Data/XML/Grounds.
export async function loadGroundLook(name) {
  const text = await fetchText(`DATA/XML/GROUNDS/${name.toUpperCase()}.XML`).catch(() => null);
  return readGroundLook(text ? parseXML(text).child('Grounds')?.child('Ground_Look') : null);
}
