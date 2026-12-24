// The weather of a battle over land: the map's own (WeatherScenarios.xml), the same on every page as it goes by the time
// of the battle: what falls about the eye, what is heard of it, its lightning, and how much nearer the haze comes.
import * as THREE from 'three';
import { lighting } from '../model.js';
import { loadParticles } from '../particles.js';
import { lightningState, stepLightning } from './weatherlightning.js';
import { weatherAt } from './groundtimes.js';

const CLEAR = { name: 'clear', level: 0, lightning: 0, fog: 0 };
const ahead = new THREE.Vector3();

export class GroundWeather {
  constructor({ environment, tables, particles, audio }) {
    const scenario = tables?.scenarios.get(String(environment?.weather || '').toUpperCase());
    this.phases = scenario?.phases.length ? scenario.phases : null;
    this.emitter = (this.phases && scenario.emitter) || '';
    this.sounds = tables?.weatherAudio;
    this.particles = particles;
    this.audio = audio;
    this.now = CLEAR;
    this.falling = null;
    this.lightning = lightningState();
    this.nextSound = null;
    this.loop = ''; // the sound event that goes on while it lasts
    if (this.emitter) Promise.resolve(loadParticles(this.emitter)).catch(() => {});
  }

  step(seconds, time, camera) {
    if (!this.phases) return;
    this.now = weatherAt(this.phases, time);
    this.fall(camera);
    this.hear(seconds);
    this.flash(seconds);
  }

  fall(camera) {
    const { level } = this.now;
    if (this.falling && (level <= 0.01 || this.falling.dead)) {
      this.falling.stop();
      this.falling = null;
    }
    if (!this.emitter || level <= 0.01 || this.falling) return;
    this.falling = this.particles.spawn(this.emitter, frame => {
      camera.getWorldDirection(ahead);
      Object.assign(frame, { x: camera.position.x, y: camera.position.y, z: camera.position.z, dx: ahead.x, dy: ahead.y, dz: ahead.z, energy: Math.min(1, this.now.level) });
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
      lighting.fillDir2.value.set(...light.dir);
      lighting.fillColor2.value.setRGB(light.strength, light.strength, light.strength);
    } else if (wasLit) lighting.fillColor2.value.setRGB(0, 0, 0);
  }

  dispose() {
    this.falling?.stop();
    lighting.fillColor2.value.setRGB(0, 0, 0);
  }
}
