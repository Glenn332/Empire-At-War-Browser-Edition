// The joined page's side of sfnet.js: its copy of the host's battle, kept in step and drawn a little behind, and
// the pilot's own craft and controls. Methods of SfNet (mixed in by sfnet.js); `this` is the SfNet.
import { addHeat, gunsLocked, isGun, lockGuns } from './sfheat.js';
import { db, particleFile } from '../gamedata.js';
import { CHAT_MAX } from './netgame.js';
import { encodeDirectState } from './spacebattlehooks.js';
import { Player, HYPER, LOGIC_FPS, directState, projectileEffects } from './sim.js';
import { slipRate } from './sfslip.js';
import { guideOrdnance } from './sfordnance.js';
import { crash } from './sfcrash.js';
import { heroSync, showSeismic } from './sfheroabilities.js';
import { fireSound, weaponFireSound } from './weaponswap.js';
import { sfGunPitch, sfGunReach, sfGunSound, sfOrdnanceSound, sfShipSound } from './sfvoice.js';
import { normalizeFighterStats, normalizeLaunched, rosterForFaction } from './sfstats.js';
import { sfShipGrowth } from './sfshipscale.js';
import { BOLTS_BYTES, FarBolts } from './sffarbolts.js';
import { preparedType } from './sfcraftstock.js';
import { poleFlipped } from './unitposes.js';
import { ANG, BUTTON_SLOTS, HOST_QUIET, HYP, INPUT_EVERY, MATE_FAR, MATE_NEAR, REC, RELAY_INPUT_SLOWER, SNAP, SPREAD_OF, decodeRef, fromB64, lerpA, r1, r3, unpackSnap } from './sfnetwire.js';

// How much of the change in the squadmates' shift (pose) is taken each step.
const MATE_EASE = 0.2;

// (reliableInTurn: news making more ships than this makes them over several frames, this many ms of a frame)
const CREATE_AT_ONCE = 24,
  CREATE_MS = 6;

// What the copy's own step may run of the simulation's methods (World), besides those hookClient puts in their place.
// Any other does nothing there, and the console says so once: a new method is off until it is put here on purpose.
// Only for what shows the battle, or flies the pilot's own craft: what changes the battle is the host's. (What the
// host's news runs, and what the page's screens ask, is not part of the step.)
export const COPY_RUNS = new Set([
  // the step itself, and who is where
  'updateBegin', 'updateSome', 'updateEnd', 'updateHyper', 'hyperSound', 'leaveMap', 'removeUnit', 'dogRemove', 'dogGrid',
  'moveFighters', 'updateVisibility', 'markViewCells', 'viewGrid', 'viewFogged', 'viewerSees', 'sfHidden',
  'audible', 'canSee', 'isPossessed', 'setPossessed', 'decayAttackers', 'nextAttackerDecay', 'tickBonuses',
  // the pilot's craft: how it flies and what it fires
  'updateFighter', 'flight', 'pursuit', 'matchSpeed', 'sideCruise', 'sideError', 'marketOf', 'sfFighter',
  'sfSelfHeal', 'sfNoRepair', 'updateHeal', 'showHealFeedback', 'ionFieldAt', 'inField', 'fieldsNear', 'inIonStorm', 'updateFields', 'randomHardpoint',
  'sfFireWeapons', 'sfFireFighter', 'fireFighterSingle', 'firePlayerHardpointLasers',
  'fireAiHardpointLasers', 'sfFighterHardpoints', 'updatePlayerAutoTurret', 'sfMainLaser', 'sfMainLaserSound', 'sfAiGunWait', 'fixedScatter', 'canShoot', 'inCone', 'inConeFrom', 'hpInCone',
  'arcOf', 'inArc', 'restricted', 'fireConeOf', 'hullAimAt', 'pickHardpoint', 'nearestHardpoint', 'nearestOf',
  'launchPoint', 'launch', 'firedOn', 'sfPulseDone', 'spendShot', 'beam',
  // shots in flight, what they strike, and how that looks and sounds (damage is put back, hookClient)
  'addShot', 'showProjectile', 'revealPendingShots', 'projectileImpact', 'alignShotRows', 'updateProjectiles', 'seekTarget', 'seekTake', 'jammed', 'shotEnded', 'shotFliesOn',
  'shotHidden', 'shotStore', 'shotStrike', 'shotStruck', 'makeHitGrid', 'shotsReach', 'sortFriendHitters', 'fileHitters', 'fileEveryHitter', 'razable', 'cullOf',
  'meshStep', 'meshStepNormal', 'sceneryStepNormal', 'areaDamage', 'blastHit', 'blastSurface', 'delayed', 'applyDamage',
  'damageProxies', 'damageRate', 'defenseOf', 'healthVoice', 'ionHit', 'ionImmune', 'noteIon'
]);
const toldOff = new Set();

