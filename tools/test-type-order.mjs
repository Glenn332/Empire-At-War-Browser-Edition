// The definition an object keeps when a mod gives one name to several: the first one read, except that a variant whose
// file is read again (it has a variant whose parent came later) takes the values found under its name in that file.
import assert from 'node:assert/strict';
import { ObjType } from '../public/js/gamedata.js';
import { settleTypes } from '../public/js/typeorder.js';

const object = (tag, name, values = {}) => {
  const made = new ObjType(tag, name);
  for (const [key, value] of Object.entries(values)) made.props.set(key.toLowerCase(), [value]);
  return made;
};
const variant = (tag, name, parent, values = {}) => object(tag, name, { Variant_Of_Existing_Type: parent, ...values });

{
  // Republic at War: a planet, and in a later file a space prop with its name.
  const planet = object('Planet', 'Centerpoint_Station', { Galactic_Model_Name: 'W_centerpoint_station.alo' });
  const prop = object('SpaceProp', 'Centerpoint_station', { Space_Model_Name: 'W_centerpoint.alo' });
  const types = settleTypes([[planet], [prop]]);
  assert.equal(types.size, 1);
  assert.equal(types.get('CENTERPOINT_STATION'), planet, 'the first definition has the name');
}
{
  const parent = object('SpaceUnit', 'Parent');
  const first = variant('SpaceUnit', 'Ship', 'Parent', { Tactical_Health: '100' });
  const second = variant('SpaceUnit', 'Ship', 'Parent', { Tactical_Health: '200' });
  assert.equal(settleTypes([[parent], [first, second]]).get('SHIP'), first, 'a variant of a known parent keeps its first values');
  const late = settleTypes([[first, second], [parent]]).get('SHIP');
  assert.equal(late.str('Tactical_Health'), '200', 'a variant read again takes the last values of its file');
}
{
  // The file read again gives its values to a variant of an earlier file, which stays what it was made as.
  const parent = object('SpaceUnit', 'Parent');
  const first = variant('SpaceUnit', 'Ship', 'Parent', { Tactical_Health: '100' });
  const second = object('SpaceProp', 'Ship', { Tactical_Health: '300' });
  const early = variant('SpaceUnit', 'Early', 'Late');
  const late = object('SpaceUnit', 'Late');
  const ship = settleTypes([[parent, first], [second, early], [late]]).get('SHIP');
  assert.equal(ship.str('Tactical_Health'), '300');
  assert.equal(ship.tag, 'SpaceUnit');
  assert.equal(ship.str('Variant_Of_Existing_Type'), 'PARENT');
}
{
  // A variant without a parent, and two that are variants of each other, end the reading too.
  const lost = variant('SpaceUnit', 'Lost', 'Nowhere');
  const again = variant('SpaceUnit', 'Lost', 'Nowhere');
  const one = variant('SpaceUnit', 'One', 'Two'),
    two = variant('SpaceUnit', 'Two', 'One');
  const types = settleTypes([[lost, again, one, two]]);
  assert.equal(types.get('LOST'), lost);
  assert.equal(types.size, 3);
}
console.log('Type order: the first definition of a name is kept');
