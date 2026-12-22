import assert from 'node:assert/strict';
import { ConnectionQuality } from '../public/js/game/connectionquality.js';

const link = new ConnectionQuality(0);
link.sent(0);
link.echo(0, 100);
assert.equal(link.update(100, 50), 0);
link.sent(1000);
link.echo(1000, 1420);
assert.equal(link.update(1420, 0), 1);
link.sent(2000);
link.echo(2000, 2850);
assert.equal(link.update(2850, 0), 2);
link.sent(3000);
link.echo(3000, 3100);
assert.equal(link.update(3100, 0), 2, 'hold a warning briefly during recovery');
link.heard = 5500;
assert.equal(link.update(5500, 0), 0);
assert.equal(link.update(5500, 1800), 2, 'the display can fall behind despite low ping');
assert.equal(link.update(10500, 5000), 3);
link.heard = 10600;
assert.equal(link.update(10600, 0), 0, 'contact ends the reconnecting notice');

const lossy = new ConnectionQuality(0);
for (let index = 0; index < 3; index++) lossy.sent(index * 1000);
lossy.heard = 2200;
assert.equal(lossy.update(2200, 0), 1);
lossy.heard = 4100;
assert.equal(lossy.update(4100, 0), 2);
for (let index = 3; index < 14; index++) {
  lossy.sent(index * 1000);
  lossy.echo(index * 1000, index * 1000 + 80);
}
lossy.echo(2000, 13100);
assert.equal(lossy.delay, 80);
assert.equal(lossy.update(13100, 0), 0);
console.log('Connection delay, missed probes, interrupted updates and recovery passed');
