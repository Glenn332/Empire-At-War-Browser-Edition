// The icons of the minimap as a list: painted in their order, turned about their middle, and the context straight again.
import assert from 'node:assert/strict';
import { RadarIconList, paintRadarIcons, radarIconThread } from '../public/js/game/radaricons.js';

assert.equal(radarIconThread(), null, 'without a page the icons are painted at once');

const painted = list => {
  let transform = [1, 0, 0, 1, 0, 0];
  const calls = [],
    context = {
      globalAlpha: 1,
      fillStyle: '',
      setTransform: (...next) => (transform = next),
      drawImage: (picture, ...place) => calls.push({ picture, place, transform, alpha: context.globalAlpha }),
      fillRect: (...place) => calls.push({ colour: context.fillStyle, place, transform, alpha: context.globalAlpha })
    };
  paintRadarIcons(context, list);
  assert.deepEqual(transform, [1, 0, 0, 1, 0, 0]);
  assert.equal(context.globalAlpha, 1);
  return calls;
};

const straight = [1, 0, 0, 1, 0, 0],
  list = new RadarIconList();
list.picture('ship', 50, 60, 4, 5, 0, 1);
list.picture('fighter', 10, 20, 3, 3, Math.PI / 2, 1);
list.picture('fighter', 11, 21, 3, 3, Math.PI / 2, 0.5);
list.square('rgb(1,2,3)', 7, 8, 2, 1);
list.square('rgb(4,5,6)', 9, 8, 2, 1);
list.picture('ship', 70, 80, 4, 5, 0, 1);
const turned = (x, y) => [Math.cos(Math.PI / 2), 1, -1, Math.cos(Math.PI / 2), x, y];
assert.deepEqual(painted(list), [
  { picture: 'ship', place: [46, 55, 8, 10], transform: straight, alpha: 1 },
  { picture: 'fighter', place: [-3, -3, 6, 6], transform: turned(10, 20), alpha: 1 },
  { picture: 'fighter', place: [-3, -3, 6, 6], transform: turned(11, 21), alpha: 0.5 },
  { colour: 'rgb(1,2,3)', place: [7, 8, 2, 2], transform: straight, alpha: 1 },
  { colour: 'rgb(4,5,6)', place: [9, 8, 2, 2], transform: straight, alpha: 1 },
  { picture: 'ship', place: [66, 75, 8, 10], transform: straight, alpha: 1 }
]);

// used again, and for more icons than it has room for at first
list.clear();
for (let i = 0; i < 1000; i++) list.picture(i % 2 ? 'a' : 'b', i, i, 1, 1, 0, 1);
const many = painted(list);
assert.equal(many.length, 1000);
assert.deepEqual(many[999], { picture: 'a', place: [998, 998, 2, 2], transform: straight, alpha: 1 });
assert.deepEqual(list.pictures, ['b', 'a']);
console.log('The icons of the minimap passed');
