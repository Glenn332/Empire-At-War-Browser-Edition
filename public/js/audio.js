import { diag } from './diag.js';
import { playableWave } from './wavadpcm.js';
import { MusicTrack, playsMusicInContext } from './musictrack.js';
import { db } from './gamedata.js';
import { fetchBinary, fetchText, mediaUrl } from './vfs.js';
import { SpeechPlayer } from './speech.js';
import { activeLanguage } from './language.js';
import { localizedAudioFile, spokenLanguages } from './localizedmedia.js';

const POSITIONAL_VOICES = 32;
const FLAT_VOICES = 24;
const STOLEN_FADE_SECONDS = 0.03;
const CHAINS_KEPT = 96;
const SAME_SIDE = Math.cos(Math.PI / 12);
const MAX_HEARING_DISTANCE = 15000;
const HEADPHONES_KEY = 'swr-audio-headphones';
const VOICE_SATURATION = 1000;
const VOICE_FLOOR = 0.2;
const AUDIO_BUFFER_BYTES = 48 * 1024 * 1024;
const audioBufferBytes = buf => (buf ? (buf.length || 0) * (buf.numberOfChannels || 1) * 4 : 0);

// The kinds of lost hardpoint a player can have announced less often (Tweaks: "Limit repeated hardpoint-loss
// announcements"). Each group keeps its own clock, so limiting the turbolasers never holds back an engine; a kind no
// group names is one of the other systems. limit: ticked until the player chooses.
export const LOSS_GROUPS = [
  { id: 'lasers', label: 'Turbolasers and lasers', kinds: ['HARD_POINT_WEAPON_LASER'], limit: true },
  { id: 'ion', label: 'Ion cannons', kinds: ['HARD_POINT_WEAPON_ION_CANNON'], limit: true },
  {
    id: 'launchers',
    label: 'Missile and torpedo launchers',
    kinds: ['HARD_POINT_WEAPON_MISSILE', 'HARD_POINT_WEAPON_TORPEDO'],
    limit: true
  },
  { id: 'massdrivers', label: 'Mass drivers', kinds: ['HARD_POINT_WEAPON_MASS_DRIVER'], limit: true },
  { id: 'engines', label: 'Engines', kinds: ['HARD_POINT_ENGINE'], limit: false },
  { id: 'shields', label: 'Shield generators', kinds: ['HARD_POINT_SHIELD_GENERATOR'], limit: false },
  { id: 'hangars', label: 'Hangars', kinds: ['HARD_POINT_FIGHTER_BAY'], limit: false },
  { id: 'other', label: 'Other systems (tractor beams, gravity wells and the rest)', kinds: [], limit: false }
];
const lossGroup = kind => LOSS_GROUPS.find(g => g.kinds.includes(kind)) || LOSS_GROUPS[LOSS_GROUPS.length - 1];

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

