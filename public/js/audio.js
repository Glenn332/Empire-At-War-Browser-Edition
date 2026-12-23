import { diag } from './diag.js';
import { playableWave } from './wavadpcm.js';
import { MusicTrack, playsMusicInContext } from './musictrack.js';
import { db } from './gamedata.js';
import { fetchBinary, fetchText, mediaUrl } from './vfs.js';
import { SpeechPlayer } from './speech.js';
import { activeLanguage } from './language.js';
import { localizedAudioFile } from './localizedmedia.js';

const POSITIONAL_VOICES = 32;
const FLAT_VOICES = 24;
const STOLEN_FADE_SECONDS = 0.03;
const MAX_HEARING_DISTANCE = 15000;
const HEADPHONES_KEY = 'swr-audio-headphones';
const VOICE_SATURATION = 1000;
const VOICE_FLOOR = 0.2;

const storedHeadphones = () => {
  try {
    return localStorage.getItem(HEADPHONES_KEY) !== '0';
  } catch {
    return true;
  }
};

const release = el => {
  if (el.webAudio) return el.release();
  el.onended = el.onerror = null;
  el.pause();
  el.removeAttribute('src');
  el.node?.disconnect();
  if (el.blobUrl) URL.revokeObjectURL(el.blobUrl);
  el.blobUrl = null;
};

// How loud the music is under a voice line in a Starfighter battle.
const DUCK_MUSIC = 0.55;
export class Audio {
  constructor() {
    this.ctx = null;
    this.waitingContext = null;
    this.fadingOut = new Set();
    this.buffers = new Map();
    this.instances = new Map();
    this.positional = new Set();
    this.listener = { x: 0, y: 0, dist: 1500 };
    this.falloff = 1;
    this.forceNext = false;
    this.boostNext = 0;
    this.followNext = null;
    this.noFile = new Set();
    this.standIn = null; // (name) => the event to play for it, in a Starfighter battle (sfvoice.js sfSound)
    this.following = new Set();
    this.sfxVolume = 0.7;
    this.musicVolume = 0.45;
    this.voiceVolume = 0.9;
    this.masterVolume = 1;
    this.music = null;
    this.playlist = [];
    this.playIndex = 0;
    this.once = false;
    this.musicMode = -1;
    this.musicEvent = null;
    this.musicGain = 1;
    this.fadeIn = 0;
    this.fadeOut = 0;
    this.human = null;
    this.voiceUntil = 0;
    this.total = 0;
    this.seq = new Map();
    this.groups = new Map();
    this.hud = [];
    this.hudUntil = 0;
    this.loops = new Map();
    this.speech = new SpeechPlayer(this);
    this.space3D = null;
    this.spatial = null;
    this.ear = { x: 0, y: 0, z: 0, rightX: 1, rightY: 0, rightZ: 0, placed: false };
    this.heightAt = null;
    this.flying = false;
    this.sealed = false;
    this.headphones = storedHeadphones();
  }

  setHeadphones(on) {
    this.headphones = !!on;
    try {
      localStorage.setItem(HEADPHONES_KEY, on ? '1' : '0');
    } catch {}
    const model = this.headphones ? 'HRTF' : 'equalpower';
    for (const set of this.instances.values()) for (const s of set) if (s.panner) s.panner.panningModel = model;
    for (const l of this.loops.values()) if (l.panner) l.panner.panningModel = model;
  }

  // Seen from above, sounds are all heard on the plane of the battle, from a point the camera looks through. `flying`
  // (in a cockpit, or any Starfighter battle) the ear is at the camera, and every sound is at its own height.
  listenFrom(camera, craft = null, flying = false) {
    this.flying = flying;
    const M = this.space3D;
    if (!M || !camera?.matrixWorld) return;
    const m = camera.matrixWorld.elements,
      eyeX = m[12],
      eyeY = m[13],
      eyeZ = m[14];
    let forwardX = -m[8],
      forwardY = -m[9],
      forwardZ = -m[10];
    const length = Math.hypot(forwardX, forwardY, forwardZ) || 1;
    forwardX /= length;
    forwardY /= length;
    forwardZ /= length;
    const reach = flying ? 0 : Math.abs(eyeZ - M.pull),
      ear = this.ear;
    // In flight the pilot hears from the craft even when looking across the map at altitude.
    ear.x = craft?.x ?? eyeX + forwardX * reach;
    ear.y = craft?.y ?? eyeY + forwardY * reach;
    ear.z = craft?.z ?? eyeZ + forwardZ * reach;
    ear.rightX = m[0];
    ear.rightY = m[1];
    ear.rightZ = m[2];
    ear.placed = true;
    this.followSounds();
    const listener = this.ctx?.listener;
    if (!listener || this.spatial) return;
    if (listener.positionX) {
      listener.positionX.value = ear.x;
      listener.positionY.value = ear.y;
      listener.positionZ.value = ear.z;
      listener.forwardX.value = forwardX;
      listener.forwardY.value = forwardY;
      listener.forwardZ.value = forwardZ;
      listener.upX.value = m[4];
      listener.upY.value = m[5];
      listener.upZ.value = m[6];
    } else {
      listener.setPosition(ear.x, ear.y, ear.z);
      listener.setOrientation(forwardX, forwardY, forwardZ, m[4], m[5], m[6]);
    }
  }

