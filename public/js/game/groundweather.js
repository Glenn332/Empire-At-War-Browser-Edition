// The weather of a battle over land: the map's own (WeatherScenarios.xml), the same on every page as it goes by the time
// of the battle: what falls about the eye, what is heard of it, its lightning, and how much nearer the haze comes.
import * as THREE from 'three';
import { lighting } from '../model.js';
import { loadParticles } from '../particles.js';
import { lightningState, stepLightning } from './weatherlightning.js';
import { weatherAt } from './groundtimes.js';
import { fallingKind } from './waterweather.js';

const CLEAR = { name: 'clear', level: 0, lightning: 0, fog: 0 };
const ahead = new THREE.Vector3(),
  right = new THREE.Vector3();
// What falls fills a cube ahead of the eye, about as wide as it is far off. A view wider than this sees past its sides,
// so there the same falls in a cube to the left and to the right of it too.
const WIDE_VIEW = 1.8;
const SIDES = [0, -1, 1];

export class GroundWeather {
  constructor({ environment, tables, particles, audio, flashes = () => 1 }) {
    const scenario = tables?.scenarios.get(String(environment?.weather || '').toUpperCase());
    this.phases = scenario?.phases.length ? scenario.phases : null;
    this.kind = fallingKind(this.phases); // rain, snow or dust
    this.emitter = (this.phases && scenario.emitter) || '';
    this.sounds = tables?.weatherAudio;
    this.particles = particles;
    this.audio = audio;
    this.flashes = flashes;
    this.now = CLEAR;
    this.falling = new Map(); // by the side it falls on
    this.isCube = false;
    this.lightning = lightningState();
    this.nextSound = null;
    this.loop = ''; // the sound event that goes on while it lasts
    if (this.emitter)
      Promise.resolve(loadParticles(this.emitter))
        .then(found => (this.isCube = !!found?.emitters.every(({ weather }) => weather)))
        .catch(() => {});
  }

  step(seconds, time, camera) {
    if (!this.phases) return;
    this.now = weatherAt(this.phases, time);
    this.fall(camera);
    this.hear(seconds);
    this.flash(seconds);
  }

  fall(camera) {
    const isFalling = !!this.emitter && this.now.level > 0.01,
      isWide = this.isCube && camera.aspect > WIDE_VIEW;
    for (const side of SIDES) {
      const isWanted = isFalling && (!side || isWide),
        fallen = this.falling.get(side);
      if (fallen && (!isWanted || fallen.dead)) {
        fallen.stop();
        this.falling.delete(side);
      }
      if (!isWanted || this.falling.has(side)) continue;
      const falling = this.particles.spawn(this.emitter, frame => this.place(frame, camera, side));
      if (falling) this.falling.set(side, falling);
    }
  }

  place(frame, camera, side) {
    camera.getWorldDirection(ahead);
    if (side) ahead.addScaledVector(right.setFromMatrixColumn(camera.matrixWorld, 0), side);
    Object.assign(frame, {
      x: camera.position.x,
      y: camera.position.y,
      z: camera.position.z,
      dx: ahead.x,
      dy: ahead.y,
      dz: ahead.z,
      energy: Math.min(1, this.now.level)
    });
  }

  // The sound of a list for the weather there is, the one for the strongest it has reached.
  soundOf(list = []) {
    return list.filter(sound => sound.weather === this.now.name && this.now.level >= sound.from).sort((one, other) => other.from - one.from)[0];
  }

  hear(seconds) {
    this.loop = this.soundOf(this.sounds?.loops)?.event || '';
    const once = this.soundOf(this.sounds?.now);
    if (!once || seconds <= 0) return;
    const wait = () => once.lo + Math.random() * (once.hi - once.lo);
    this.nextSound = (this.nextSound ?? wait()) - seconds;
    if (this.nextSound > 0) return;
    this.audio?.play(once.event);
    this.nextSound = wait();
  }

  flash(seconds) {
    const wasLit = !!this.lightning.light,
      light = stepLightning(this.lightning, this.now.lightning, seconds);
    if (light) {
      const strength = light.strength * this.flashes();
      lighting.fillDir2.value.set(...light.dir);
      lighting.fillColor2.value.setRGB(strength, strength, strength);
    } else if (wasLit) lighting.fillColor2.value.setRGB(0, 0, 0);
  }

  dispose() {
    for (const falling of this.falling.values()) falling.stop();
    lighting.fillColor2.value.setRGB(0, 0, 0);
  }
}