export class Audio {
  constructor() {
    this.ctx = null;
    this.waitingContext = null;
    this.fadingOut = new Set();
    this.buffers = new Map();
    this.bufferSizes = new Map();
    this.missingBuffers = new Set();
    this.bufferBytes = 0;
    this.maxBufferBytes = AUDIO_BUFFER_BYTES;
    this.instances = new Map();
    this.chains = []; // { gain, panner, side } of sounds that have ended
    this.gains = []; // and the gains of those that waited too long: only the panner depends on the side
    this.positional = new Set();
    this.listener = { x: 0, y: 0, dist: 1500 };
    this.falloff = 1;
    this.forceNext = false;
    this.boostNext = 0;
    this.followNext = null;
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
    this.lossLimit = { on: false, seconds: 20, groups: new Set(LOSS_GROUPS.filter(g => g.limit).map(g => g.id)) };
    this.lossUntil = new Map();
    this.total = 0;
    this.seq = new Map();
    this.groups = new Map();
    this.hud = [];
    this.hudUntil = 0;
    this.loops = new Map();
    this.speech = new SpeechPlayer(this);
    this.space3D = null;
    this.spatial = null;
    this.ear = {
      x: 0,
      y: 0,
      z: 0,
      rightX: 1,
      rightY: 0,
      rightZ: 0,
      upX: 0,
      upY: 0,
      upZ: 1,
      aheadX: 0,
      aheadY: 1,
      aheadZ: 0,
      placed: false
    };
    this.heightAt = null;
    // for a mode with sounds of its own (battlesounds.js, standinsounds.js): whether what happens above the ground is
    // heard from its own height, and what gives the event that is heard in place of another
    this.heights = false;
    this.standIn = null;
    // sounds a mode makes itself (madesounds.js), or null
    this.madeSounds = null;
    // recordings that could not be loaded, which are not picked again
    this.unloadable = new Set();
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

  listenFrom(camera, craft = null) {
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
    const reach = Math.abs(eyeZ - M.pull),
      ear = this.ear;
    // In flight the pilot hears from the craft even when looking across the map at altitude.
    ear.x = craft?.x ?? eyeX + forwardX * reach;
    ear.y = craft?.y ?? eyeY + forwardY * reach;
    ear.z = craft?.z ?? eyeZ + forwardZ * reach;
    ear.rightX = m[0];
    ear.rightY = m[1];
    ear.rightZ = m[2];
    ear.upX = m[4];
    ear.upY = m[5];
    ear.upZ = m[6];
    ear.aheadX = forwardX;
    ear.aheadY = forwardY;
    ear.aheadZ = forwardZ;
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
      if (s.z !== undefined && u.z !== undefined) s.z = u.z + s.dz;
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
      this.placePanner(l.panner, l.x, l.y, this.heightOf(u));
    }
  }