  followSounds() {
    for (const s of this.following) {
      const u = s.from?.dead ? s.from.wreck : s.from;
      if (s.stopped || !u || u.gone || u.x === undefined) {
        this.following.delete(s);
        continue;
      }
      s.x = u.x + s.dx;
      s.y = u.y + s.dy;
      if (u.z !== undefined && s.z !== undefined) s.z = u.z + s.dz;
      if (s.voice && !this.headphones) {
        if (s.panner) this.setPanner(s.panner, this.ear.x, this.ear.y, this.ear.z);
        if (s.pan) s.pan.pan.value = 0;
        if (s.gain) s.gain.gain.value = s.level;
      } else if (s.panner) {
        this.placePanner(s.panner, s.x, s.y, s.z);
        if (s.voice && s.gain) s.gain.gain.value = s.level * this.reach(s.saturation, s.x, s.y, true, s.z).gain;
      } else if (s.pan && s.gain) {
        const h = this.reach(s.saturation, s.x, s.y, s.voice, s.z);
        s.pan.pan.value = h.pan;
        s.gain.gain.value = s.level * h.gain;
      }
    }
    for (const l of this.loops.values()) {
      const u = l.from;
      if (!l.panner || !u || u.dead || u.x === undefined) continue;
      l.x = u.x;
      l.y = u.y;
      this.placePanner(l.panner, l.x, l.y, this.flying ? u.z : undefined);
    }
  }

  playFrom(unit, name, x, y, z) {
    this.followNext = unit || null;
    return this.play(name, x, y, undefined, z);
  }

  playVoice(unit, name) {
    const at = unit && unit.isSquad ? unit.fighters?.find(f => !f.dead) || unit : unit;
    if (!at || at.dead || at.x === undefined) return this.play(name);
    this.followNext = at;
    return this.play(name, at.x, at.y);
  }

  // A sound at a height (an aircraft overhead): the next play() is placed at z instead of on the ground under it,
  // heard `reach` times as far as its event says (a battle in the sky is far bigger than one on the ground).
  playHigh(name, x, y, z, reach = 1) {
    return this.play(name, x, y, activeLanguage, { z, reach });
  }

  // Keep the pilot's guns audible within the usual voice limits.
  playPilotShot(name, muzzle) {
    return this.play(name, muzzle.x, muzzle.y, activeLanguage, { z: muzzle.z, priority: 0 });
  }

  reach(sat, x, y, voice, z) {
    const h = this.hear(sat, x, y, z);
    if (voice) h.gain = Math.max(VOICE_FLOOR, h.gain);
    return h;
  }

  // The height a sound is heard at: the height it was played at, if given. Otherwise, flying (the Starfighter modes,
  // Space Battlefront), the listener's; from the RTS view, the ground's at that spot (on the plane in space).
  soundHeight(x, y, z) {
    // (a height given is used as given, in flight or not: upstream's playHigh, the air war over a land battle)
    if (Number.isFinite(z)) return z;
    if (this.flying) return this.ear.z;
    return this.heightAt ? this.heightAt(x, y) || 0 : 0;
  }

  placedPanner(saturation, x, y, flat = false, z) {
    const M = this.space3D;
    if (!M || !this.ear.placed || !this.ctx.createPanner) return null;
    const panner = this.ctx.createPanner();
    panner.panningModel = this.headphones ? 'HRTF' : 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = Math.max(1, saturation * M.sat);
    panner.rolloffFactor = flat ? 0 : M.roll;
    panner.maxDistance = MAX_HEARING_DISTANCE;
    this.placePanner(panner, x, y, z);
    return panner;
  }

  placePanner(panner, x, y, z) {
    this.setPanner(panner, x, y, this.soundHeight(x, y, z));
  }

  setPanner(panner, x, y, z) {
    if (panner.positionX) {
      panner.positionX.value = x;
      panner.positionY.value = y;
      panner.positionZ.value = z;
    } else panner.setPosition(x, y, z);
  }

  async useAudioMode(prefix) {
    const xml = await this.audioXml();
    const num = (tag, d) => {
      const m = xml && new RegExp('<' + tag + '>\\s*([-\\d.]+)', 'i').exec(xml);
      return m ? parseFloat(m[1]) : d;
    };
    this.space3D = {
      sat: num(`Audio_${prefix}_3D_Saturation_Distance_Mod`, 1),
      roll: num(`Audio_${prefix}_3D_Rolloff_Distance_Mod`, 1),
      pull: num(`Audio_${prefix}_3D_Listener_Z_Pullback_Dist`, 0)
    };
  }

  reset() {
    this.stopLoops();
    this.stopMusic(this.sfMix);
    this.sfMix = false;
    this.musicHeld = false;
    clearTimeout(this.duckTimer);
    this.musicDuck = 1;
    clearInterval(this.drainTimer);
    this.musicDrain = 1;
    this.speech?.clear(false);
    if (this.speech) this.speech.suspended = 0;
    this.hud = [];
    this.hudUntil = 0;
    this.voiceUntil = 0;
    this.human = null;
    this.menuOnly = false;
    this.movieUp = false;
    this.space3D = null;
    this.spatial = null;
    this.heightAt = null;
    this.flying = false;
    this.sealed = false;
    this.standIn = null;
    this.ear.placed = false;
  }

  audioXml() {
    return (this._audioXml ||= fetchText('Data/XML/Audio.xml').catch(() => null));
  }

  async playAudioEvent(tag) {
    const xml = await this.audioXml(),
      m = xml && new RegExp('<' + tag + '>\\s*([^<\\s]+)', 'i').exec(xml);
    if (m) this.play(m[1]);
  }