export const clientMethods = {
  // Off in the copy's step: every method of the simulation that is not in COPY_RUNS and has no place-holder.
  limitCopy() {
    const w = this.world,
      self = this;
    this.stepping = 0;
    for (let p = Object.getPrototypeOf(w); p && p !== Object.prototype; p = Object.getPrototypeOf(p))
      for (const k of Object.getOwnPropertyNames(p)) {
        const f = Object.getOwnPropertyDescriptor(p, k).value;
        if (k === 'constructor' || k === 'update' || typeof f !== 'function' || COPY_RUNS.has(k) || Object.hasOwn(w, k)) continue;
        w[k] = function (...a) {
          if (!self.stepping || self.applying) return f.apply(this, a);
          if (toldOff.has(k)) return;
          toldOff.add(k);
          console.warn(`Starfighter net: ${k} does not run on a joined page (sfnetclient.js COPY_RUNS)`);
        };
      }
    // (the page runs a step in these three parts, over more than one frame)
    for (const k of ['updateBegin', 'updateSome', 'updateEnd']) {
      const f = w[k];
      w[k] = function (...a) {
        self.stepping++;
        try {
          return f.apply(this, a);
        } finally {
          self.stepping--;
        }
      };
    }
    // (what the page does as it hears of something is not the step's)
    let heard = null;
    const hear = f => (heard = f && ((...a) => self.offStep(() => f(...a))));
    hear(w.onEvent);
    Object.defineProperty(w, 'onEvent', { configurable: true, enumerable: true, get: () => heard, set: hear });
  },

  offStep(fn) {
    const was = this.stepping;
    this.stepping = 0;
    try {
      return fn();
    } finally {
      this.stepping = was;
    }
  },

  hookClient() {
    const w = this.world,
      self = this;
    w.netCopy = true;
    // The copy makes nothing on its own: what is in the battle comes from the host.
    const spawn = w.spawn;
    w.spawn = function (...a) {
      return self.applying ? spawn.apply(this, a) : null;
    };
    const kill = w.kill;
    w.kill = function (u, attacker) {
      if (!self.applying) return;
      self.withoutMode(() => kill.call(this, u, attacker));
    };
    const destroyHardpoint = w.destroyHardpoint;
    w.destroyHardpoint = function (unit, hp, attacker) {
      if (!self.applying) return;
      return self.withoutMode(() => destroyHardpoint.call(this, unit, hp, attacker));
    };
    // A shot that strikes on the copy shows its hit (sparks, the shield's flash), but what it did is the host's to say,
    // and so is what a pilot hears of it (a hit marker for a hit that did not count would be a lie).
    w.pilotNote = () => {};
    w.onCrash = (u, speed) => u.id === w.possessedEntityId && this.session.send(0, { k: 'sf-crash', id: u.id, v: Math.round(speed) });
    const damage = w.damage;
    w.damage = function (target, amount, opts) {
      if (self.applying) return damage.call(this, target, amount, opts);
      const keep = { health: target.health, shield: target.shield, hp: target.hardpoints?.map(h => h.health), st: target.statuses?.length };
      const armor = self.withoutMode(() => damage.call(this, target, amount, opts));
      target.health = keep.health;
      target.shield = keep.shield;
      if (keep.hp) target.hardpoints.forEach((h, i) => (h.health = keep.hp[i]));
      // An ion hit does stall the pilot's own fighter (it is flown here, so its stun has to be here too); on any other
      // ship, which the copy does not step, a status would never run out.
      if (keep.st !== undefined && target.statuses.length > keep.st && !this.isPossessed(target)) target.statuses.length = keep.st;
      return armor;
    };
    const ionStun = w.ionStun;
    w.ionStun = function (u, d) {
      if (self.applying || this.isPossessed(u)) return ionStun.call(this, u, d);
    };
    for (const k of ['respawnDue', 'tickRepairs', 'losingTeamBonus', 'checkOverrun', 'checkVictory']) w[k] = () => {};
    w.autoTimer = Infinity;
    w.updateSquad = () => {};
    // (a ship still jumping in fires too, and those shots come from the host like any other)
    w.arrivalFire = () => {};
    const updateUnit = w.updateUnit;
    w.updateUnit = function (u, dt) {
      if (this.isPossessed(u) && u.fstate) updateUnit.call(this, u, dt);
    };
    const updateBegin = w.updateBegin;
    w.updateBegin = function (dt) {
      self.offStep(() => self.clientTick(dt));
      w.autoTimer = Infinity;
      updateBegin.call(this, dt);
    };
    const mode = w.starfighterMode;
    if (mode) {
      mode.update = () => {};
      mode.onUnitKilled = () => {};
      mode.onCapitalDamaged = () => {};
      mode.onHardpointDestroyed = () => {};
      mode.spawnPlayerSquadron = (player, ship) => {
        this.session.send(0, { k: 'sf-spawn', ship });
        return { ok: true };
      };
    }
    this.limitCopy();
  },

  withoutMode(fn) {
    const w = this.world,
      sf = w.starfighterMode;
    w.starfighterMode = null;
    const aside = w.sfModeAside;
    w.sfModeAside = sf || aside; // (what still holds with the mode set aside: sim.js sfFighter)
    try {
      return fn();
    } finally {
      w.starfighterMode = sf;
      w.sfModeAside = aside;
    }
  },

  apply(fn) {
    this.applying++;
    try {
      return fn();
    } finally {
      this.applying--;
    }
  },

  find() {
    const w = this.world;
    return (this.finder ||= {
      entity: id => this.byId.get(id) || null,
      player: id => w.players.find(p => p.id === id) || null,
      team: id => w.teams.find(t => t.id === id) || null
    });
  },

  clientMessage(m) {
    if (!m || typeof m.k !== 'string') return;
    // (kept for the scoreboard, which may not be up yet when the host moves on)
    if (m.k === 'sfNextMatch') this.nextMatch = m;
    else if (m.k === 'kicked') this.hostGone('The host removed you from the game.');
    else if (m.k === 'sf-all') {
      // (the whole of an earlier battle on this room, come late)
      if (m.ep >>> 0 !== this.battleId) return;
      // (news still being made belongs to the battle this replaces)
      if (!this.ready || m.re) this.held = null;
      if (!this.ready) this.roster(m);
      else if (m.re) this.resync(m);
    } else if (!this.ready) return;
    else if (m.k === 'sf-e') {
      // (news the host numbered: one missing, and this page asks for the whole battle again)
      if (m.q !== undefined && this.seq !== undefined) {
        // (news this page has had already, come late the other way after the link moved, or from before a resync)
        if (m.q <= this.seq) return;
        if (this.resyncing) return this.askResync();
        if (m.q !== this.seq + 1) {
          this.resyncing = true;
          this.resyncAsked = -Infinity;
          return this.askResync();
        }
        this.seq = m.q;
      }
      this.reliableInTurn(m);
    }
    else if (m.k === 'sf-s') {
      // (a snapshot as a message: its bytes in base64)
      const snap = typeof m.B === 'string' ? unpackSnap(fromB64(m.B).buffer) : null;
      if (snap) this.snapshot(snap);
    }
    else if (m.k === 'sf-n') this.notes(m.n || []);
    else if (m.k === 'sf-say') {
      const p = this.world.players.find(x => x.id === m.id);
      if (p && typeof m.text === 'string') this.game.chatLine?.(p, m.text.slice(0, CHAT_MAX), !!m.team, p === this.game.human);
    }
    // (far ships' bolts as a message: their bytes in base64)
    else if (m.k === 'sf-fb' && typeof m.B === 'string') this.clientBytes(fromB64(m.B).buffer);
    else if (m.k === 'sf-b' && Array.isArray(m.b)) for (const x of m.b.slice(0, 4)) if (x?.k !== 'sf-b') this.clientMessage(x);
  },

  // A snapshot sent as bytes.
  clientBytes(buf) {
    if (buf instanceof ArrayBuffer && buf.byteLength && new Uint8Array(buf, 0, 1)[0] === BOLTS_BYTES) return this.ready && !this.cfg.inWorker && (this.world.sfFarBolts ||= new FarBolts(this)).add(buf);
    const m = this.ready && unpackSnap(buf);
    if (m) this.snapshot(m);
  },

  // What the host says happened to this page's pilot.
  notes(list) {
    const w = this.world,
      F = this.find();
    for (const [kind, data] of list) {
      const u = this.byId.get(w.possessedEntityId);
      if (kind === 'ammo') {
        if (u?.fstate) u.fstate.torpAmmo = data;
        if (this.game.ui) this.game.ui.torpAmmo = data;
        continue;
      }
      // The host's word on this pilot's Hero abilities: [its time, [kind, label, active left, wait, whole wait], ...]
      // (sfheroabilities.js heroAbilityView), counted down from there.
      if (kind === 'ab') {
        if (this.game.ui && Array.isArray(data) && Array.isArray(data[1])) this.game.ui.heroAbilityNote = { at: w.time, list: data[1].slice(0, 4) };
        continue;
      }
      // The host's word that its guns have overheated, when this page has not worked it out already.
      if (kind === 'sbfGunsHot') {
        if (u?.fstate && !gunsLocked(u, w.time)) lockGuns(u, w.time);
        continue;
      }
      // Their alternate fire went off: when it is ready again, and its heat.
      if (kind === 'sbfAlt') {
        if (u?.fstate) {
          u.fstate.altCd = data.wait;
          if (data.heat) addHeat(u, w.time, data.heat);
        }
        continue;
      }
      if (kind === 'sbfTorp' && u?.fstate) {
        u.fstate.torpAmmo = data.ammo;
        u.fstate.torpCd = data.reload;
      }
      w.onEvent?.(kind, decodeRef(data, F));
    }
  },

  // The battle as it is when this page comes in: who is in it, every ship, the mode, and which pilot is ours.
  roster(m) {
    if (this.ready) return;
    const w = this.world;
    this.players(m.pl);
    const keep = new Set();
    this.apply(() => {
      // what the copy made itself while loading (the map's starting forces): only the map's own scenery that the
      // host's battle still has stays, under the host's id
      const local = w.units.filter(u => !u.dead && !u.squad);
      for (const r of m.c || []) {
        if (r[0] === 'u') {
          const [, id, name, , x, y] = r;
          let best = null,
            bd = 40;
          for (const u of local) {
            if (keep.has(u) || u.type.name !== name) continue;
            const d = Math.hypot(u.x - x, u.y - y);
            if (d < bd) {
              bd = d;
              best = u;
            }
          }
          if (best) {
            keep.add(best);
            this.bind(id, best);
            continue;
          }
        }
        this.create(r, keep);
      }
      for (const u of [...w.units]) if (!u.dead && !keep.has(u)) this.drop(u);
      for (const q of [...w.squads]) if (!q.dead && !keep.has(q)) {
        q.dead = true;
        for (const f of q.fighters) this.drop(f);
      }
    });
    for (const [i, n] of m.d || []) this.defs.set(i, db.type(n));
    this.modeApply(m.m || []);
    this.flags(m.f || []);
    this.hardpoints(m.h || []);
    this.turrets(m.ht || []);
    this.winner(m.W);
    this.hostT = m.t;
    this.recvAt = this.now();
    this.clock = m.t - this.delay;
    this.me = m.me;
    this.seq = m.q;
    this.ready = true;
    this.session.quietFor = 0;
    this.onReady?.(m.me);
    this.claimSquad();
  },

  // The squadron the host has in the air for this page's pilot, when the page is flying nothing: one the host launched
  // before the page came in (a battle that went on without waiting longer for a page still loading: its sfPlayerSpawned
  // went only to the pages already in), or whose news was in what a resync replaced. Looked for once the page has the
  // battle and whenever the host's word on the mode comes in, as the squadron may reach the page a snapshot after the
  // roster. The page takes it as the host's sfPlayerSpawned would have had it do, once, and only one it was never told
  // of (one it was told of and let go, as at the end of the battle, stays let go).
  claimSquad() {
    const w = this.world,
      me = w.players.find(p => p.id === this.me),
      ps = me && w.starfighterMode?.playerState?.get(me.id),
      sq = ps?.squad;
    if (!sq || sq.dead || sq === this.claimed || sq === this.toldOf || !sq.fighters?.some(f => !f.dead) || w.winner) return;
    if (this.game.ui?.direct && !this.game.ui.direct.dead) return;
    this.claimed = sq;
    const entry = rosterForFaction(me.team?.factionName || me.factionName).find(r => r.key === ps.lastShipKey) || null;
    w.onEvent('sfPlayerSpawned', { player: me, squad: sq, entry });
  },

  askResync() {
    const t = this.now();
    if (t - this.resyncAsked < 2000) return;
    this.resyncAsked = t;
    this.session.send(0, { k: 'sf-resync' });
  },

  // The whole battle again, after this page missed some of the host's news: what it lacks is made, what the host no
  // longer has goes, and the rest is set as the host has it.
  resync(m) {
    const has = new Set();
    for (const r of m.c || []) {
      if (r[0] === 'q') {
        has.add(r[1]);
        for (const f of r[7] || []) has.add(f[0]);
      } else has.add(r[1]);
    }
    this.players(m.pl);
    for (const [i, n] of m.d || []) this.defs.set(i, db.type(n));
    this.apply(() => {
      for (const r of m.c || []) {
        this.create(r);
        // a squadron this page has: the craft of it this page lacks
        const q = r[0] === 'q' && this.byId.get(r[1]);
        if (q?.fighters) for (const [fid, name, member] of r[7] || []) if (!this.byId.has(fid)) this.create(['f', r[1], fid, name, member, r[4], r[5], r[6]]);
        // (and whose it is now: a seat taken or left in the news this page missed hands it over)
        const owner = q?.fighters && this.world.players.find(x => x.id === r[3]);
        if (owner && q.player !== owner) {
          q.player = owner;
          for (const f of q.fighters) f.player = owner;
        }
      }
      for (const [id, e] of [...this.byId]) {
        if (has.has(id)) continue;
        this.byId.delete(id);
        this.track.delete(id);
        if (e.dead) continue;
        if (e.fighters) {
          e.dead = true;
          for (const f of e.fighters) this.drop(f);
        } else this.drop(e);
      }
    });
    this.modeApply(m.m || []);
    this.flags(m.f || []);
    this.hardpoints(m.h || []);
    this.turrets(m.ht || []);
    this.winner(m.W);
    this.seq = m.q;
    this.resyncing = false;
    this.claimSquad();
  },

  players(rows) {
    const w = this.world;
    for (const r of rows || []) {
      const [id, teamId, name, human, left, peer] = r;
      let p = w.players.find(x => x.id === id);
      if (!p) {
        const team = w.teams.find(t => t.id === teamId);
        if (!team) continue;
        p = w.addPlayer(new Player(id, team, { human: !!human, credits: 0, name }));
      }
      p.name = name;
      p.human = !!human;
      p.left = !!left;
      p.peer = peer >= 0 ? peer : undefined;
    }
  },

  bind(id, e) {
    if (e.id !== id) {
      if (this.byId.get(e.id) === e) this.byId.delete(e.id);
      e.id = id;
    }
    this.byId.set(id, e);
  },

  drop(u) {
    if (u.dead && !u.obj?.parent) return;
    u.dead = true;
    this.world.removeUnit(u);
    if (u.squad) u.squad.fighters = u.squad.fighters.filter(f => f !== u);
  },

  // A ship or squadron the host's battle has: made on the copy with the host's ids.
  create(r, keep = null) {
    const w = this.world,
      F = this.find();
    if (r[0] === 'q') {
      const [, id, name, pid, x, y, h, fighters, hero = 0] = r;
      if (this.byId.has(id)) return;
      const type = db.type(name),
        player = F.player(pid) || w.neutral;
      if (!type) return;
      const q = w.spawn(type, player, x, y, h);
      if (!q) return;
      this.bind(id, q);
      // (each craft flies as the host's does: a joined pilot's own at the modes' pace, not the game's)
      q.heroLead = hero && db.type(hero[0]) ? { type: db.type(hero[0]), member: hero[1] } : null;
      for (const f of q.fighters) {
        normalizeLaunched(f);
        this.unseen(f);
      }
      keep?.add(q);
      const want = new Map(fighters.map(([fid, , member]) => [member, fid]));
      for (const f of [...q.fighters]) {
        const fid = want.get(f.member);
        if (fid === undefined) this.drop(f);
        else {
          want.delete(f.member);
          this.bind(fid, f);
          keep?.add(f);
        }
      }
      // fighters the host's squadron has that this one did not make (its replacements)
      for (const [member, fid] of want) {
        const rec = fighters.find(f => f[0] === fid);
        const f = q.launch?.(rec[1], member, x, y, h);
        if (f) {
          normalizeLaunched(f);
          this.unseen(f);
          this.bind(fid, f);
          keep?.add(f);
        }
      }
    } else if (r[0] === 'f') {
      const [, sid, id, name, member, x, y, h] = r;
      const q = this.byId.get(sid);
      if (!q || this.byId.has(id) || !q.launch) return;
      const f = q.launch(name, member, x, y, h);
      if (f) {
        normalizeLaunched(f);
        this.bind(id, f);
        this.unseen(f);
      }
    } else if (r[0] === 'u') {
      const [, id, name, pid, x, y, z, h] = r;
      if (this.byId.has(id)) return;
      const type = db.type(name);
      if (!type) return;
      const u = w.spawn(type, F.player(pid) || w.neutral, x, y, h);
      if (!u) return;
      u.z = z;
      normalizeFighterStats(u);
      this.unseen(u);
      this.bind(id, u);
      keep?.add(u);
    }
  },

  // A ship made on the copy is not drawn until the host says where it is (it may be at the start of its jump).
  unseen(u) {
    if (this.world.modelOpts?.headless || !u.obj) return;
    u.netUnseen = true;
    u.obj.scale.setScalar(1e-4);
    u.obj.updateMatrix();
  },

  seen(u) {
    u.netUnseen = false;
    if (u.hyper && !u.hyper.shown) return;
    u.obj?.scale.setScalar(u.scale);
    u.obj?.updateMatrix();
  },

  // News that makes many ships at once (a Fleet Battle going live makes some 160, and a big reinforcement wave its
  // own) makes them over several frames, at most CREATE_MS of each (clientTick). News after it waits behind it, in
  // order, so nothing refers to a ship not made yet; a snapshot meanwhile passes over the ships still to come.
  // (Ships known ahead have their models built before they come: sfcraftstock.js.)
  // Only ships not prepared ahead count: a Fleet Battle's opening (its models built, and their shaders and pools
  // readied, in the Hangar: sfcraftstock.js) is made at once, so go-live shows when the battle goes live.
  reliableInTurn(m) {
    if (!this.held?.length && !(this.unprepared(m.c) > CREATE_AT_ONCE)) return this.reliable(m);
    (this.held ||= []).push(m);
    this.makeHeld();
  },

  unprepared(list) {
    if (!list || list.length <= CREATE_AT_ONCE) return 0;
    let n = 0;
    for (const r of list) if (!preparedType(db.type(r[0] === 'f' ? r[3] : r[2]))) n++;
    return n;
  },

  makeHeld() {
    const end = performance.now() + CREATE_MS;
    while (this.held?.length) {
      const m = this.held[0];
      if (m.c?.length) {
        this.apply(() => {
          while (m.c.length && performance.now() < end) this.create(m.c.shift());
        });
        if (m.c.length) return;
      }
      this.held.shift();
      this.reliable(m);
      if (performance.now() >= end) return;
    }
  },

  reliable(m) {
    this.apply(() => {
      for (const r of m.c || []) this.create(r);
      for (const id of m.g || []) {
        const e = this.byId.get(id);
        this.byId.delete(id);
        this.track.delete(id);
        if (!e || e.dead) continue;
        if (e.fighters) {
          e.dead = true;
          for (const f of e.fighters) this.drop(f);
        } else this.drop(e);
      }
    });
    if (m.pl) this.players(m.pl);
    if (m.m) this.modeApply(m.m);
    if (m.f) this.flags(m.f);
    if (m.h) this.hardpoints(m.h);
    if (m.ht) this.turrets(m.ht);
    for (const ev of m.e || []) this.event(ev);
    if (m.W !== undefined) this.winner(m.W);
    if (m.m) this.claimSquad();
  },

  winner(id) {
    const w = this.world;
    if (!(id >= 0) || w.winner) return;
    w.winner = w.teams.find(t => t.id === id) || null;
    // (a page that came in after the win, or missed the news of it, has no gameover event coming: without one it would
    // never open the scoreboard, nor follow the host to the next battle)
    if (w.winner) this.overDue ??= { winner: w.winner };
  },

  event(ev) {
    const w = this.world,
      F = this.find();
    if (ev[0] === 'd') this.defs.set(ev[1], db.type(ev[2]));
    else if (ev[0] === 'k') {
      const u = this.byId.get(ev[1]);
      this.byId.delete(ev[1]);
      this.track.delete(ev[1]);
      if (!u || u.dead) return;
      if (ev.length > 5 && !w.isPossessed(u)) {
        u.x = ev[3];
        u.y = ev[4];
        u.z = ev[5];
      }
      if (ev[6]) u.sfNoRemains = true;
      this.apply(() => w.kill(u, decodeRef(ev[2], F)));
    } else if (ev[0] === 'hd') {
      const u = this.byId.get(ev[1]),
        hp = u?.hardpoints?.[ev[2]];
      if (hp && hp.alive) this.apply(() => w.destroyHardpoint(u, hp, decodeRef(ev[3], F)));
    } else if (ev[0] === 'x') {
      const [, id, x, y, z, hit] = ev,
        p = this.homers.get(id);
      this.homers.delete(id);
      if (!p || p.dead) return;
      p.dead = true;
      if (p.hidden) return;
      if (x === undefined) return void w.fx.hit(p.x, p.y, p.z, 10); // (shot down)
      const u = this.byId.get(hit);
      if (u && !u.dead && u.player?.team !== p.team) {
        const armor = w.damage(u, p.damage, { damageType: p.damageType, attacker: p.owner, from: p.from, shields: p.shields, hull: p.hull, x, y, z, proj: p.def });
        w.projectileImpact(p, u, armor, x, y, z);
      } else w.fx.hit(x, y, z, 24, p.fx && p.fx.hit);
    } else if (ev[0] === 'ev') {
      const data = decodeRef(ev[2], F);
      if (ev[1] === 'gameover') {
        if (data?.winner && !w.winner) w.winner = data.winner;
        return void (this.overDue ??= data || {});
      }
      if (ev[1] === 'sfSeismic') return void (data && showSeismic(w, data));
      // (the opening waits for the next snapshot, which has the jumps of the ships it watches)
      if (ev[1] === 'sfOpening') this.openingDue = data;
      // (one this page took when it came in: claimSquad)
      else if (ev[1] === 'sfPlayerSpawned' && data?.squad && data.squad === this.claimed) return;
      else {
        if (ev[1] === 'sfPlayerSpawned' && data?.squad && data.player?.id === this.me) this.toldOf = data.squad;
        w.onEvent(ev[1], data);
      }
    }
  },

  modeApply(diff) {
    const mode = this.world.starfighterMode;
    if (!mode) return;
    const F = this.find();
    for (const [path, v] of diff) {
      const parts = path.split('|');
      if (parts.length === 1) {
        if (path === 'teamState' || path === 'playerState') {
          // which sides or pilots there are: keep those, add the new ones
          const map = mode[path] instanceof Map ? mode[path] : (mode[path] = new Map());
          const keys = new Set(v);
          for (const k of [...map.keys()]) if (!keys.has(k)) map.delete(k);
          for (const k of v) if (!map.has(k)) map.set(k, {});
        } else mode[path] = decodeRef(v, F);
        continue;
      }
      const [name, key, field] = parts,
        map = mode[name] instanceof Map ? mode[name] : (mode[name] = new Map()),
        k = Number.isNaN(+key) ? key : +key;
      let entry = map.get(k);
      if (!entry) map.set(k, (entry = {}));
      entry[field] = decodeRef(v, F);
    }
    // (the fog round Deep Strike's target is lifted for the raiders here too)
    mode.syncReveal?.();
    // (and in a Fleet Battle its pilot can fly as high as everyone else)
    mode.bf2Leash?.();
    // (and in the other modes as low and high as a big ship or the target reaches)
    mode.applyZLeash?.();
  },

  flags(list) {
    const F = this.find();
    for (const [id, f] of list) {
      const u = this.byId.get(id);
      if (!u) continue;
      for (const k of Object.keys(f)) u[k] = decodeRef(f[k], F);
    }
  },

  hardpoints(list) {
    for (const [id, code] of list) {
      const u = this.byId.get(id);
      if (!u?.hardpoints) continue;
      code.forEach((c, i) => {
        const h = u.hardpoints[i];
        if (!h) return;
        if (c === 0) {
          // gone before this page saw it go: no explosion
          if (h.alive) {
            h.alive = false;
            h.health = 0;
          }
        } else h.health = ((c - 1) / 254) * h.maxHealth;
      });
    }
  },

  // The host's turret hardpoints' targets (sfnethost.js turretCode): the page turns those turrets toward them itself,
  // as the battle does (clientTick), so the drawn barrels point where the battle's shots leave them.
  turrets(list) {
    for (const [id, code] of list) {
      const u = this.byId.get(id);
      if (!u?.hardpoints) continue;
      for (let k = 0; k + 1 < code.length; k += 2) {
        const h = u.hardpoints[code[k]];
        if (h) h.target = code[k + 1] ? this.byId.get(code[k + 1]) || null : null;
      }
      this.turning.add(u);
    }
  },

  snapshot(m) {
    if (m.t > this.hostT) {
      this.hostT = m.t;
      this.recvAt = this.now();
    }
    // (the display delay goes by when each step's snapshot comes: its first part)
    if (!m.p) this.adaptDelay(m.t);
    const bytes = m.u,
      dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let o = 0;
    while (o + REC <= bytes.length) {
      const id = dv.getUint32(o),
        fl = dv.getUint8(o + 26),
        len = REC + (fl & 1 ? HYP : 0);
      if (o + len > bytes.length) break;
      let T = this.track.get(id);
      if (!T) {
        // a snapshot that overtook the news of a ship's end makes no new track
        const u = this.byId.get(id);
        if (!u) {
          o += len;
          continue;
        }
        this.track.set(id, (T = { u, s: [], last: null, posed: null }));
      }
      if (T.last && m.t <= T.last.t) {
        o += len;
        continue;
      }
      // (a track keeps its last SNAP.keep: the oldest is written over with the newest)
      const s = T.s.length >= SNAP.keep ? T.s.shift() : { t: 0, x: 0, y: 0, z: 0, h: 0, p: 0, r: 0, v: 0, hp: 0, sh: 0, fl: 0, hf: 0, tx: 0, ty: 0, th: 0, hl: 0 };
      if (T.posed === s) T.posed = null;
      s.t = m.t;
      s.x = dv.getFloat32(o + 4);
      s.y = dv.getFloat32(o + 8);
      s.z = dv.getFloat32(o + 12);
      s.h = dv.getInt16(o + 16) / ANG;
      s.p = dv.getInt16(o + 18) / ANG;
      s.r = dv.getInt16(o + 20) / ANG;
      s.v = dv.getUint16(o + 22) / 4;
      s.hp = dv.getUint8(o + 24) / 255;
      s.sh = dv.getUint8(o + 25) / 255;
      s.fl = fl;
      o += REC;
      if (fl & 1) {
        s.hf = dv.getFloat32(o);
        s.tx = dv.getFloat32(o + 4);
        s.ty = dv.getFloat32(o + 8);
        s.th = dv.getInt16(o + 12) / ANG;
        s.hl = dv.getUint16(o + 14) / 50;
        o += HYP;
      }
      T.s.push(s);
      T.last = s;
      this.jump(id, s);
    }
    // (the battle's opening, once the ships coming in are in their jumps here: sfcinema.js picks its shots from them)
    if (this.openingDue) {
      const d = this.openingDue;
      this.openingDue = null;
      this.world.onEvent('sfOpening', d);
    }
    for (const r of m.s || []) this.shot(r);
    for (const [id, x, y, z, vx, vy, vz, locked] of m.h || []) {
      const p = this.homers.get(id);
      if (!p || p.dead) continue;
      // (most of the way there at once, so a small correction is not seen as a jump)
      p.x += (x - p.x) * 0.6;
      p.y += (y - p.y) * 0.6;
      p.z += (z - p.z) * 0.6;
      p.vx = vx;
      p.vy = vy;
      p.vz = vz;
      p.quiet = 0;
      if (!locked) p.target = p.targetHp = null;
    }
    for (const [id, p] of this.homers) if (p.dead || p.quiet >= 1.4) this.homers.delete(id);
  },

  // A ship in its hyperspace jump flies the jump on the copy (updateHyper), from where the host's is in it.
  jump(id, s) {
    const u = this.byId.get(id);
    if (!u || u.dead) return;
    if (!(s.fl & 1)) return;
    // (the copy is drawn this.delay behind the host: an arrival that far less along, a departure that far less gone,
    // held or not, so a jump never steps back when its hold ends)
    const out = !!(s.fl & 2),
      h = u.hyper,
      // (a slipspace passage runs slower, by the size of the ship: sfslip.js)
      f = Math.max(0, Math.min(HYPER.frames - 1e-3, s.hf + this.delay * LOGIC_FPS * (h ? slipRate(u) : 1) * (out ? 1 : -1)));
    if (!h || !!h.out !== out) {
      // one the copy has flown to its end already is not flown again from a late snapshot
      if (out ? u.netLeft : u.netArrived) return;
      if (out) u.netLeft = true;
      else u.netArrived = true;
      // (an arrival shows once the copy's own jump is that far along, not when the host's is)
      u.hyper = { f, tx: s.tx, ty: s.ty, h: s.th, shown: out || f >= HYPER.show, out };
      if (!u.hyper.shown && u.obj && !this.world.modelOpts?.headless) {
        u.obj.scale.setScalar(1e-4);
        u.obj.updateMatrix();
      }
    } else if (Math.abs(h.f - f) > 3) h.f = f;
    // (the jump itself is flat: only the host knows how high it is)
    if (u.hyper) u.z = s.z;
    // (held as long as the host's is, and this.delay more; one held with no end in sight, a moment at a time)
    if (u.hyper) u.hyper.holdUntil = s.fl & 4 ? this.world.time + (s.hl > 0 ? s.hl + this.delay : 0.3) : 0;
  },

  shot(r) {
    const w = this.world,
      [d, fromId, tid, hpIdx, x, y, z, vx, vy, vz, ox, oy, oz, ax, ay, az, reach, width, length, vfx, fl, cat, damage, ion, ownerId, homingId = 0, guide = 0, px = 0, py = 0, pz = 0] = r;
    const def = this.defs.get(d),
      target = fl & 32 ? { ...(this.freeSpot ||= directState().spot), x: px, y: py, z: pz } : this.byId.get(tid),
      from = fromId ? this.byId.get(fromId) || null : null;
    if (!def || !target || target.dead) return;
    let D = this.shotInfo.get(def);
    if (!D) {
      const col = def.vec('Projectile_Laser_Color', [255, 255, 255, 255]);
      D = {
        blastRange: def.num('Projectile_Blast_Area_Range', 0),
        blastDamage: def.num('Projectile_Blast_Area_Damage', 0),
        damageType: def.str('Damage_Type'),
        turn: def.num('Max_Rate_Of_Turn', 0) * LOGIC_FPS * (Math.PI / 180),
        scan: def.num('Projectile_Max_Scan_Range', 0),
        r: col[0] / 255,
        g: col[1] / 255,
        b: col[2] / 255,
        life: def.num('Projectile_Max_Lifetime', 0),
        end: particleFile(def.str('Projectile_Lifetime_Detonation_Particle'))
      };
      this.shotInfo.set(def, D);
    }
    const owner = w.players.find(p => p.id === ownerId) || from?.player || w.neutral;
    const made = {
      id: -(this.shotN = (this.shotN || 0) + 1),
      def,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      speed: Math.hypot(vx, vy, vz),
      cat,
      target,
      targetHp: hpIdx >= 0 ? target.hardpoints?.[hpIdx] || null : null,
      ox,
      oy,
      oz,
      sx: x,
      sy: y,
      sz: z,
      aim: { x: ax, y: ay, z: az },
      flown: 0,
      reach,
      fall: 0,
      team: owner.team,
      path: null,
      damage,
      mult: 1,
      blastRange: D.blastRange,
      blastDamage: D.blastDamage,
      ion,
      damageType: D.damageType,
      owner,
      from,
      cover: !!(fl & 4),
      remote: homingId > 0,
      shields: !!(fl & 8),
      hull: !!(fl & 16),
      homing: !!(fl & 1),
      turn: D.turn,
      scan: D.scan,
      vfx,
      width,
      length,
      fx: projectileEffects(def),
      r: D.r,
      g: D.g,
      b: D.b,
      missile: !!(fl & 2),
      laneBolt: !!(fl & 64),
      life: D.life,
      end: D.end,
      age: 0,
      fxs: null,
      fxSeen: 0
    };
    if (guide) guideOrdnance(made, guide);
    const shot = w.addShot(made);
    shot.hidden = w.shotHidden ? w.shotHidden(shot) : false;
    if (homingId) this.homers.set(homingId, shot);
    // (a craft or ship whose weapons are hardpoints, as most of a mod's are, is heard by the hardpoint's own sound)
    const hp = from?.hardpoints?.find(h => h.proj === def);
    if (made.missile && from && w.viewerSees(from)) {
      const sfx = from.isFighter ? sfOrdnanceSound(from.type, def, hp) : sfGunSound(hp ? sfShipSound(from.type, hp) : fireSound(from.type, def), def);
      if (sfx) {
        w.audio.play(sfx, x, y, undefined, { z, reach: sfShipGrowth(from) * sfGunReach(sfx) });
      }
    } else if (from && !made.missile && from.id !== w.possessedEntityId && w.audible(x, y, from.player)) {
      // A gun's report, as the host's battle plays it: once for a burst (its bolts come one by one).
      if (!(from.netSfxAt > w.time - 0.08)) {
        from.netSfxAt = w.time;
        // (a craft's main laser that is none of its hardpoints' is heard by its guns')
        const sfx = sfGunSound(
          (hp ? (from.isFighter ? weaponFireSound : sfShipSound)(from.type, hp) : from.weapon?.fireSfx || fireSound(from.type, def)) ||
            (from.isFighter && from.hardpoints?.find(h => h.isWeapon && h.fireSfx && isGun(h.proj))?.fireSfx),
          def
        );
        if (sfx) {
          w.audio.playFrom(from, sfx, x, y, { z, reach: sfShipGrowth(from) * sfGunReach(sfx), pitch: sfGunPitch(from, sfx) });
        }
      }
    }
  },

  // The display delay: two snapshots' gap, and as much again as the arrivals spread (the latest against the earliest,
  // each against the host's clock), so a snapshot that comes late is still in hand when it is drawn. It rises at once
  // and falls slowly.
  adaptDelay(t) {
    const a = this.arrivals;
    a.push(this.now() / 1000 - t);
    if (a.length > SPREAD_OF) a.shift();
    if (a.length < 8) return;
    const sorted = [...a].sort((x, y) => x - y),
      spread = sorted[Math.floor(sorted.length * 0.9)] - sorted[0],
      want = Math.max(this.link.delay, Math.min(SNAP.most, this.link.wait + spread));
    this.delay = want > this.delay ? want : this.delay + (want - this.delay) * 0.05;
  },

  // Each step of the copy: its clock, where each ship is at that time, and what the pilot is doing.
  clientTick(dt) {
    if (this.held?.length) this.makeHeld();
    // (the end of the battle, told once, from the copy's first step on: a page told while it still loads would take its
    // battle for one that was left, and never finish loading)
    if (this.overDue && !this.toldOver) {
      this.toldOver = true;
      this.world.onEvent('gameover', this.overDue);
    }
    if (this.clock === null) return;
    const est = this.hostT + (this.now() - this.recvAt) / 1000 - this.delay;
    this.clock += dt;
    if (Math.abs(est - this.clock) > SNAP.drift) this.clock = est;
    else this.clock += (est - this.clock) * Math.min(1, dt * 2);
    this.pose();
    this.world.sfAhead = this.clock - this.world.time;
    heroSync(this.world);
    for (const u of this.turning) {
      if (u.dead || !this.byId.has(u.id)) this.turning.delete(u);
      else if (u.hasTurretHardpoints) u.turnTurretHardpoints(dt);
    }
    this.sendInput();
    this.hostQuiet();
  },

  // A banner while the host has sent no snapshot for HOST_QUIET, gone when one comes (net.js ends the battle if the
  // host has left for good).
  hostQuiet() {
    const N = this.game.ui?.sfNotices;
    if (!N) return;
    const quiet = !this.game.over && !this.world.winner && this.now() - this.recvAt > HOST_QUIET;
    if (quiet === !!this.quietShown) return;
    this.quietShown = quiet;
    if (quiet) N.show('banner', { title: 'LOST CONTACT WITH THE HOST', subtitle: 'WAITING FOR IT TO COME BACK', hostQuiet: true }, 1e9);
    else N.lists.banner = N.lists.banner.filter(n => !n.hostQuiet);
  },

  pose() {
    const w = this.world,
      c = this.clock,
      flown = this.byId.get(w.possessedEntityId),
      mates = flown && !flown.dead ? flown.squad : null;
    // The pilot's squadmates fly with the host's copy of the pilot's craft, which is behind it here: they are drawn
    // shifted by how far (mateShift), so the squadron flies together on this page too. Not through the pilot's jump,
    // where the jump has them all; and less for a squadmate further from that copy (MATE_NEAR, MATE_FAR).
    if (flown?.hyper) this.mateShift = null;
    const shift = mates && this.mateShift,
      near2 = MATE_NEAR * MATE_NEAR;
    for (const T of this.track.values()) {
      const u = T.u;
      if (!u || u.dead || !T.s.length) continue;
      // (b: the first snapshot at or after the clock, else the newest; a: the one before b. Their times only rise, and
      // the clock is near the newest, so the search runs from the newest back.)
      const S = T.s;
      let i = S.length - 1,
        a,
        b;
      if (S[i].t < c) a = b = S[i];
      else {
        while (i > 0 && S[i - 1].t >= c) i--;
        b = S[i];
        a = S[i > 0 ? i - 1 : 0];
      }
      // Past the newest news, a ship sent less often than every snapshot (ships, far fighters) goes on as it was going,
      // for at most one more gap between its news, instead of stopping until the next.
      if (c > b.t && a === b && S.length > 1) a = S[S.length - 2];
      const same =
        a === b ||
        (a.x === b.x &&
          a.y === b.y &&
          a.z === b.z &&
          a.h === b.h &&
          a.p === b.p &&
          a.r === b.r &&
          a.v === b.v &&
          a.hp === b.hp &&
          a.sh === b.sh &&
          a.fl === b.fl);
      const needShift = !!(shift && u.squad === mates);
      if (same && T.posed === b && !u.netUnseen && !needShift && !u.hyper && u !== flown && !w.isPossessed(u)) {
        if (u.maxHealth > 0) u.health = Math.max(b.hp > 0 ? 1e-3 : 0, b.hp * u.maxHealth);
        if (u.maxShield > 0) u.shield = b.sh * u.maxShield;
        continue;
      }
      const k = b.t > a.t ? Math.max(0, Math.min(2, (c - a.t) / (b.t - a.t))) : 1,
        n = k < 0.5 ? a : b;
      if (u.netUnseen) this.seen(u);
      if (u.maxHealth > 0) u.health = Math.max(n.hp > 0 ? 1e-3 : 0, n.hp * u.maxHealth);
      if (u.maxShield > 0) u.shield = n.sh * u.maxShield;
      // The pilot's own craft has been hit when the newest news has less hull or shields than the last did. This page
      // flies it, and a hit ends its cruising (sfcruise.js). (An ion storm takes shields without a hit.)
      if (w.isPossessed(u)) {
        const now = S[S.length - 1];
        if (T.hp > now.hp + 1e-6 || (T.sh > now.sh + 1e-6 && !w.inIonStorm(u))) u.lastHitTime = w.time;
        T.hp = now.hp;
        T.sh = now.sh;
      }
      // the pilot's own fighter is where they fly it (how far the host's copy is behind it is kept for the squadmates),
      // and one in its jump where the jump has it
      if (u === flown && !u.hyper && !(b.fl & 1)) {
        const hx = a.x + (b.x - a.x) * k,
          hy = a.y + (b.y - a.y) * k,
          hz = a.z + (b.z - a.z) * k;
        // (eased step to step: the host's copy is drawn from news that comes unevenly, and an unsmoothed shift shakes
        // the squadmates beside the pilot)
        const m = this.mateShift,
          sx = u.x - hx,
          sy = u.y - hy,
          sz = (u.z || 0) - hz;
        this.mateShift = m
          ? { x: m.x + (sx - m.x) * MATE_EASE, y: m.y + (sy - m.y) * MATE_EASE, z: m.z + (sz - m.z) * MATE_EASE, hx, hy, hz }
          : { x: sx, y: sy, z: sz, hx, hy, hz };
      }
      if (u.hyper || w.isPossessed(u)) {
        T.posed = null;
        continue;
      }
      // (a page's jump can end a moment before the host's does in the news: a place on the way in, far behind it, is
      // not where it is now)
      if (b.fl & 1) {
        T.posed = null;
        continue;
      }
      if (a.fl & 1) a = b;
      u.x = a.x + (b.x - a.x) * k;
      u.y = a.y + (b.y - a.y) * k;
      u.z = a.z + (b.z - a.z) * k;
      if (needShift) {
        const d2 = (u.x - shift.hx) ** 2 + (u.y - shift.hy) ** 2 + (u.z - shift.hz) ** 2,
          sk = d2 <= near2 ? 1 : Math.max(0, (MATE_FAR - Math.sqrt(d2)) / (MATE_FAR - MATE_NEAR));
        u.x += shift.x * sk;
        u.y += shift.y * sk;
        u.z += shift.z * sk;
      }
      // (over the top of a loop the two poses can be written different ways round: unitposes.js poleFlipped)
      if (poleFlipped(a.h, a.p, b.h, b.p)) {
        u.heading = lerpA(a.h + Math.PI, b.h, k);
        u.pitch = lerpA((a.p >= 0 ? Math.PI : -Math.PI) - a.p, b.p, k);
        u.roll = lerpA(a.r + Math.PI, b.r, k);
      } else {
        u.heading = lerpA(a.h, b.h, k);
        u.pitch = lerpA(a.p, b.p, k);
        u.roll = lerpA(a.r, b.r, k);
      }
      u.speed = a.v + (b.v - a.v) * k;
      T.posed = same && !needShift ? b : null;
    }
  },

  // What the pilot does goes to the host: their controls, and where their fighter is. A press of a button goes
  // reliably and at once; the stick and the pose 30 times a second on the fast link.
  sendInput() {
    const now = this.now();
    const ui = this.game.ui,
      e = ui?.direct,
      D = ui?.ctl,
      cam = this.game.renderer?.camera?.position;
    const msg = { k: 'sf-in' };
    if (cam) msg.c = [Math.round(cam.x), Math.round(cam.y), Math.round(cam.z)];
    // the time in the host's battle that this page is showing
    if (this.clock !== null) msg.t = r3(this.clock);
    let reliable = false;
    if (e && !e.dead && D) {
      const enc = encodeDirectState(e, D);
      if (enc) {
        msg.id = enc.id;
        msg.m = enc.m;
        const lead = e.isSquad ? e.fighters.find(f => !f.dead) : e;
        if (lead) msg.p = [r1(lead.x), r1(lead.y), r1(lead.z || 0), r3(lead.heading || 0), r3(lead.pitch || 0), r3(lead.roll || 0), r1(lead.speed || 0), lead.flip ? 1 : 0];
        const buttons = enc.m ? BUTTON_SLOTS.map(i => enc.m[i]).join() + '|' + enc.m[3] : '-';
        if (buttons !== this.lastButtons) {
          this.lastButtons = buttons;
          reliable = true;
        }
        this.flying = enc.id;
      }
    } else if (this.flying) {
      // let go of the craft
      msg.id = this.flying;
      msg.m = null;
      this.flying = 0;
      this.lastButtons = '';
      reliable = true;
    }
    const every = msg.m ? INPUT_EVERY * 1000 * (this.session.linkMode?.(0) === 'relay' ? RELAY_INPUT_SLOWER : 1) : 500;
    if (!reliable && now - this.inAt < every - 1) return;
    this.inAt = now;
    if (!reliable && this.session.sendFast) this.session.sendFast(0, msg);
    else this.session.send(0, msg);
  },
};