  // heard: how many times as far as its event says, or a placement as play() takes it.
  playFrom(unit, name, x, y, heard) {
    this.followNext = unit || null;
    return this.play(name, x, y, activeLanguage, typeof heard === 'number' ? (heard > 1 ? { reach: heard } : undefined) : heard);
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
  playPilotShot(name, muzzle, heard = null) {
    return this.play(name, muzzle.x, muzzle.y, activeLanguage, { ...heard, z: muzzle.z, priority: 0 });
  }

  reach(sat, x, y, voice, z) {
    const h = this.hear(sat, x, y, z);
    if (voice) h.gain = Math.max(VOICE_FLOOR, h.gain);
    return h;
  }

  soundHeight(x, y) {
    return this.heightAt ? this.heightAt(x, y) || 0 : 0;
  }

  // The height a unit is heard from, where heights count.
  heightOf(unit) {
    return this.heights ? unit?.z : undefined;
  }

  placedPanner(saturation, x, y, flat = false, z, used = null) {
    const M = this.space3D;
    if (!M || !this.ear.placed || !this.ctx.createPanner) return null;
    const panner = used || this.ctx.createPanner();
    panner.panningModel = this.headphones ? 'HRTF' : 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = Math.max(1, saturation * M.sat);
    panner.rolloffFactor = flat ? 0 : M.roll;
    panner.maxDistance = MAX_HEARING_DISTANCE;
    this.placePanner(panner, x, y, z);
    return panner;
  }

  // The gain and panner of a sound that has ended, by itself or cut off, serve a later one. A battle plays some fifty a second, and the
  // browser deletes all that have been used up at once, after a garbage collection: a pause of up to a tenth of a second.
  // For headphones it has to have been heard from about the same side: such a panner glides for 40 ms from its last place to the next.
  keepChain(instance, source) {
    const { gain, panner } = instance;
    if (!panner) return;
    source.disconnect();
    gain.disconnect();
    panner.disconnect();
    instance.source = instance.gain = instance.panner = null;
    if (gain.context !== this.ctx || !panner.positionX) return;
    const side = this.sideOf(panner.positionX.value, panner.positionY.value, panner.positionZ.value);
    if (this.chains.push({ gain, panner, side }) > CHAINS_KEPT) this.gains.push(this.chains.shift().gain);
    if (this.gains.length > CHAINS_KEPT) this.gains.shift();
  }

  usedChain(x, y, z) {
    const { chains, gains } = this;
    if (chains.length && chains[0].gain.context !== this.ctx) chains.length = 0;
    if (gains.length && gains[0].context !== this.ctx) gains.length = 0;
    if (!this.headphones) return chains.pop();
    const side = this.sideOf(x, y, z ?? this.soundHeight(x, y));
    let best = -1,
      nearest = SAME_SIDE;
    for (let n = 0; n < chains.length; n++) {
      const [right, up, ahead] = chains[n].side,
        near = right * side[0] + up * side[1] + ahead * side[2];
      if (near > nearest) {
        nearest = near;
        best = n;
      }
    }
    if (best >= 0) return chains.splice(best, 1)[0];
    return gains.length ? { gain: gains.pop(), panner: null } : undefined;
  }

  // The direction of a place as the ear hears it: right, up, ahead.
  sideOf(x, y, z) {
    const { ear } = this,
      dx = x - ear.x,
      dy = y - ear.y,
      dz = z - ear.z,
      far = Math.hypot(dx, dy, dz);
    if (!far) return [0, 0, 1];
    return [
      (dx * ear.rightX + dy * ear.rightY + dz * ear.rightZ) / far,
      (dx * ear.upX + dy * ear.upY + dz * ear.upZ) / far,
      (dx * ear.aheadX + dy * ear.aheadY + dz * ear.aheadZ) / far
    ];
  }

  placePanner(panner, x, y, z) {
    this.setPanner(panner, x, y, z ?? this.soundHeight(x, y));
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
    this.stopMusic();
    this.musicHeld = false;
    this.speech?.clear(false);
    if (this.speech) this.speech.suspended = 0;
    this.hud = [];
    this.hudUntil = 0;
    this.voiceUntil = 0;
    this.lossUntil.clear();
    this.human = null;
    this.menuOnly = false;
    this.movieUp = false;
    this.space3D = null;
    this.spatial = null;
    this.heightAt = null;
    this.heights = false;
    this.standIn = null;
    this.madeSounds = null;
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

  buffer(file, language = activeLanguage) {
    if (typeof file !== 'string' || !file) return Promise.resolve(null);
    const made = this.madeSounds?.buffer(file);
    if (made) return Promise.resolve(made);
    const key = file.toUpperCase() + '|language=' + language;
    if (this.missingBuffers.has(key)) return Promise.resolve(null);
    const cached = this.buffers.get(key);
    if (cached) {
      this.buffers.delete(key);
      this.buffers.set(key, cached);
      if (this.bufferSizes.has(key)) {
        const size = this.bufferSizes.get(key);
        this.bufferSizes.delete(key);
        this.bufferSizes.set(key, size);
      }
      return cached;
    }
    const p = fetchBinary(file, { language, keep: false })
      .then(buf => (buf ? diag.task('sound ' + file.split('/').pop(), () => this.ctx.decodeAudioData(playableWave(buf.slice(0)))) : null))
      .catch(() => null)
      .then(decoded => {
        if (this.buffers.get(key) !== p) return decoded;
        if (!decoded) {
          this.buffers.delete(key);
          if (this.missingBuffers.size >= 2048) this.missingBuffers.delete(this.missingBuffers.values().next().value);
          this.missingBuffers.add(key);
          return null;
        }
        this.buffers.delete(key);
        this.buffers.set(key, p);
        const bytes = audioBufferBytes(decoded);
        this.bufferSizes.delete(key);
        this.bufferSizes.set(key, bytes);
        this.bufferBytes += bytes;
        this.evictBuffers();
        return decoded;
      });
    this.buffers.set(key, p);
    return p;
  }

  // One of an event's recordings in a language, or in the first other one that has it.
  async recording(event, sample, language) {
    const localized = event.bool('Localize');
    for (const spoken of spokenLanguages(language)) {
      const buffer = await this.buffer(localized ? localizedAudioFile(sample, spoken) : sample, spoken);
      if (buffer) return buffer;
    }
    return null;
  }

  evictBuffers() {
    while (this.bufferBytes > this.maxBufferBytes && this.bufferSizes.size > 1) {
      const [oldest, bytes] = this.bufferSizes.entries().next().value;
      this.bufferSizes.delete(oldest);
      this.buffers.delete(oldest);
      this.bufferBytes = Math.max(0, this.bufferBytes - bytes);
    }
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
        dz = (z ?? this.soundHeight(x, y)) - ear.z,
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

  // placement: { z, reach, priority, pitch }, or only a height, which counts where heights do. A pitch of 1 is the
  // recording's own.
  play(name, x, y, language = activeLanguage, placement) {
    const from = this.followNext,
      height = typeof placement === 'number' ? (this.heights ? placement : undefined) : (placement?.z ?? this.heightOf(from)),
      zAt = Number.isFinite(height) ? height : undefined,
      reachK = placement?.reach || 1;
    this.followNext = null;
    if (!name || !this.ctx) return false;
    // (what the host of a multiplayer battle leaves out arrives as null)
    language ??= activeLanguage;
    if (this.standIn) name = this.standIn(name);
    if (this.menuOnly && !/^GUI_/i.test(name.trim())) return false;
    const ev = db.sfx.get(name.trim().toUpperCase());
    if (!ev) return false;
    const samples = this.loadable(ev.list('Samples'), language);
    if (!samples.length) return true;
    const key = ev.name,
      now = this.ctx.currentTime,
      force = this.forceNext,
      boost = this.boostNext || 1;
    this.forceNext = false;
    this.boostNext = 0;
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
    let sample;
    if (ev.bool('Play_Sequentially')) {
      const i = this.seq.get(key) || 0;
      sample = samples[i % samples.length];
      this.seq.set(key, i + 1);
    } else sample = samples[Math.floor(Math.random() * samples.length)];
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
      dz: follows && zAt !== undefined && from.z !== undefined ? zAt - from.z : 0,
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
    this.recording(ev, sample, language).then(buf => {
      if (!buf || instance.stopped) {
        if (!buf) this.unloadable.add(language + '|' + sample);
        done();
        return;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const lo = ev.num('Min_Pitch', 100),
        hi = ev.num('Max_Pitch', 100);
      const rate = (src.playbackRate.value = ((lo + Math.random() * (hi - lo)) / 100) * (placement?.pitch || 1));
      const S = positional ? this.spatial : null,
        used = placed && this.space3D && this.ear.placed ? this.usedChain(x, y, zAt) : null,
        g = used?.gain || this.ctx.createGain();
      if (used) {
        // (it may have been fading out)
        g.gain.cancelScheduledValues(0);
        g.gain.setValueAtTime(gain, this.ctx.currentTime);
      } else g.gain.value = gain;
      instance.source = src;
      instance.gain = g;
      let node = g;
      const panner = placed ? this.placedPanner(saturation, x, y, spoken, zAt, used?.panner) : null;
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
      if (reply) this.voiceUntil = Math.max(this.voiceUntil, end);
      const playing = (this.playing ||= new Map()),
        tag = key.toUpperCase();
      (playing.get(tag) || playing.set(tag, new Set()).get(tag)).add(src);
      src.onended = () => {
        playing.get(tag)?.delete(src);
        done();
        this.keepChain(instance, src);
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

  // The recordings of an event without those that could not be loaded: a mod can name some it does not have.
  loadable(samples, language) {
    return this.unloadable.size ? samples.filter(sample => !this.unloadable.has(language + '|' + sample)) : samples;
  }

  listenerDistance(x, y, z) {
    if (this.space3D && this.ear.placed) return Math.hypot(x - this.ear.x, y - this.ear.y, (z ?? this.soundHeight(x, y)) - this.ear.z);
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
      const h = this.hear(ev.num('Volume_Saturation_Distance', 400), c.x, c.y, this.heightOf(c.unit));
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
      if (n >= Math.max(1, s.ev.num('Max_Instances', 2))) continue;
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
        this.recording(ev, sample, l.language).then(buf => {
          if (!buf || !l.alive) {
            if (this.loops.get(id) === l) this.loops.delete(id);
            return;
          }
          const src = this.ctx.createBufferSource();
          src.buffer = this.loopable(buf);
          src.loop = true;
          const g = this.ctx.createGain();
          g.gain.value = 0;
          g.gain.linearRampToValueAtTime(target, this.ctx.currentTime + Math.max(0.05, fadeIn));
          src.connect(g);
          let out = g;
          l.panner = placed ? this.placedPanner(ev.num('Volume_Saturation_Distance', 400), l.x, l.y, false, this.heightOf(l.from)) : null;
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
        if (l.pan) l.pan.pan.setTargetAtTime(pan, now, 0.15);
        if (l.panner) this.placePanner(l.panner, c.x, c.y, this.heightOf(c.unit));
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

  // A hardpoint of one of the player's ships was destroyed. With "Limit repeated hardpoint-loss announcements"
  // (Tweaks) on, each kind the player ticked (LOSS_GROUPS) is announced at most once in lossLimit.seconds across the
  // fleet, while big ships shed their batteries one by one; the kinds left unticked are always announced.
  hardpointLost(player, name, from, kind) {
    if (!(player && player === this.human)) return false;
    const L = this.lossLimit,
      group = lossGroup(String(kind || '').toUpperCase()).id;
    if (L.on && L.groups.has(group) && this.ctx) {
      const now = this.ctx.currentTime;
      if (now < (this.lossUntil.get(group) ?? 0)) return false;
      this.lossUntil.set(group, now + L.seconds);
    }
    return this.playFor(player, name, from);
  }

  isVoice(name) {
    const ev = name && db.sfx.get(String(name).trim().toUpperCase());
    return !!ev && (ev.bool('Is_Unit_Response_VO') || ev.bool('Is_HUD_VO') || ev.bool('Is_Ambient_VO') || ev.bool('Localize'));
  }

  playAt(player, name, x, y, from, placement) {
    if (!(name && db.sfx.get(String(name).trim().toUpperCase()))) return false;
    if (this.isVoice(name) && !(player && player === this.human)) return false;
    this.followNext = from || null;
    return this.play(name, x, y, activeLanguage, placement);
  }

  // xfade (seconds): the old track fades out and the new one fades in over that time. first: the track to begin with.
  setPlaylist(files, fade = false, once = false, xfade = 0, first = Math.floor(Math.random() * Math.max(1, files.length))) {
    this.musicMode = -1;
    this.musicEvent = null;
    this.musicGain = 1;
    this.fadeIn = this.fadeOut = Math.max(0, xfade);
    this.playlist = files.slice();
    this.once = once;
    this.playIndex = first;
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
    return this.musicVolume * this.masterVolume * this.musicGain * (this.musicSwell ?? 1);
  }

  // A live multiplier on the music (the Battlefront mode swells the battle music with the fight).
  setMusicSwell(k) {
    k = Math.max(0, Math.min(1, k));
    const was = this.musicSwell ?? 1;
    this.musicSwell = was + (k - was) * 0.05;
    const el = this.music;
    if (el && !el.fading && Math.abs(el.volume - this.musicLevel()) > 0.005) el.volume = this.musicLevel();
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
  // The battle falls silent for a moment.
  hush(seconds, share = 0.06) {
    if (!this.master) return;
    const { gain } = this.master,
      { currentTime } = this.ctx;
    gain.cancelScheduledValues(currentTime);
    gain.setTargetAtTime(this.masterVolume * share, currentTime, 0.03);
    gain.setTargetAtTime(this.masterVolume, currentTime + seconds, 0.01);
  }
  stopMusic() {
    for (const track of this.fadingOut) track.release();
    this.fadingOut.clear();
    if (this.music) {
      release(this.music);
      this.music = null;
    }
    this.playlist = [];
    this.musicMode = -1;
    this.musicEvent = null;
  }
}