  ducked(v) {
    const r = this.speech?.queue?.[0];
    return r && r.state === 'playing' && !this.movieUp ? Math.min(v, 0.3) : v;
  }

  get voiceVolume() {
    return this._voiceVolume;
  }
  set voiceVolume(value) {
    this._voiceVolume = value;
    this.speech?.setVolume();
  }

  unlock() {
    if (!this.ctx) {
      this.ctx = this.waitingContext || new (window.AudioContext || window.webkitAudioContext)();
      this.waitingContext = null;
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.master.gain.value = this.masterVolume;
    }
    if (this.ctx.state === 'suspended' && !this.musicHeld) this.ctx.resume();
    // music the browser would not start before the first click starts with it
    if (!this.musicHeld) this.resumeMusic();
  }

  resumeMusic() {
    const el = this.music;
    if (el?.webAudio) {
      if (this.ctx) el.attach(this.ctx);
    } else if (el && el.paused && el.blobUrl && !el.ended) el.play().catch(() => {});
  }

  // Music may start before the first click where the browser allows it, as in a battle frame over a page the player
  // has clicked. A context tells by running on its own. Until then it stays aside, so no sound effect queues up on it.
  startMusicWhenAllowed() {
    if (this.ctx || this.waitingContext) return;
    const context = (this.waitingContext = new (window.AudioContext || window.webkitAudioContext)());
    const startIfRunning = () => {
      if (context.state !== 'running' || this.waitingContext !== context) return;
      this.unlock();
      if (this.musicHeld) context.suspend().catch(() => {});
    };
    context.onstatechange = startIfRunning;
    startIfRunning();
  }

  async buffer(file, language = activeLanguage) {
    const key = file.toUpperCase() + '|language=' + language;
    let p = this.buffers.get(key);
    if (!p) {
      p = fetchBinary(file, { language, keep: false })
        .then(buf => (buf ? diag.task('sound ' + file.split('/').pop(), () => this.ctx.decodeAudioData(playableWave(buf.slice(0)))) : null))
        .catch(() => null);
      this.buffers.set(key, p);
    }
    return p;
  }

  loopable(buf) {
    const rate = buf.sampleRate,
      over = n => (n / rate) * rate > n;
    if (!over(buf.length) || typeof this.ctx?.createBuffer !== 'function') return buf;
    let clean = (this.cleanLoops ||= new WeakMap()).get(buf);
    if (!clean) {
      let n = buf.length - 1;
      while (n > 1 && over(n)) n--;
      clean = this.ctx.createBuffer(buf.numberOfChannels, n, rate);
      for (let c = 0; c < buf.numberOfChannels; c++) clean.copyToChannel(buf.getChannelData(c).subarray(0, n), c);
      this.cleanLoops.set(buf, clean);
    }
    return clean;
  }

  hear(sat, x, y, z) {
    const M = this.space3D;
    if (M && this.ear.placed) {
      const ear = this.ear,
        dx = x - ear.x,
        dy = y - ear.y,
        dz = this.soundHeight(x, y, z) - ear.z,
        d = Math.hypot(dx, dy, dz),
        s = Math.max(1, sat * M.sat),
        held = Math.min(d, MAX_HEARING_DISTANCE);
      const gain = held <= s ? 1 : s / (s + M.roll * (held - s));
      const across = d > 0 ? (dx * ear.rightX + dy * ear.rightY + dz * ear.rightZ) / d : 0;
      return { gain, pan: Math.max(-1, Math.min(1, across)) };
    }
    if (M) {
      const dx = x - this.listener.x,
        dy = y - this.listener.y,
        d = Math.hypot(dx, dy, M.pull),
        s = Math.max(1, sat * M.sat);
      const gain = d <= s ? 1 : d >= MAX_HEARING_DISTANCE ? 0 : s / (s + M.roll * (d - s));
      return { gain, pan: this.panOf(dx, dy, d) };
    }
    const L = this.listener,
      EAR = 0.35;
    const cx = L.cx ?? L.x,
      cy = L.cy ?? L.y,
      cz = L.cz ?? L.dist;
    const ex = L.x + (cx - L.x) * EAR,
      ey = L.y + (cy - L.y) * EAR,
      ez = cz * EAR;
    const dx = x - ex,
      dy = y - ey,
      d = Math.hypot(dx, dy, ez);
    const gain = sat > 0 && d > sat ? (sat / d) ** this.falloff : 1;
    let fx = L.x - cx,
      fy = L.y - cy;
    const fl = Math.hypot(fx, fy);
    if (fl > 1) {
      fx /= fl;
      fy /= fl;
    } else {
      fx = 0;
      fy = 1;
    }
    const pan = Math.max(-0.9, Math.min(0.9, (dx * fy - dy * fx) / Math.max(d, 1)));
    return { gain, pan };
  }
  panOf(dx, dy, d) {
    const L = this.listener,
      cx = L.cx ?? L.x,
      cy = L.cy ?? L.y;
    let fx = L.x - cx,
      fy = L.y - cy;
    const fl = Math.hypot(fx, fy);
    if (fl > 1) {
      fx /= fl;
      fy /= fl;
    } else {
      fx = 0;
      fy = 1;
    }
    return Math.max(-0.9, Math.min(0.9, (dx * fy - dy * fx) / Math.max(d, 1)));
  }

