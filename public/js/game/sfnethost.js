// The host's side of sfnet.js: it runs the one real battle, seats pilots, and sends each page what it needs.
// Methods of SfNet (mixed in by sfnet.js); `this` is the SfNet.
import { execute } from './commands.js';
import { CHAT_MAX } from './netgame.js';
import { Player } from './sim.js';
import { notePast, seenDelay } from './sfhits.js';
import { crash } from './sfcrash.js';
import { packFarBolts } from './sffarbolts.js';
import { sfPilotsPerSide, SF_NET_FORMAT } from './sfmodes.js';
import { ASK_EVERY, FORWARD, HOLD, HOMING_ID, HYP, MOVE_FIRST, MOVE_MAX, MOVE_RATE, POSE_FRESH, REC, RELAY_SEATS, RESYNC_EVERY, STILL_AGAIN, STILL_SENDS, encodeRef, MODE_SHARES, modeFlat, packSnap, r1, r3, sentFlags, snapText, splitSnap, toB64, unitFlags, writeUnit } from './sfnetwire.js';
import { heroAbilityView } from './sfheroabilities.js';

// The shortest time between two chat lines from one joined page (seconds).
const CHAT_EVERY = 0.5;

export const hostMethods = {
  peerOf(p, name) {
    let P = this.peers.get(p);
    if (!P) this.peers.set(p, (P = { player: null, ready: false, focus: null, n: 0, defs: new Set(), name: '', notes: [] }));
    if (name) P.name = String(name).slice(0, 24);
    if (!P.player) P.player = this.world.players.find(x => x.peer === p) || null;
    return P;
  },

  hookHost() {
    const w = this.world,
      self = this;
    const updateEnd = w.updateEnd;
    w.updateEnd = function () {
      updateEnd.call(this);
      self.hostStep();
    };
    const kill = w.kill;
    w.kill = function (u, attacker) {
      const was = u.dead;
      kill.call(this, u, attacker);
      if (!was && u.dead && self.known.has(u.id)) {
        self.forget(u.id);
        self.events.push(['k', u.id, encodeRef(attacker) ?? null, r1(u.x), r1(u.y), r1(u.z || 0), u.sfNoRemains ? 1 : 0]);
      }
    };
    const destroyHardpoint = w.destroyHardpoint;
    w.destroyHardpoint = function (unit, hp, attacker) {
      const was = hp.alive;
      const r = destroyHardpoint.call(this, unit, hp, attacker);
      if (was && !hp.alive && self.known.has(unit.id)) self.events.push(['hd', unit.id, unit.hardpoints.indexOf(hp), encodeRef(attacker) ?? null]);
      return r;
    };
    const addShot = w.addShot;
    w.addShot = function (made) {
      if (made.from && !made.homing && !made.track) made.lag = self.pilotOf(made.from)?.delay || 0;
      const shot = addShot.call(this, made);
      if (self.anyReady() && self.shotOut(made) && (made.homing || made.track)) self.homing.set(made.id, shot);
      return shot;
    };
    // How each homing shot ends: on a ship, or not.
    const shotStruck = w.shotStruck;
    w.shotStruck = function (p, struck, x0, y0, z0) {
      const k = this.strikeAlong,
        hit = this._hitters[struck];
      shotStruck.call(this, p, struck, x0, y0, z0);
      if ((p.homing || p.track) && self.homing.has(p.id)) self.homingEnds.set(p.id, [x0 + (p.x - x0) * k, y0 + (p.y - y0) * k, z0 + (p.z - z0) * k, hit.id]);
    };
    const shotEnded = w.shotEnded;
    w.shotEnded = function (p) {
      if ((p.homing || p.track) && self.homing.has(p.id) && !self.homingEnds.has(p.id)) self.homingEnds.set(p.id, [p.x, p.y, p.z, 0]);
      shotEnded.call(this, p);
    };
    w.flownElsewhere = u => !!this.pilotOf(u);
    const pilotNote = w.pilotNote;
    w.pilotNote = function (u, kind, data) {
      pilotNote.call(this, u, kind, data);
      self.pilotOf(u)?.notes.push([kind, encodeRef(data) ?? null]);
    };
    const onEvent = w.onEvent;
    w.onEvent = (kind, data) => {
      onEvent(kind, data);
      if (FORWARD.has(kind) && this.anyReady()) this.events.push(['ev', kind, encodeRef(data) ?? null]);
    };
    // A pilot's own fighter goes where they fly it.
    const moves = w.fighterMoves,
      run = moves.run;
    moves.run = function (dt) {
      const list = run.call(this, dt);
      for (const u of list) self.posed(u);
      return list;
    };
    const moveFighters = w.moveFighters;
    w.moveFighters = function (dt) {
      moveFighters.call(this, dt);
      for (const P of self.peers.values()) {
        const u = P.flown;
        if (u && !u.dead && !u.hyper && u.netPose && !u.netPose.used) self.place(u, u.netPose);
      }
    };
    // A side's seats: one a squadron. A player who left gives theirs back to an AI pilot.
    const mode = w.starfighterMode;
    if (mode) {
      const left = mode.onPlayerLeft?.bind(mode);
      mode.onPlayerLeft = player => {
        left?.(player);
        this.unseat(player);
      };
    }
  },

  list() {
    const L = this.cfg.listing,
      mode = this.world.starfighterMode;
    if (!L || !this.session.setListing || this.game.over) return;
    const players = this.world.players.filter(p => p.id >= 0 && p.human && !p.left).length;
    // the battle being fought now (after a vote it can be another map or mode than the one the game was listed with)
    const S = this.game.setup || {};
    this.session.setListing({ ...L, map: S.mapFile || L.map, mode: S.starfighterMode || L.mode, started: true, players, slots: sfPilotsPerSide(mode?.kind, mode?.options) * 2 });
  },

  // The joined pilot who is flying `u`, if any.
  pilotOf(u) {
    for (const P of this.peers.values()) if (P.ready && P.flown === u) return P;
    return null;
  },

  get hostPeer() {
    return this.cfg.me ?? 0;
  },

  // The countdown to launch waits for the pilots whose pages are still loading, up to HOLD seconds. Everyone then has
  // the whole of it to choose a craft. Once it has started, it does not wait for a pilot who joins later.
  holdCountdown() {
    const mode = this.world.starfighterMode;
    if (!mode || this.held) return;
    const loading = this.world.players.filter(p => p.id >= 0 && p.human && !p.left && p.peer !== undefined && p.peer !== this.hostPeer && !this.peers.get(p.peer)?.ready).length;
    this.held = mode.matchLive || !loading || this.world.time >= HOLD;
    mode.preMatchWait = this.held ? 0 : loading;
  },

  anyReady() {
    for (const P of this.peers.values()) if (P.ready) return true;
    return false;
  },

  posed(u) {
    const pose = u.netPose;
    if (!pose || !u.fstate || this.world.time - pose.at > POSE_FRESH || !this.world.isPossessed(u)) return;
    u.fstate.battlefrontPose = { x: pose.x, y: pose.y, z: pose.z, heading: pose.heading, pitch: pose.pitch, roll: pose.roll, speed: pose.speed, flip: pose.flip };
    pose.used = true;
  },

  place(u, pose) {
    if (this.world.time - pose.at > POSE_FRESH) return;
    u.x = pose.x;
    u.y = pose.y;
    u.z = pose.z;
    u.heading = pose.heading;
    u.pitch = pose.pitch;
    u.roll = pose.roll;
    u.speed = pose.speed;
    pose.used = true;
  },

  shotOut(made) {
    if (!made.def || made.point || made.fuse || !made.target || made.target.spot) return false;
    const name = made.def.name;
    let d = this.defIds.get(name);
    if (d === undefined) {
      this.defIds.set(name, (d = this.defIds.size));
      this.events.push(['d', d, name]);
    }
    const t = made.target,
      hp = made.targetHp && t.hardpoints ? t.hardpoints.indexOf(made.targetHp) : -1;
    this.shots.push({
      from: made.from,
      missile: !!made.missile,
      alt: !!made.alt,
      x: made.x,
      y: made.y,
      r: [
        d,
        made.from?.id || 0,
        t.id || 0,
        hp,
        r1(made.x),
        r1(made.y),
        r1(made.z),
        r1(made.vx),
        r1(made.vy),
        r1(made.vz),
        r1(made.ox || 0),
        r1(made.oy || 0),
        r1(made.oz || 0),
        r1(made.aim?.x ?? 0),
        r1(made.aim?.y ?? 0),
        r1(made.aim?.z ?? 0),
        Math.round(made.reach || 0),
        r3(made.width || 0),
        r3(made.length || 0),
        r3(made.vfx || 1),
        // (32: fired at a point in space, a pilot's free aim or a dumbfire missile, not at a craft; 64: a Fleet Battle
        // lane ship's, World.shotStrike)
        (made.homing ? 1 : 0) | (made.missile ? 2 : 0) | (made.cover ? 4 : 0) | (made.shields ? 8 : 0) | (made.hull ? 16 : 0) | (t.free ? 32 : 0) | (made.laneBolt ? 64 : 0),
        made.cat,
        Math.round(made.damage || 0),
        r3(made.ion || 0),
        made.owner?.id ?? -1,
        made.homing || made.track ? made.id : 0,
        made.guide || 0,
        t.free ? r1(t.x) : 0,
        t.free ? r1(t.y) : 0,
        t.free ? r1(t.z || 0) : 0
      ]
    });
    return true;
  },

  // Where each homing shot is now, and (reliably) how each one that has ended since the last look did.
  homingOut() {
    if (!this.homing.size) return [];
    const live = new Set(),
      rows = [];
    for (const p of this.world.projectiles) {
      if (!(p.homing || p.track) || p.dead) continue;
      const id = p.id;
      if (!this.homing.has(id)) continue;
      live.add(id);
      rows.push({ x: p.x, y: p.y, r: [id, r1(p.x), r1(p.y), r1(p.z), r1(p.vx), r1(p.vy), r1(p.vz), p.target ? 1 : 0] });
    }
    for (const id of this.homing.keys()) {
      if (live.has(id)) continue;
      this.homing.delete(id);
      // (one with no end noted was shot down)
      const [x, y, z, hit] = this.homingEnds.get(id) || [];
      this.homingEnds.delete(id);
      this.events.push(x === undefined ? ['x', id] : ['x', id, r1(x), r1(y), r1(z), hit]);
    }
    return rows;
  },

  hostMessage(from, m) {
    if (!m || typeof m.k !== 'string') return;
    const P = this.peerOf(from);
    if (m.k === 'hello' || m.k === 'sf-side') {
      // (a battle that is won takes no more pilots: the page keeps asking, and the next battle answers)
      if (this.world.winner) return;
      const t = this.now();
      // (the answers of a password check follow the hello at once: net.js passwordAccepted counts the tries)
      if (m.login === undefined && m.proof === undefined && t - (P.asked?.[m.k] ?? -Infinity) < ASK_EVERY) return;
      (P.asked ||= {})[m.k] = t;
      return m.k === 'hello' ? this.hello(from, m, P) : this.seatFor(from, P, m.team);
    }
    if (m.k === 'sf-ready') {
      // (one from a page still on an earlier battle on this room)
      if (P.ready || m.ep >>> 0 !== this.battleId) return;
      if (!P.player) P.player = this.world.players.find(x => x.peer === from) || null;
      // (the battle's stream is for pilots with a seat, and the lobby's spectators)
      const S = this.game.setup || {};
      if (!P.player && !(S.spectators || S.net?.spectators || []).includes(from)) return;
      P.seq = 0;
      P.noBolts = !!m.nb;
      this.session.send(from, { ...this.rosterFor(P), q: 0 });
      P.ready = true;
      return;
    }
    if (m.k === 'sf-resync') {
      if (!P.ready) return;
      // a page that missed some of the battle's news: the whole battle again, numbered as the news it last had
      if (this.world.time - (P.resyncAt ?? -Infinity) < RESYNC_EVERY) return;
      P.resyncAt = this.world.time;
      // (the resync makes its ships anew, unseen until a snapshot shows them)
      P.still?.clear();
      this.session.send(from, { ...this.rosterFor(P), q: P.seq, re: 1 });
      return;
    }
    const player = P.player;
    if (!player || !P.ready) return;
    if (m.k === 'sf-in') this.input(P, player, m);
    else if (m.k === 'sf-crash') P.flown && P.flown.id === m.id && crash(this.world, P.flown, +m.v || 0, 0.4);
    else if (m.k === 'sf-spawn') execute(this.world, player, { c: 'sfSpawn', ship: String(m.ship || '').slice(0, 80) });
    else if (m.k === 'sf-chat') this.chat(player, m, P);
  },

  // A chat line from `player` (P, its page, when it is not the host's own): to every page in the battle and the host's,
  // or only to its own side's for a team line. A page sends at most one line every CHAT_EVERY seconds.
  chat(player, m, P = null) {
    const text = String(m?.text || '').trim().slice(0, CHAT_MAX);
    if (!player || !text) return;
    if (P) {
      const now = this.now() / 1000;
      if (now - (P.chatAt ?? -Infinity) < CHAT_EVERY) return;
      P.chatAt = now;
    }
    const team = !!m.team,
      hears = p => !!p && (!team || p.team === player.team),
      line = { k: 'sf-say', id: player.id, text, team };
    if (hears(this.game.human)) this.game.chatLine?.(player, text, team, player === this.game.human);
    for (const [peer, Q] of this.peers) if (Q.ready && Q.player && !Q.player.left && hears(Q.player)) this.send(peer, line);
  },

  input(P, player, m) {
    const w = this.world;
    const fin = v => (Number.isFinite(+v) ? +v : 0);
    if (Array.isArray(m.c)) P.focus = { x: fin(m.c[0]), y: fin(m.c[1]), z: fin(m.c[2]) };
    if (m.id === undefined) return;
    const id = fin(m.id);
    if (m.m === null || Array.isArray(m.m)) execute(w, player, { c: 'bfSteer', id, m: m.m === null ? null : m.m.slice(0, 24).map(fin) });
    const fid = w.possessedByPlayer?.get(player.id);
    const u = fid ? this.findUnit(fid) : null;
    P.flown = u && !u.dead ? u : null;
    if (m.t !== undefined) P.delay = seenDelay(P.delay, w.time, m.t);
    // (in hyperspace the jump moves the fighter, not its page)
    if (P.flown && !P.flown.hyper && Array.isArray(m.p) && m.p.length >= 7 && m.p.every(Number.isFinite)) {
      let [x, y, z, heading, pitch, roll, speed, flip] = m.p;
      // where a page says its fighter is: inside the map, and no further than a fighter could have flown since (the
      // moves of a page that sends often, or in bursts, share one budget)
      const u = P.flown,
        last = u.netPose && w.time - u.netPose.at < 1 ? u.netPose : null,
        from = last || { x: u.x, y: u.y, z: u.z || 0 };
      P.move = Math.min(MOVE_MAX, (P.move ?? MOVE_MAX) + MOVE_RATE * Math.max(0, w.time - (P.moveAt ?? w.time)));
      P.moveAt = w.time;
      const reach = last ? P.move : MOVE_FIRST,
        dx = x - from.x,
        dy = y - from.y,
        dz = z - from.z,
        d = Math.hypot(dx, dy, dz);
      if (d > reach) {
        const k = reach / d;
        x = from.x + dx * k;
        y = from.y + dy * k;
        z = from.z + dz * k;
      }
      if (last) P.move = Math.max(0, P.move - Math.min(d, reach));
      if (w.min && w.max) {
        x = Math.max(w.min.x - 2000, Math.min(w.max.x + 2000, x));
        y = Math.max(w.min.y - 2000, Math.min(w.max.y + 2000, y));
      }
      z = Math.max(-20000, Math.min(20000, z));
      speed = Math.max(0, Math.min(5000, speed));
      P.flown.netPose = { x, y, z, heading, pitch, roll, speed, flip: !!flip, at: w.time, used: false };
      P.focus = { x, y, z };
    }
  },

  findUnit(id) {
    const e = this.known.get(id);
    if (e) return e;
    for (const u of this.world.units) if (u.id === id) return u;
    return null;
  },

  // A player asking to join from the game list once the battle is on: the same checks as the lobby, then a side.
  hello(from, m, P) {
    const C = this.cfg;
    if ((C.version !== undefined && m.version !== C.version) || (C.data !== undefined && m.data !== C.data) || m.fmt !== SF_NET_FORMAT) {
      this.session.send(from, { k: 'refuse', why: "Your game version or game data differs from the host's." });
      setTimeout(() => this.session.kick(from), 300);
      return;
    }
    if (this.session.passwordAccepted && !this.session.passwordAccepted(from, m)) return;
    P.name = String(m.name || 'Player').slice(0, 24);
    this.session.admit?.(from);
    if (P.player) return this.sendStart(from, P);
    this.session.send(from, { k: 'sf-sides', sides: this.sides() });
  },

  sides() {
    const mode = this.world.starfighterMode,
      cap = sfPilotsPerSide(mode?.kind, mode?.options);
    return (mode?.teams || []).map(t => {
      const humans = this.world.players.filter(p => p.team === t && p.human && !p.left).length;
      return { label: t.factionName || 'Team ' + (t.id + 1), pilots: humans, cap, full: humans >= cap || !this.freeSeat(t) };
    });
  },

  freeSeat(team) {
    const st = this.world.starfighterMode?.teamState.get(team.id);
    if (!st) return null;
    // the side's commander (who owns its fleet ships) keeps flying it; any other AI pilot gives up their seat
    const bots = st.aiPilots.filter(p => !p.human && p !== st.owner);
    return bots[bots.length - 1] || null;
  },

  seatFor(from, P, want) {
    if (P.player) return this.sendStart(from, P);
    const mode = this.world.starfighterMode;
    if (!mode) return;
    // (pilots on the relay share what one room of it can carry)
    if (this.relayed(from)) {
      const onRelay = [...this.peers].filter(([p, Q]) => p !== from && Q.player && !Q.player.left && this.relayed(p)).length;
      if (onRelay >= RELAY_SEATS) {
        this.session.send(from, { k: 'refuse', why: 'This battle has no more room for players who cannot connect directly to the host.' });
        setTimeout(() => this.session.kick(from), 300);
        return;
      }
    }
    const sides = this.sides();
    let i = Number.isInteger(want) && sides[want] && !sides[want].full ? want : sides.findIndex(s => !s.full);
    if (i < 0) {
      this.session.send(from, { k: 'refuse', why: 'Both sides are full.' });
      setTimeout(() => this.session.kick(from), 300);
      return;
    }
    const team = mode.teams[i],
      st = mode.teamState.get(team.id),
      p = this.freeSeat(team);
    st.aiPilots = st.aiPilots.filter(x => x !== p);
    // what the AI pilot had in the air flies on for the side's commander
    for (const q of this.world.squads) if (q.player === p && !q.dead) {
      q.player = st.owner;
      for (const f of q.fighters) f.player = st.owner;
    }
    st.aiFighters = st.aiFighters.filter(q => q && !q.dead);
    p.human = true;
    p.left = false;
    p.peer = from;
    p.name = P.name || 'Pilot';
    const ps = mode.playerState.get(p.id);
    if (ps) Object.assign(ps, { bp: 0, score: 0, scoreAt: 0, assists: 0, capDmgAccum: 0, rearmAccum: 0, kills: 0, deaths: 0, hardpoints: 0, squad: null, respawnTimer: 0, needsPick: true, queuedShip: null, recentKills: [], lastShipKey: null });
    P.player = p;
    this.list();
    this.game.message?.(`${p.name} joined the battle.`, 'good');
    this.sendStart(from, P);
  },

  unseat(player) {
    const mode = this.world.starfighterMode,
      st = mode?.teamState.get(player.team?.id);
    if (!st || !player.human) return;
    player.human = false;
    player.peer = undefined;
    if (!st.aiPilots.includes(player)) st.aiPilots.push(player);
    // what the pilot had in the air flies on for the side's AI
    for (const q of this.world.squads)
      if (q.player === player && !q.dead) {
        q.direct = null;
        for (const f of q.fighters) if (f.direct) f.direct = null;
        if (!st.aiFighters.includes(q)) st.aiFighters.push(q);
      }
  },

  release(peer) {
    const P = this.peers.get(peer);
    this.peers.delete(peer);
    if (peer !== undefined) this.gone.add(peer);
    // a lobby pilot whose page never came up has no entry here: find their seat by peer
    const p = P?.player || this.world.players.find(x => x.human && x.peer === peer && x.id >= 0);
    if (!p) return;
    this.game.message?.(`${p.name} left the battle.`, 'bad');
    setTimeout(() => this.list(), 0);
    execute(this.world, p, { c: 'left' });
    // a player who left comes back as an AI pilot of their side (unseat, through onPlayerLeft)
    p.left = false;
  },

  // The battle as a joining page builds it: the host's set-up, with every pilot the battle has now.
  sendStart(from, P) {
    const { net, sfNet, ...rest } = this.game.setup;
    const setup = JSON.parse(JSON.stringify({ ...rest, direct: true }));
    setup.sfNetPlayers = this.playerRows(true);
    this.session.send(from, { k: 'start', late: 1, setup });
  },

  playerRows(full = false) {
    return this.world.players
      .filter(p => p.id >= 0)
      .map(p => (full ? { id: p.id, team: p.team.id, name: p.name, human: !!p.human, peer: p.peer ?? null, difficulty: p.difficulty, color: '#' + p.color.getHexString() } : [p.id, p.team.id, p.name, p.human ? 1 : 0, p.left ? 1 : 0, p.peer ?? -1]));
  },

  entityRec(e) {
    const w = this.world;
    if (e.fighters)
      return ['q', e.id, e.type.name, e.player?.id ?? -1, r1(e.x), r1(e.y), r3(e.heading || 0), e.fighters.filter(f => !f.dead).map(f => [f.id, f.type.name, f.member ?? 0]), e.heroLead ? [e.heroLead.type.name, e.heroLead.member] : 0];
    if (e.squad) return ['f', e.squad.id, e.id, e.type.name, e.member ?? 0, r1(e.x), r1(e.y), r3(e.heading || 0)];
    return ['u', e.id, e.type.name, e.player?.id ?? -1, r1(e.x), r1(e.y), r1(e.z || 0), r3(e.heading || 0), w.units.indexOf(e) < 0 ? 1 : 0];
  },

  // Ships and squadrons new to the battle since the last look (made by the mode, a squadron's replacements, ...).
  scanNew(out) {
    const w = this.world;
    for (const q of w.squads) {
      if (q.dead || this.known.has(q.id)) continue;
      out.push(this.entityRec(q));
      this.known.set(q.id, q);
      for (const f of q.fighters) if (!f.dead) this.known.set(f.id, f);
    }
    for (const u of w.units) {
      if (u.dead || this.known.has(u.id)) continue;
      if (u.squad && !this.known.has(u.squad.id)) continue;
      out.push(this.entityRec(u));
      this.known.set(u.id, u);
    }
  },

  scanGone(out) {
    for (const [id, e] of this.known)
      if (e.dead) {
        out.push(id);
        this.forget(id);
      }
  },

  // A ship or squadron the pages no longer have: no page needs to be told it is still.
  forget(id) {
    this.known.delete(id);
    for (const P of this.peers.values()) P.still?.delete(id);
  },

  rosterFor(P) {
    const w = this.world,
      c = [];
    for (const q of w.squads) if (!q.dead && this.known.has(q.id)) c.push(this.entityRec(q));
    for (const u of w.units) if (!u.dead && !u.squad && this.known.has(u.id)) c.push(this.entityRec(u));
    const flat = modeFlat(w.starfighterMode || {});
    return {
      k: 'sf-all',
      ep: this.battleId,
      t: w.time,
      me: P.player ? P.player.id : -1,
      pl: this.playerRows(),
      c,
      d: [...this.defIds].map(([n, i]) => [i, n]),
      m: [...flat].map(([k, v]) => [k, JSON.parse(v)]),
      f: this.flagsAll(),
      h: this.hardpointsAll(),
      ht: this.turretsAll(),
      W: w.winner ? w.winner.id : -1
    };
  },

  flagsAll() {
    const out = [];
    for (const [id, e] of this.known) if (!e.dead && !e.fighters) out.push([id, unitFlags(e)]);
    return out;
  },

  hpCode(u) {
    return u.hardpoints.map(h => (h.alive ? 1 + Math.round((Math.max(0, h.health) / (h.maxHealth || 1)) * 254) : 0));
  },

  // hpCode(u).join(), written out without the list
  hpText(u) {
    const list = u.hardpoints;
    let s = '';
    for (let i = 0; i < list.length; i++) {
      const h = list[i];
      if (i) s += ',';
      s += h.alive ? 1 + Math.round((Math.max(0, h.health) / (h.maxHealth || 1)) * 254) : 0;
    }
    return s;
  },

  // What each turret hardpoint (one the battle turns: sim.js turnTurretHardpoints) is aimed at, as pairs of its index
  // and its target's id (0: none), so the page turns its turrets as the battle does.
  turretCode(u) {
    const out = [];
    u.hardpoints.forEach((h, i) => {
      if (!h.turretPivot) return;
      const t = h.alive && h.target && !h.target.dead ? h.target : null;
      out.push(i, t && t.id !== undefined ? t.id : 0);
    });
    return out;
  },

  turretsAll() {
    const out = [];
    for (const [id, e] of this.known) if (!e.dead && e.hasTurretHardpoints) out.push([id, this.turretCode(e)]);
    return out;
  },

  hardpointsAll() {
    const out = [];
    for (const [id, e] of this.known) if (!e.dead && e.hardpoints?.length) out.push([id, this.hpCode(e)]);
    return out;
  },

  hostStep() {
    const w = this.world;
    this.holdCountdown();
    if (w.winner && this.cfg.listing && !this.unlisted) {
      // a battle that is over takes no more pilots
      this.unlisted = true;
      clearInterval(this.listTimer);
      this.session.setListing?.(null);
    }
    if (!this.anyReady()) {
      // nothing to tell anyone, but the pages that come will need to know what is already in the battle
      if (!this.primed) {
        this.primed = true;
        this.scanNew([]);
      }
      this.events.length = 0;
      this.shots.length = 0;
      this.homing.clear();
      this.homingEnds.clear();
      return;
    }
    notePast(w);
    if (w.time < this.snapAt && !(w.winner && !this.endSent)) return;
    this.snapAt = w.time + this.link.every;
    if (w.winner && !this.endSent) {
      this.endSent = true;
      // the ending (and how long it runs) goes with the news of the win, so the pages show the whole of it
      this.modeAt = 0;
    }
    const c = [],
      g = [];
    this.scanNew(c);
    this.scanGone(g);
    const msg = { k: 'sf-e', t: w.time };
    const homing = this.homingOut();
    if (c.length) msg.c = c;
    if (g.length) msg.g = g;
    if (this.events.length) msg.e = this.events.splice(0);
    if (w.time >= this.modeAt) {
      this.modeAt = w.time + this.link.mode;
      // (MODE_SHARES: each side's and pilot's fields every few times, the mode's own each time; all of them once the
      // battle is won, for its ending's tallies)
      const flat = w.winner
          ? modeFlat(w.starfighterMode || {})
          : modeFlat(w.starfighterMode || {}, (this.modeShare = (this.modeShare + 1) % MODE_SHARES), MODE_SHARES),
        diff = [];
      for (const [k, v] of flat)
        if (this.modeSent.get(k) !== v) {
          this.modeSent.set(k, v);
          diff.push([k, JSON.parse(v)]);
        }
      if (diff.length) msg.m = diff;
      const pl = JSON.stringify(this.playerRows());
      if (pl !== this.plSent) {
        this.plSent = pl;
        msg.pl = JSON.parse(pl);
      }
      msg.W = w.winner ? w.winner.id : -1;
    }
    {
      // (each ship's marks, hardpoints and turrets are looked over every link.flags seconds: a share of the ships at
      // each snapshot, by id, so that no one step looks over them all)
      const shares = Math.max(1, Math.round(this.link.flags / Math.max(this.link.every, w.stepDt || 1 / 30))),
        share = (this.flagShare = (this.flagShare + 1) % shares);
      const f = [],
        h = [],
        ht = [];
      for (const [id, e] of this.known) {
        // (a Hero's ability is told at the next snapshot, not up to half a second on: some must be answered at once)
        if (e.dead || e.fighters || (id % shares !== share && (e.sfHeroOn === undefined || this.heroSent.get(id) === e.sfHeroOn))) continue;
        if (e.sfHeroOn !== undefined) this.heroSent.set(id, e.sfHeroOn);
        // (a ship's first look goes over all its fields, to warn of a mark on no list: sfnetwire.js)
        if (!this.flagSent.has(id)) unitFlags(e);
        const flags = {},
          s = sentFlags(e, flags);
        if (this.flagSent.get(id) !== s) {
          this.flagSent.set(id, s);
          f.push([id, JSON.parse(JSON.stringify(flags))]);
        }
        if (e.hardpoints?.length) {
          const hs = this.hpText(e);
          if (this.hpSent.get(id) !== hs) {
            this.hpSent.set(id, hs);
            h.push([id, this.hpCode(e)]);
          }
          if (e.hasTurretHardpoints) {
            const ts = this.turretCode(e).join();
            if (this.turretSent.get(id) !== ts) {
              this.turretSent.set(id, ts);
              ht.push([id, this.turretCode(e)]);
            }
          }
        }
      }
      if (!share)
        for (const id of this.flagSent.keys()) if (!this.known.has(id)) this.flagSent.delete(id), this.heroSent.delete(id), this.hpSent.delete(id), this.turretSent.delete(id);
      if (f.length) msg.f = f;
      if (h.length) msg.h = h;
      if (ht.length) msg.ht = ht;
    }
    const reliable = msg.c || msg.g || msg.e || msg.m || msg.pl || msg.f || msg.h || msg.ht || msg.W >= 0 ? msg : null;
    const shots = this.shots.splice(0);
    for (const [peer, P] of this.peers) {
      if (!P.ready) continue;
      // what their torpedoes are down to (a Hangar may be re-arming them)
      const ammo = P.flown?.fstate?.torpAmmo;
      if (ammo !== undefined && (ammo !== P.ammo || P.flown !== P.armed)) {
        P.ammo = ammo;
        P.armed = P.flown;
        P.notes.push(['ammo', ammo]);
      }
      // and a Hero's abilities, as each starts, ends or is ready again (the page counts down the rest itself)
      const abs = P.flown && !P.flown.dead ? heroAbilityView(P.flown) : [],
        abKey = abs.length ? P.flown.id + '|' + abs.map(a => a[0] + (a[2] > 0 ? '+' : a[3] > 0 ? '-' : '')).join() : '';
      if (abKey !== (P.abKey || '')) {
        P.abKey = abKey;
        P.notes.push(['ab', [this.world.time, abs.map(a => [a[0], a[1], +a[2].toFixed(2), +a[3].toFixed(2), a[4]])]]);
      }
      const notes = P.notes.length ? { k: 'sf-n', n: P.notes.splice(0) } : null,
        snap = this.snapshotFor(P, shots, homing);
      // (through the relay, the step's messages go as one, in the order they are read)
      const news = reliable && { ...reliable, q: (P.seq = (P.seq || 0) + 1) };
      if (this.relayed(peer)) {
        const bolts = snap.fb ? packFarBolts(snap.t, snap.fb).map(b => ({ k: 'sf-fb', B: toB64(b) })) : [];
        this.send(peer, { k: 'sf-b', b: [news, notes, snapText(snap), ...bolts].filter(Boolean) });
        continue;
      }
      if (news) this.send(peer, news);
      if (notes) this.send(peer, notes);
      this.sendSnap(peer, snap);
    }
  },

  relayed(peer) {
    return this.session.linkMode?.(peer) === 'relay';
  },

  send(peer, msg) {
    if (this.countBytes) this.sentBytes += JSON.stringify(msg).length;
    this.session.send(peer, msg);
  },

  // A snapshot, on the fast channel as bytes (net.js sends the message instead where they cannot go), in as many
  // parts as it takes to fit (splitSnap).
  sendSnap(peer, snap) {
    for (const part of splitSnap(snap, this.link.part)) {
      const bytes = packSnap(part);
      if (this.countBytes) this.sentBytes += bytes.length;
      this.session.sendBytes(peer, bytes, () => snapText(part));
    }
    // (far ships' bolts after it, in parts that fit as the snapshot's do)
    if (snap.fb)
      for (const bytes of packFarBolts(snap.t, snap.fb, this.link.part)) {
        if (this.countBytes) (this.sentBytes += bytes.length), (this.boltBytes = (this.boltBytes || 0) + bytes.length);
        this.session.sendBytes(peer, bytes, () => ({ k: 'sf-fb', B: toB64(bytes) }));
      }
  },

  // A ship's shot as a far bolt (sffarbolts.js packFarBolts): it flies to its target's hull, or as far as it can.
  farBolt(r) {
    const t = this.known.get(r[2]),
      reach = r[16] || 0,
      stop = t && !t.dead ? Math.min(reach || Infinity, Math.max(0, Math.hypot(t.x - r[4], t.y - r[5], (t.z || 0) - r[6]) - (t.hitRadius || 0) * 0.5)) : reach;
    return [r[4], r[5], r[6], r[7], r[8], r[9], stop, r[0], r[17], r[18], r[19]];
  },

  snapshotFor(P, shots, homing = []) {
    const w = this.world,
      F = P.focus,
      far2 = this.link.far ** 2,
      ship2 = this.link.shipShots ** 2,
      bolt2 = P.noBolts ? 0 : (this.link.bolts || 0) ** 2,
      bolts = [],
      // (how far from the page's camera, in 3D)
      d2 = F ? (o, z = o.z) => (o.x - F.x) ** 2 + (o.y - F.y) ** 2 + ((z || 0) - (F.z || 0)) ** 2 : () => 0,
      n = P.n++,
      every = this.link.farEvery,
      flown = P.flown,
      list = [];
    // (now and then every still ship again, and the dead ones forgotten)
    if (P.n % STILL_AGAIN === 0) P.still?.clear();
    for (const e of this.known.values()) {
      if (e.dead || e.fighters || e === flown) continue;
      // a still ship this page already has, unchanged, needs nothing more: sent STILL_SENDS times (the fast channel may
      // lose any one), again on a hit, and again every STILL_AGAIN snapshots
      if (!e.hyper && !e.isFighter && e.speed === 0 && !e.hardpoints?.length && P.still?.get(e.id) === e.health + '|' + e.shield + '|' + STILL_SENDS) continue;
      // ships bigger than a fighter turn and drift slowly: a third of the snapshots is plenty, as for far fighters (each
      // its own third, by its id, so every snapshot carries a share of them)
      if ((n + e.id) % every !== 0 && !e.hyper && (!e.isFighter || d2(e) > far2)) continue;
      list.push(e);
    }
    // the pilot's own fighter: its hull, shields and jump (where it is, is theirs)
    if (flown && !flown.dead) list.push(flown);
    // (written into one buffer kept for it, that only grows: what is sent is copied out of it at once, sendSnap)
    if (!this.snapBuf || this.snapBuf.byteLength < list.length * (REC + HYP)) {
      this.snapBuf = new ArrayBuffer(Math.ceil(list.length * 1.25 + 64) * (REC + HYP));
      this.snapView = new DataView(this.snapBuf);
    }
    const buf = this.snapBuf,
      dv = this.snapView;
    let o = 0;
    for (const e of list) {
      o += writeUnit(dv, o, e);
      if (!e.isFighter && !e.hyper && e.speed === 0) {
        const still = P.still || (P.still = new Map()),
          key = e.health + '|' + e.shield,
          had = still.get(e.id),
          n = had?.startsWith(key + '|') ? Math.min(STILL_SENDS, +had.slice(key.length + 1) + 1) : 1;
        still.set(e.id, key + '|' + n);
      }
    }
    const out = [];
    for (const s of shots) {
      // (their own guns they fire themselves; their torpedoes and other alternate fire are the host's)
      if (s.from && s.from === flown && !s.r[HOMING_ID] && !s.missile && !s.alt) continue;
      const far = d2(s, s.r[6]),
        ship = s.from && !s.from.isFighter;
      if (far > far2 || (far > ship2 && ship && !(flown && s.r[2] === flown.id))) {
        // (a ship's bolt past that, near enough, only to be seen: sffarbolts.js)
        if (bolt2 && ship && !s.missile && !s.alt && far <= bolt2) bolts.push(this.farBolt(s.r));
        continue;
      }
      out.push(s.r);
    }
    const msg = { k: 'sf-s', t: w.time, u: new Uint8Array(buf, 0, o) };
    if (out.length) msg.s = out;
    if (bolts.length) msg.fb = bolts;
    const near = homing.filter(s => d2(s, s.r[3]) < far2);
    if (near.length) msg.h = near.map(s => s.r);
    return msg;
  },
};
