// What is heard of a craft or ship that is lost, beside the sound its type has for that, from <Unit_Death> of <Battle_Sounds>: what
// it flew into or came down on, and what it is built of. render.js tells it of every craft that goes, and of every one that
// falls burning when it is down. Only heard: the battle knows nothing of it.
import { db } from '../gamedata.js';
import { isPlant } from './groundthings.js';
import { lookStep } from './shooterbattle.js';
import { isForThisGame, nameTest } from './standinsounds.js';

const ROOM = 6; // units past its hull in which a craft that is lost has met something
const LANDS = new Set(['DUST', 'SNOW', 'GRASS', 'STONE']); // what `Ground` stands for in a row
const GROUND_NAMES = { grit: 'STONE' }; // those of grounddust.js that have another name in a row

const isKnown = name => db.sfx.has(name.toUpperCase());

export class DeathSounds {
  constructor(rows, audio) {
    this.audio = audio;
    this.rows = rows.filter(isForThisGame).map(row => ({ ...row, fits: row.types.length ? nameTest(row.types) : null }));
  }

  // The rows that are heard: the first that fits what it met, and the first of those for whatever it met.
  // (one without types is for fighters and bombers)
  rowsFor({ type, isFighter }, met) {
    const fits = this.rows.filter(row => (row.fits ? row.fits(type.name) : isFighter));
    return [fits.find(({ on }) => on.includes(met) || (on.includes('GROUND') && LANDS.has(met))), fits.find(({ on }) => !on.length)];
  }

  // A craft is lost at its place, on its way so fast. kindAt(x, y): what the ground is there, in a battle over land.
  lost(craft, way, kindAt) {
    if (!this.isNamed(craft)) return;
    const [onto, material] = this.rowsFor(craft, this.metBy(craft, craft, way, kindAt));
    this.play(onto, craft);
    this.play(material, craft);
  }

  // Whether any row is for it, before the way is looked at.
  isNamed({ type, isFighter }) {
    return this.rows.some(row => (row.fits ? row.fits(type.name) : isFighter));
  }

  // One that fell is down at another place.
  down(craft, place, way, kindAt) {
    this.play(this.rowsFor(craft, this.metBy(craft, place, way, kindAt))[0], place);
  }

  play(row, { x, y, z = 0 }) {
    const name = row?.events.find(isKnown);
    if (!name) return;
    this.audio.boostNext = row.volume;
    this.audio.play(name, x, y, undefined, z);
  }

  // What is right before, round or under it, as a row has it in `On`.
  metBy(craft, { x, y, z = 0 }, way, kindAt) {
    const { world } = craft,
      { ground } = world,
      reach = (craft.hitRadius || 0) + ROOM,
      fast = Math.hypot(way.x, way.y, way.z) || 1,
      along = [(way.x / fast) * reach, (way.y / fast) * reach, (way.z / fast) * reach],
      lines = [[x - along[0], y - along[1], z - along[2], x + along[0], y + along[1], z + along[2]]];
    // (one that met something slides along it before it goes)
    for (const side of [-reach, reach]) lines.push([x, y, z, x + side, y, z], [x, y, z, x, y + side, z], [x, y, z, x, y, z + side]);
    const isMet = share => lines.some(line => share(...line) >= 0);
    for (const other of world.units) {
      if (other === craft || other.isFighter || other.isSquad || other.dead || other.hyper || (!other.coll && !other.lookBox)) continue;
      const far = reach * 2 + Math.max(other.hitRadius || 0, other.collR || 0, other.visualRadius || 0);
      if (Math.hypot(other.x - x, other.y - y, (other.z || 0) - z) > far) continue;
      const isHit = isMet((...line) => (other.coll ? world.meshStep(other, ...line, true) : lookStep(world, other, ...line)));
      if (isHit) return ground ? 'BUILDING' : other.player?.id >= 0 ? 'SHIP' : 'ROCK';
    }
    if (!ground) return 'AIR';
    const isStanding = isLeftOut => isMet((...line) => ground.standing.hit(...line, null, false, isLeftOut));
    if (isStanding(thing => !thing.unit)) return 'BUILDING';
    if (isStanding(thing => isPlant(thing.type?.name || ''))) return 'THING';
    if (isStanding(null)) return 'PLANT';
    if (z - ground.surfaceAt(x, y) < reach || isMet((...line) => ground.hitGround(...line))) {
      const kind = kindAt?.(x, y) || 'dust';
      return GROUND_NAMES[kind] || kind.toUpperCase();
    }
    return isMet((...line) => ground.hitDome(...line)) ? 'SHIELD' : 'AIR';
  }
}