  // `placement`: { z, reach, priority, pitch }, or only a height, which counts while flying alone (listenFrom).
  play(name, x, y, language = activeLanguage, placement) {
    const from = this.followNext,
      high = typeof placement === 'number' ? { z: this.flying ? placement : undefined } : placement,
      zAt = Number.isFinite(high?.z) ? high.z : this.flying ? this.followNext?.z : undefined,
      reachK = high?.reach || 1;
    this.followNext = null;
    // (set for this sound alone: one that cannot play must not leave them to the next)
    const force = this.forceNext,
      boost = this.boostNext || 1;
    this.forceNext = false;
    this.boostNext = 0;
    if (!name || !this.ctx) return false;
    if (this.standIn) name = this.standIn(name);
    if (this.menuOnly && !/^GUI_/i.test(name.trim())) return false;
    // Inside the hyperspace tunnel nothing out in the battle is heard.
    if (this.sealed && x !== undefined && !this.isVoice(name)) return true;
    const ev = db.sfx.get(name.trim().toUpperCase());
    if (!ev) return false;
    let samples = ev.list('Samples');
    // (a mod can list recordings it does not have: a Starfighter battle passes over those found missing, or every so many plays is silent)
    if (this.standIn && this.noFile.size) samples = samples.filter(s => !this.noFile.has(s.toUpperCase()));
    if (!samples.length) return true;
    const key = ev.name,
      now = this.ctx.currentTime;
    if (this.ambientVOOff && ev.bool('Is_Ambient_VO')) return true;
    if (this.hudVOOff && ev.bool('Is_HUD_VO')) return true;
    if (this.unitResponseOff && ev.bool('Is_Unit_Response_VO')) return true;
    if (this.localizedOff && ev.bool('Localize')) return true;
    const prob = ev.num('Probability', 100);
    if (prob < 100 && Math.random() * 100 > prob) return true;
    const reply = ev.bool('Is_Unit_Response_VO'),
      hud = ev.bool('Is_HUD_VO');
    const voice = reply || hud || ev.bool('Is_Ambient_VO') || ev.bool('Localize');
    const group = ev.str('Overlap_Test').toUpperCase();
    if (voice && group && now < (this.groups.get(group) || 0)) return true;
    if (hud && now < this.hudUntil) {
      if (this.hud.length < 4 && !this.hud.some(h => h.name === name)) this.hud.push({ name, at: now, language });
      return true;
    }
    const spoken = reply && !hud && x !== undefined && this.headphones,
      priority = placement?.priority ?? ev.num('Priority', 3),
      positional = spoken || (x !== undefined && !voice && ev.bool('Is_3D', !ev.bool('Is_2D'))),
      counted = positional && !spoken,
      distance = positional ? this.listenerDistance(x, y, zAt) : 0,
      instances = this.instances.get(key) || this.instances.set(key, new Set()).get(key);
    let replaced = null,
      displaced = null;
    if (!force) {
      const limit = ev.num('Max_Instances', 1);
      if (limit <= 0) return true;
      if (instances.size >= limit) {
        replaced = positional ? this.leastImportantOf(instances) : null;
        if (!replaced || priority > replaced.priority) return true;
        if (priority === replaced.priority && distance > this.listenerDistance(replaced.x, replaced.y, replaced.z)) return true;
      }
      if (counted && this.positional.size - (replaced ? 1 : 0) + this.loops.size >= POSITIONAL_VOICES) {
        displaced = this.leastImportantOf(this.positional, replaced);
        if (!displaced || priority > displaced.priority) return true;
        if (placement?.priority == null && distance >= this.listenerDistance(displaced.x, displaced.y, displaced.z)) return true;
      }
      if (!voice && !positional && this.total - this.positional.size >= FLAT_VOICES) return true;
    }

    let gain = (ev.num('Min_Volume', 80) + Math.random() * (ev.num('Max_Volume', 80) - ev.num('Min_Volume', 80))) / 100;
    const saturation = ev.num('Volume_Saturation_Distance', spoken ? VOICE_SATURATION : 400) * reachK,
      placed = positional && !this.spatial && !!this.space3D && this.ear.placed && !!this.ctx.createPanner;
    let pan = 0,
      far = 1;
    if (positional) {
      const h = this.reach(saturation, x, y, spoken, zAt);
      far = h.gain;
      pan = h.pan;
      if (gain * far < 0.02) return true;
    }
    const level = (voice ? gain * this.voiceVolume : this.ducked(gain * this.sfxVolume)) * boost;
    gain = level * (placed && !spoken ? 1 : far);
    // a sound placed at a non-number (a bone of a broken pose) cannot be heard anywhere; Web Audio throws on it
    if (!Number.isFinite(gain) || (positional && !(Number.isFinite(x) && Number.isFinite(y)))) return true;
    let file;
    if (ev.bool('Play_Sequentially')) {
      const i = this.seq.get(key) || 0;
      file = samples[i % samples.length];
      this.seq.set(key, i + 1);
    } else file = samples[Math.floor(Math.random() * samples.length)];
    const sample = file;
    if (ev.bool('Localize')) file = localizedAudioFile(file, language);
    if (replaced) this.stopInstance(replaced);
    if (displaced) this.stopInstance(displaced);
    const follows = positional && !!from && from.x !== undefined;
    const instance = {
      x,
      y,
      z: zAt,
      priority,
      source: null,
      gain: null,
      stopped: false,
      release: null,
      from: follows ? from : null,
      dx: follows ? x - from.x : 0,
      dy: follows ? y - from.y : 0,
      dz: follows && Number.isFinite(zAt) && Number.isFinite(from.z) ? zAt - from.z : 0,
      level,
      saturation,
      voice: spoken,
      panner: null,
      pan: null
    };
    instances.add(instance);
    if (counted) this.positional.add(instance);
    this.total++;
    const delay = (ev.num('Min_Predelay', 0) + Math.random() * Math.max(0, ev.num('Max_Predelay', 0) - ev.num('Min_Predelay', 0))) / 1000;
    if (voice && group) this.groups.set(group, now + delay + 1.2);
    if (hud) this.hudUntil = now + delay + 1.2;
    if (reply) this.voiceUntil = now + delay + 1.2;
    const done = (instance.release = () => {
      if (!instances.delete(instance)) return;
      this.positional.delete(instance);
      this.following.delete(instance);
      this.total = Math.max(0, this.total - 1);
    });
    this.buffer(file, language).then(buf => {
      if (!buf || instance.stopped) {
        if (!buf) this.noFile.add(sample.toUpperCase());
        done();
        return;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const lo = ev.num('Min_Pitch', 100),
        hi = ev.num('Max_Pitch', 100);
      const rate = (src.playbackRate.value = ((lo + Math.random() * (hi - lo)) / 100) * (placement?.pitch || 1));
      const g = this.ctx.createGain();
      g.gain.value = gain;
      instance.source = src;
      instance.gain = g;
      let node = g;
      const S = positional ? this.spatial : null,
        panner = placed ? this.placedPanner(saturation, x, y, spoken, zAt) : null;
      if (panner) {
        g.connect(panner);
        node = panner;
        instance.panner = panner;
      } else if (!S && positional && this.ctx.createStereoPanner) {
        const p = this.ctx.createStereoPanner();
        p.pan.value = pan;
        g.connect(p);
        node = p;
        instance.pan = p;
      }
      if (instance.from && !S) this.following.add(instance);
      src.connect(g);
      if (S) S.route(g, x, y, zAt);
      else node.connect(this.master);
      const at = this.ctx.currentTime + delay,
        end = at + buf.duration / rate;
      if (voice && group) this.groups.set(group, end);
      if (hud) this.hudUntil = end + 0.15;
      if (this.sfMix && (hud || reply)) this.duckMusic(end);
      if (reply) this.voiceUntil = Math.max(this.voiceUntil, end);
      const playing = (this.playing ||= new Map()),
        tag = key.toUpperCase();
      (playing.get(tag) || playing.set(tag, new Set()).get(tag)).add(src);
      src.onended = () => {
        playing.get(tag)?.delete(src);
        done();
        if (src.stopped) return;
        const next = ev.str('Chained_SFXEvent');
        if (next) {
          this.followNext = instance.from;
          this.play(next, instance.x, instance.y, undefined, instance.z);
        }
        if (hud) this.nextHud();
      };
      src.start(at);
    });
    return true;
  }

  listenerDistance(x, y, z) {
    if (this.space3D && this.ear.placed) return Math.hypot(x - this.ear.x, y - this.ear.y, this.soundHeight(x, y, z) - this.ear.z);
    return Math.hypot(x - this.listener.x, y - this.listener.y);
  }

  leastImportantOf(instances, skipped) {
    let least = null,
      leastDistance = -1;
    for (const instance of instances) {
      if (instance === skipped || instance.x === undefined) continue;
      const distance = this.listenerDistance(instance.x, instance.y, instance.z);
      if (!least || instance.priority > least.priority || (instance.priority === least.priority && distance > leastDistance)) {
        least = instance;
        leastDistance = distance;
      }
    }
    return least;
  }

  stopInstance(instance) {
    instance.stopped = true;
    instance.release();
    const source = instance.source;
    if (!source) return;
    source.stopped = true;
    const now = this.ctx.currentTime;
    instance.gain.gain.cancelScheduledValues(now);
    instance.gain.gain.setTargetAtTime(0, now, STOLEN_FADE_SECONDS / 4);
    try {
      source.stop(now + STOLEN_FADE_SECONDS);
    } catch {}
  }

  // Forgets the HUD voice lines waiting for the one playing to end.
  dropQueuedHud() {
    this.hud = [];
  }

  nextHud() {
    const now = this.ctx.currentTime;
    while (this.hud.length) {
      const h = this.hud.shift();
      if (now - h.at > 8) continue;
      this.hudUntil = 0;
      this.play(h.name, undefined, undefined, h.language);
      return;
    }
  }

  setLoops(cands) {
    if (!this.ctx) return;
    if (this.menuOnly) cands = [];
    const MAX = 10,
      now = this.ctx.currentTime;
    const scored = [];
    for (const c of cands) {
      const ev = c.event && db.sfx.get(c.event.toUpperCase());
      if (!ev) continue;
      const h = this.hear(ev.num('Volume_Saturation_Distance', 400) * (c.reach || 1), c.x, c.y, c.unit?.z ?? c.z);
      const level = this.ducked((ev.num('Max_Volume', 80) / 100) * this.sfxVolume) * 0.55 * (c.volume ?? 1),
        gain = level * h.gain;
      if (gain > 0.012) scored.push({ c, ev, gain, level, pan: h.pan });
    }
    scored.sort((a, b) => b.gain - a.gain);
    const keep = new Map(),
      perEvent = new Map();
    for (const s of scored) {
      if (keep.size >= MAX) break;
      const n = perEvent.get(s.ev.name) || 0;
      if (n >= Math.max(1, s.c.most || 0, s.ev.num('Max_Instances', 2))) continue;
      perEvent.set(s.ev.name, n + 1);
      keep.set(s.c.id, s);
    }
    for (const [id, l] of this.loops) {
      const k = keep.get(id);
      if (k && k.ev.name === l.event) continue;
      this.endLoop(id, l);
    }
    const placed = !this.spatial && !!this.space3D && this.ear.placed && !!this.ctx.createPanner;
    for (const [id, { c, ev, gain: heard, level, pan }] of keep) {
      const gain = placed ? level : heard;
      let l = this.loops.get(id);
      if (!l) {
        const samples = ev.list('Samples');
        if (!samples.length) continue;
        l = {
          event: ev.name,
          language: activeLanguage,
          gain: null,
          pan: null,
          panner: null,
          from: c.unit || null,
          x: c.x,
          y: c.y,
          src: null,
          alive: true,
          fadeOut: ev.num('Loop_Fade_Out_Seconds', 1)
        };
        this.loops.set(id, l);
        const fadeIn = ev.num('Loop_Fade_In_Seconds', 0.5),
          target = gain,
          at = pan;
        const sample = samples[Math.floor(Math.random() * samples.length)];
        this.buffer(ev.bool('Localize') ? localizedAudioFile(sample, l.language) : sample, l.language).then(buf => {
          if (!buf || !l.alive) {
            if (this.loops.get(id) === l) this.loops.delete(id);
            return;
          }
          const src = this.ctx.createBufferSource();
          src.buffer = this.loopable(buf);
          src.loop = true;
          if (c.rate) src.playbackRate.value = c.rate;
          const g = this.ctx.createGain();
          g.gain.value = 0;
          g.gain.linearRampToValueAtTime(target, this.ctx.currentTime + Math.max(0.05, fadeIn));
          src.connect(g);
          let out = g;
          l.panner = placed ? this.placedPanner(ev.num('Volume_Saturation_Distance', 400) * (c.reach || 1), l.x, l.y, false, this.flying ? (l.from?.z ?? c.z) : undefined) : null;
          if (l.panner) {
            g.connect(l.panner);
            out = l.panner;
          } else if (this.ctx.createStereoPanner) {
            l.pan = this.ctx.createStereoPanner();
            l.pan.pan.value = at;
            g.connect(l.pan);
            out = l.pan;
          }
          out.connect(this.master);
          src.start(0, Math.random() * buf.duration);
          l.src = src;
          l.gain = g;
          l.out = out;
        });
      } else {
        l.from = c.unit || l.from;
        l.x = c.x;
        l.y = c.y;
        if (l.gain) l.gain.gain.setTargetAtTime(gain, now, 0.15);
        if (c.rate && l.src) l.src.playbackRate.setTargetAtTime(c.rate, now, 0.2);
        if (l.pan) l.pan.pan.setTargetAtTime(pan, now, 0.15);
        if (l.panner) this.placePanner(l.panner, c.x, c.y, this.flying ? (c.unit?.z ?? c.z) : undefined);
      }
    }
  }

  endLoop(id, l) {
    l.alive = false;
    this.loops.delete(id);
    if (!l.src) return;
    const now = this.ctx.currentTime,
      t = Math.max(0.05, l.fadeOut);
    l.gain.gain.cancelScheduledValues(now);
    l.gain.gain.setTargetAtTime(0, now, t / 4);
    l.src.stop(now + t);
    l.src.onended = () => l.out.disconnect();
  }

  stopLoops() {
    for (const [id, l] of [...this.loops]) this.endLoop(id, l);
  }

  playFor(player, name, from) {
    if (player && player === this.human) return from ? this.playVoice(from, name) : this.play(name);
    return false;
  }

  isVoice(name) {
    const ev = name && db.sfx.get(String(name).trim().toUpperCase());
    return !!ev && (ev.bool('Is_Unit_Response_VO') || ev.bool('Is_HUD_VO') || ev.bool('Is_Ambient_VO') || ev.bool('Localize'));
  }

  playAt(player, name, x, y, from, z) {
    if (!(name && db.sfx.get(String(name).trim().toUpperCase()))) return false;
    if (this.isVoice(name) && !(player && player === this.human)) return false;
    this.followNext = from || null;
    return this.play(name, x, y, undefined, z);
  }

  // xfade (seconds): the old track fades out and the new one fades in over that time; `fadeIn`: seconds each track
  // takes to come up (xfade when not given); `at`: the track to start with (a random one when not given); `endFade`:
  // seconds over which a track's own ending fades out while the next one comes up (none when 0: it plays to its end).
  setPlaylist(files, fade = false, once = false, xfade = 0, fadeIn = xfade, at = null, endFade = 0) {
    this.musicMode = -1;
    this.musicEvent = null;
    this.musicGain = 1;
    this.fadeOut = Math.max(0, xfade);
    this.fadeIn = Math.max(0, fadeIn);
    this.endFade = Math.max(0, endFade);
    this.playlist = files.slice();
    this.once = once;
    this.playIndex = at ?? Math.floor(Math.random() * Math.max(1, files.length));
    this.nextTrack(fade);
  }

  playMusicEvent(event, mode = -1) {
    if (!event) return false;
    const name = event.name || event.str?.('Name') || '',
      files = event.list('Files');
    if (!files.length) return false;
    if (this.musicEvent === name && this.music) {
      this.musicMode = mode;
      return false;
    }
    let at = 0;
    try {
      at = +(sessionStorage.getItem('swr.music.' + name) || 0) || 0;
    } catch {}
    this.playlist = files.slice();
    this.playIndex = at % files.length;
    this.once = !event.bool('Loop', false);
    this.musicMode = mode;
    this.musicEvent = name;
    this.musicGain = Math.max(0, Math.min(1, event.num('Volume_Percent', 100) / 100));
    this.fadeIn = Math.max(0, event.num('Fade_In_Seconds', 0));
    this.endFade = 0;
    this.fadeOut = Math.max(0, event.num('Fade_Out_Previous_Seconds', 0));
    this.nextTrack(this.fadeOut > 0);
    return true;
  }
  advanceMusicPlace() {
    if (!this.musicEvent) return;
    try {
      sessionStorage.setItem('swr.music.' + this.musicEvent, String(this.playIndex % Math.max(1, this.playlist.length)));
    } catch {}
  }
  musicLevel() {
    return this.musicVolume * this.masterVolume * this.musicGain * (this.musicDuck ?? 1) * (this.musicSwell ?? 1) * (this.musicDrain ?? 1);
  }

  // Lowers the music to DUCK_MUSIC until `end` (the audio clock), then brings it back, in a few steps.
  duckMusic(end) {
    this.duckEnd = Math.max(this.duckEnd || 0, end);
    const to = target => {
      const from = this.musicDuck ?? 1;
      for (let i = 1; i <= 5; i++)
        setTimeout(() => {
          if (!this.sfMix) return; // (the battle was left meanwhile: the next music is at its own level)
          this.musicDuck = from + ((target - from) * i) / 5;
          if (this.music) this.music.volume = this.musicLevel();
        }, i * 60);
    };
    if ((this.musicDuck ?? 1) > DUCK_MUSIC) to(DUCK_MUSIC);
    clearTimeout(this.duckTimer);
    this.duckTimer = setTimeout(() => to(1), Math.max(0, (this.duckEnd - this.ctx.currentTime) * 1000 + 150));
  }

  // A Seismic Charge going off within `reach` of the listener: the music drains out at once, stays out for `hold`
  // seconds, then comes back over `back` seconds.
  drainMusicNear(x, y, z, reach, hold = 1.2, back = 2.5) {
    if (!this.ctx || this.listenerDistance(x, y, z) > reach) return;
    clearInterval(this.drainTimer);
    const start = performance.now(),
      set = k => {
        this.musicDrain = k;
        if (this.music) this.music.volume = this.musicLevel();
      };
    set(0.08);
    this.drainTimer = setInterval(() => {
      const t = (performance.now() - start) / 1000 - hold;
      if (t < 0) return;
      const k = Math.min(1, t / back);
      set(0.08 + 0.92 * k * k);
      if (k >= 1) clearInterval(this.drainTimer);
    }, 50);
  }

  // A live multiplier on the music (the Battlefront mode swells the battle music with the fight).
  setMusicSwell(k) {
    k = Math.max(0, Math.min(1, k));
    const was = this.musicSwell ?? 1;
    this.musicSwell = was + (k - was) * 0.05;
    const el = this.music;
    if (el && !el.fading && Math.abs(el.volume - this.musicLevel()) > 0.005) el.volume = this.musicLevel();
  }

  // Fades `track` out over its last endFade seconds as the next one comes up (`at` seconds into its `length`).
  fadeAtEnd(track, length, at) {
    const left = length - at;
    if (this.music !== track || track.ending || !(length > this.endFade * 3) || !(left <= this.endFade)) return;
    track.ending = true;
    const keep = this.fadeOut;
    this.fadeOut = Math.max(0.5, left);
    this.nextTrack(true);
    this.fadeOut = keep;
  }

  nextTrack(fade = false) {
    const missing = this.missingMusic || (this.missingMusic = new Set());
    if (!this.playlist.some(f => !missing.has(f.toUpperCase()))) {
      if (this.music) {
        this.music.onended = this.music.onerror = null;
        release(this.music);
        this.music = null;
      }
      return;
    }
    let file;
    do file = this.playlist[this.playIndex++ % this.playlist.length];
    while (missing.has(file.toUpperCase()));
    this.advanceMusicPlace();
    const old = this.music;
    if (old) {
      old.onended = old.onerror = null;
      if (fade && old.webAudio) old.fadeAway(this.fadeOut, this.fadingOut);
      else if (fade && this.fadeOut > 0) {
        const from = old.volume,
          start = performance.now(),
          span = this.fadeOut * 1000;
        const step = () => {
          const k = Math.min(1, (performance.now() - start) / span);
          old.volume = from * (1 - k);
          if (k < 1) setTimeout(step, 50);
          else {
            release(old);
          }
        };
        step();
      } else if (fade) {
        const step = () => {
          old.volume = Math.max(0, old.volume - 0.04 * Math.max(0.2, this.musicVolume));
          if (old.volume > 0.01) setTimeout(step, 80);
          else {
            release(old);
          }
        };
        step();
      } else {
        release(old);
      }
    }
    const finish = track => {
      if (this.once) {
        release(track);
        if (this.music === track) {
          this.music = null;
          this.musicEvent = null;
          this.musicMode = -1;
        }
        this.playlist = [];
      } else this.nextTrack();
    };
    // A track that will not play is skipped; it leaves the playlist only when the file is absent or failed twice,
    // so one bad read does not silence a song for the rest of the session.
    const skipFailed = track => {
      if (this.music !== track) return;
      const failures = (this.musicFailures ||= new Map()),
        key = file.toUpperCase(),
        count = (failures.get(key) || 0) + 1;
      failures.set(key, count);
      if (count >= 2) missing.add(key);
      this.nextTrack();
    };
    if (playsMusicInContext()) {
      const track = (this.music = new MusicTrack({
        level: () => this.musicLevel(),
        fadeIn: this.fadeIn,
        held: () => !!this.musicHeld,
        onended: () => finish(track),
        onerror: () => skipFailed(track)
      }));
      fetchBinary('Data/Audio/Music/' + file, { keep: false }).then(
        bytes => {
          if (this.music !== track) return;
          if (!bytes) {
            missing.add(file.toUpperCase());
            this.nextTrack();
            return;
          }
          track.load(bytes, this.ctx);
          this.startMusicWhenAllowed();
        },
        () => skipFailed(track)
      );
      if (this.endFade > 0 && !this.once) {
        let from = null;
        const watch = setInterval(() => {
          if (this.music !== track) return clearInterval(watch);
          if (!track.source) return;
          from ??= this.ctx.currentTime;
          this.fadeAtEnd(track, track.buffer.duration, this.ctx.currentTime - from);
        }, 250);
      }
      return;
    }
    const el = new window.Audio();
    if (this.ctx) {
      try {
        el.node = this.ctx.createMediaElementSource(el);
        el.node.connect(this.ctx.destination);
      } catch {
        el.node = null;
      }
    }
    el.volume = this.musicLevel();
    if (this.fadeIn > 0) {
      const start = performance.now(),
        span = this.fadeIn * 1000;
      el.volume = 0;
      el.fading = true;
      const step = () => {
        if (this.music !== el) return;
        const k = Math.min(1, (performance.now() - start) / span);
        el.volume = this.musicLevel() * k;
        if (k < 1) setTimeout(step, 50);
        else el.fading = false;
      };
      el.addEventListener('playing', step, { once: true });
    }
    // (a playlist with an endFade: its last seconds fade out as the next track comes up, rather than stopping dead)
    if (this.endFade > 0 && !this.once) el.addEventListener('timeupdate', () => this.fadeAtEnd(el, el.duration, el.currentTime));
    el.onended = () => finish(el);
    el.onerror = () => skipFailed(el);
    this.music = el;
    mediaUrl('Data/Audio/Music/' + file).then(src => {
      if (this.music !== el) {
        if (src) URL.revokeObjectURL(src);
        return;
      }
      if (!src) {
        missing.add(file.toUpperCase());
        this.nextTrack();
        return;
      }
      el.blobUrl = src;
      el.src = src;
      if (!this.musicHeld) el.play().catch(() => {});
    });
  }

  // A battle in a frame over this page (multiplayer or story battle): this page goes quiet until it closes.
  hold() {
    this.musicHeld = true;
    this.music?.pause();
    this.setLoops([]);
    if (this.ctx && this.ctx.state !== 'closed') this.ctx.suspend().catch(() => {});
  }
  // Whatever music is current when the frame closes plays on, even if the track changed or was still loading when
  // the battle opened.
  release() {
    this.musicHeld = false;
    // resumed whatever its state reads: a suspend from hold() may still be pending, and runs before this resume
    if (this.ctx && this.ctx.state !== 'closed') this.ctx.resume().catch(() => {});
    this.resumeMusic();
  }

  applyMusicLevel() {
    const level = this.musicLevel();
    if (this.music) this.music.volume = level;
    for (const track of this.fadingOut) track.volume = level;
  }

  setMusicVolume(v) {
    this.musicVolume = v;
    this.applyMusicLevel();
  }
  allowVO(kind, on = true) {
    this[kind] = !on;
  }
  allowAmbientVO(on = true) {
    this.ambientVOOff = !on;
  }
  stopEvent(name) {
    const set = this.playing?.get(String(name || '').trim().toUpperCase());
    if (!set) return;
    for (const src of [...set]) {
      src.stopped = true;
      try {
        src.stop();
      } catch {}
    }
  }
  restoreMaster() {
    if (this.savedMaster == null) return;
    this.setMasterVolume(this.savedMaster);
    this.savedMaster = null;
  }
  setMasterVolume(v) {
    this.masterVolume = v;
    if (this.master) this.master.gain.value = v;
    this.applyMusicLevel();
  }
  // `fade`: the piece playing fades out over about a second instead of stopping at once.
  stopMusic(fade = false) {
    if (this.music?.webAudio && fade) {
      const old = this.music;
      old.onended = old.onerror = null;
      old.fadeAway(1, this.fadingOut);
      this.music = null;
    } else if (this.music && fade) {
      const old = this.music;
      old.onended = old.onerror = null;
      const step = () => {
        old.volume = Math.max(0, old.volume - 0.08 * Math.max(0.2, this.musicVolume));
        if (old.volume > 0.01) setTimeout(step, 80);
        else release(old);
      };
      step();
      this.music = null;
    } else {
      for (const track of this.fadingOut) track.release();
      this.fadingOut.clear();
    }
    if (this.music) {
      release(this.music);
      this.music = null;
    }
    this.playlist = [];
    this.musicMode = -1;
    this.musicEvent = null;
  }
}
