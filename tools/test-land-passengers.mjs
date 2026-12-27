import assert from 'node:assert/strict';
import { fillHolders } from '../public/js/game/landauthority.js';

// What a second player's screen knows of a land battle: every soldier with the vehicle the host says it is in.
const makeSquad = name => {
  const squad = { name, selected: true, members: [] };
  for (let i = 0; i < 2; i++) squad.members.push({ squad, inside: null });
  return squad;
};
const transport = { holds: [], squad: { members: [] } };
const troopers = makeSquad('troopers');
const commandos = makeSquad('commandos');
const units = [transport, ...troopers.members, ...commandos.members];
const names = () => transport.holds.map(squad => squad.name);
const place = (squad, holder) => squad.members.forEach(member => (member.inside = holder));

troopers.members[0].inside = transport;
fillHolders(units);
assert.deepEqual(names(), ['troopers'], 'a squad shows as soon as its first soldier is in');

place(commandos, transport);
fillHolders(units);
assert.deepEqual(names(), ['troopers', 'commandos'], 'the next squad comes after it');
assert.equal(commandos.selected, false, 'a squad that is all inside is no longer selected');

troopers.members[1].inside = transport;
units.reverse();
fillHolders(units);
assert.deepEqual(names(), ['troopers', 'commandos'], 'and each keeps its place in the row');

place(troopers, null);
fillHolders(units);
assert.deepEqual(names(), ['commandos'], 'a squad ordered out is gone from the row');

for (const member of commandos.members) member.dead = true;
fillHolders(units);
assert.deepEqual(names(), [], 'and so is a squad that died inside');
console.log('passengers on a second player\'s screen: ok');
