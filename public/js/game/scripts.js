import { applyEraGlobals, unitGlobal } from './battleera.js';
import { isFighterFlight } from './sim.js';
import { hintedObjects, shipPassengers } from './tacticalobjects.js';
import { loadFengari, LuaVM, LuaRef, Multi, engineLacksMethod } from '../lua.js';
import { db, typeHasProperty } from '../gamedata.js';
import { tacticalCost } from './tacticalrules.js';
import { fetchText, simulationFiles } from '../vfs.js';
import { requiredBy, scriptIndex } from './scriptfiles.js';
import { useAbility, recharge } from './abilities.js';
import { orderMove, orderAttack, orderGuard, orderStop } from './orders.js';
import { loadSpaceBrain, SpaceMind, target as mindTarget } from './spacebrain.js';
import { Plans } from './aiplans.js';
import { seedSim, simRandom } from './simrandom.js';
import { namedSet } from './priorities.js';
import { aidebug as D, who, group, targetOf, nameOf } from '../aidebug.js';
import { installBattlePersistence } from './tacticalsave.js';
import { tacticalPower } from './galacticforces.js';
import { SpecialWeapon } from './superweapon.js';
import { ModeHost } from './modehost.js';
import { SIDES, sideShare } from './shieldsides.js';
import { isEffectType, wreckScripts } from './scriptobjects.js';

const settable = (o, k) => {
  for (let p = o; p; p = Object.getPrototypeOf(p)) {
    const d = Object.getOwnPropertyDescriptor(p, k);
    if (d) return !!(d.set || d.writable);
  }
  return true;
};
const NATIVES =
  'Find_Hint Story_Event Create_Thread Find_Object_Type Find_All_Objects_Of_Type Find_Player Transition_Cinematic_Camera_Key Create_Generic_Object Lock_Controls Find_First_Object Spawn_Unit Set_Cinematic_Target_Key Set_Cinematic_Camera_Key Suspend_AI Fade_Screen_In Find_All_Objects_With_Hint Transition_Cinematic_Target_Key Add_Radar_Blip Find_Nearest Start_Cinematic_Camera End_Cinematic_Camera Start_Cinematic_Mode End_Cinematic_Mode Letter_Box_Out Fade_Screen_Out Letter_Box_In Remove_Radar_Blip Set_Hint_At_Object Remove_Hint_At_Object Point_Camera_At Transition_To_Tactical_Camera EvaluatePerception Cancel_Fast_Forward FindTarget Allow_Localized_SFX Get_Story_Plot Get_Game_Mode FindDeadlyEnemy Create_Cinematic_Transport Assemble_Fleet Stop_All_Music Remove_All_Text Stop_All_Speech Cinematic_Zoom Resume_Mode_Based_Music Project_By_Unit_Range Weather_Audio_Pause Find_Marker FindPlanet Do_End_Cinematic_Cleanup Spawn_From_Reinforcement_Pool Promote_To_Space_Cinematic_Layer Set_Cinematic_Environment Play_Bink_Movie Find_Best_Local_Threat_Center Purge_Goals Reinforce_Unit Resume_Hyperspace_In Scroll_Camera_To Play_Music Enable_Distance_Fog Evaluate_In_Galactic_Context Stop_Bink_Movie Find_Nearest_Space_Field Start_Cinematic_Space_Retreat StringCompare Find_Path Zoom_Camera GiveDesireBonus Play_Lightning_Effect Is_Multiplayer_Mode Master_Volume_Restore Force_Weather Apply_Markup DumpCallStack Rotate_Camera_By WaitForStarbase EvaluateTypeList Add_Objective Get_Most_Defended_Position Remove_Planet_Highlight Add_Planet_Highlight Spawn_Special_Weapon MessagBox _MessagePopup _OuputDebug _ScriptMessage'.split(
    ' '
  );

const LEVELS = { easy: 'Easy', medium: 'Normal', hard: 'Hard' };
const lead = e => (e && e.isSquad ? e.fighters[0] : e);
const scriptMarkers = w => {
  if (w.scriptMarkers) return w.scriptMarkers();
  const out = [];
  for (const list of w.mapObjects?.values() || []) for (const o of list) if (o?.mapMarker && !o.dead) out.push(o);
  for (const o of w.upgradeObjects || []) if (!o.dead) out.push(o);
  for (const o of w.scriptObjects || []) if (!o.dead) out.push(o);
  for (const o of shipPassengers(w)) out.push(o);
  return out;
};
const body = e => (e && !e.isSquad && e.members ? e.members[0] : lead(e));
function shouldSwitch(u, t) {
  if (!u || !u.type || !t || !t.type || t.dead) return false;
  const P = u.type.list('Projectile_Types').map(n => db.type(n));
  if (P.length < 2) return false;
  const shielded = t.maxShield > 0 && t.shield > 0;
  const armor = shielded
    ? (t.shieldArmor ?? t.type.str('Shield_Armor_Type'))
    : typeof t.armor === 'string'
      ? t.armor
      : t.type.str('Armor_Type');
  const score = p =>
    p && p.bool(shielded ? 'Projectile_Does_Shield_Damage' : 'Projectile_Does_Hitpoint_Damage', true)
      ? p.num('Projectile_Damage', 0) * db.damageMod(p.str('Damage_Type'), armor)
      : 0;
  const cur = u.weaponIndex || 0,
    now = score(P[cur]);
  return P.some((p, i) => i !== cur && score(p) > now);
}
const HARM_FADE = 6;
const gone = e => !e || e.dead || (e.isSquad && !e.fighters.length);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const hasProp = typeHasProperty;

export class ScriptHost {
  static async create(game) {
    const files = await simulationFiles('SCRIPTS\\\\.*\\.LUA$');
    if (!files.length) return null;
    const fengari = await loadFengari().catch(() => null);
    if (!fengari) return null;
    const host = new ScriptHost(game, fengari, files);
    const mixed = game.setup?.emptyBattle || game.setup?.instant || game.setup?.restore?.battle?.entities?.some(unit => unit.unitEra != null);
    host.eraGovernments = await applyEraGlobals(host.values, game.setup?.battleEra, files, mixed);
    host.modes = await ModeHost.create(host, game.setup);
    return host;
  }

  constructor(game, fengari, files) {
    this.game = game;
    this.world = game.world;
    this.index = scriptIndex(files);
    this.sources = new Map();
    this.fetching = 0;
    this.missing = new Map();
    this.errors = new Map();
    this.slow = [];
    this.inert = new Set();
    this.instances = [];
    this.values = new Map(Object.entries(game.setup?.campaign?.globalValues || {}));
    this.wrapped = new WeakMap();
    this.brains = new Map();
    this.current = null;
    this.storyInstances = [];
    this.storyTime = 0;
    this.sids = 0;
    this.vm = new LuaVM(fengari, { source: key => this.source(key) });
    this.vm.traceHost = () => ({ inst: this.current, t: this.world ? this.world.time : NaN, mode: this.land ? 'L' : 'S' });
    this.vm.pairsLua50();
    this.land = !!game.land;
    this.cmd = game.cmd || {
      move: (us, x, y, attack, exact, through) => orderMove(us, x, y, !!attack, false, !!exact, through | 0),
      attack: (us, t, hp, through) => {
        const x = t && t.isPad ? t.padChild : t,
          p = us[0] && us[0].player;
        if (!x || x.dead || !p || x.player.team === p.team) return;
        orderAttack(us, x, hp || null, through | 0);
      },
      // a guarded object is followed; without one the units hold the given spot
      guard: (us, t, through, spot) =>
        t ? orderGuard(us, t, undefined, undefined, through | 0) : spot ? orderGuard(us, null, spot.x, spot.y, through | 0) : 0,
      stop: us => orderStop(us),
      ability: (e, kind, on, target) => useAbility(this.world, e, kind, on, target),
      build: (e, type, check) => !!(this.world.scriptBuild && this.world.scriptBuild(e, type, check)),
      joinTeam: (q, p) => {
        q.team.players = q.team.players.filter(x => x !== q);
        q.team = p.team;
        if (!p.team.players.includes(q)) p.team.players.push(q);
      },
      leaveTeam: q => {
        const w = this.world,
          t = w.addTeam(new q.team.constructor(w.teams.length, q.factionName));
        q.team.players = q.team.players.filter(x => x !== q);
        q.team = t;
        t.players.push(q);
      }
    };
    this.cmd = this.logged(this.cmd);
    this.globals();
    this.plans = new Plans(this);
    this.scoring = this.index.has('GAMESCORING')
      ? {
          e: null,
          global: true,
          name: 'GameScoring',
          key: 'GAMESCORING',
          state: 'new',
          next: 0,
          prox: [],
          events: [],
          values: new Map(),
          exit: false
        }
      : null;
    this.told = [];
    if (this.scoring) {
      this.add(this.scoring);
      this.tell('Game_Mode_Starting_Event', this.land ? 'Land' : 'Space', String(game.setup.mapFile || '').replace(/\.TED$/i, ''));
      const before = this.world.onEvent;
      this.world.onEvent = (kind, data) => {
        before.call(this.world, kind, data);
        if (kind === 'killed') {
          const u = data.unit,
            sq = u.squad,
            what = sq || u;
          if (sq && sq.fighters.some(f => f !== u && !f.dead)) return;
          this.dying = what;
          // No killing player is passed as nil: GameScoring's Update_Kill_Stats_Table skips a death whose
          // killer fails TestValid (MISCELLANEOUS\GAMESCORING.LUA), so it is not scored against anyone.
          this.tell('Tactical_Unit_Destroyed_Event', this.wrap(what), data.killer ? this.player(data.killer) : undefined);
          this.dying = null;
        } else if (kind === 'built' || kind === 'reinforcementReady')
          this.tell('Tactical_Production_End_Event', this.type(data.type), this.player(data.player), this.wrap(data.player.station));
        else if (kind === 'gameover') this.tell('Game_Mode_Ending_Event', this.land ? 'Land' : 'Space');
      };
    }
    this.world.onReinforce = (owner, name) => this.story?.signalReinforce?.(owner, name);
    {
      const before = this.world.onEvent;
      this.world.onEvent = (kind, data) => {
        before.call(this.world, kind, data);
        if (kind === 'killed' && this.story) {
          for (const t of new Set([data.unit?.type?.name, data.unit?.squad?.type?.name].filter(Boolean)))
            this.story.signal('STORY_TACTICAL_DESTROY', t);
          // a squadron's team container dies with the last of its fighters
          const squad = data.unit?.squad;
          if (squad?.teamType && !squad.fighters?.some(f => f !== data.unit && !f.dead))
            this.story.signal('STORY_TACTICAL_DESTROY', squad.teamType.name);
        }
      };
    }
    if (!this.land)
      for (const p of this.world.players)
        loadSpaceBrain(p.factionName)
          .then(b => this.brains.set(p, b))
          .catch(() => {});
    installBattlePersistence(this);
  }

  revealWrap(r) {
    return {
      __wrap: true,
      __name: 'Reveal',
      __reveal: r,
      Is_Valid: () => true,
      Undo_Reveal: () => {
        r.until = 0;
      },
      __missing: this.absent('Reveal')
    };
  }

  add(inst) {
    inst.sid ??= ++this.sids;
    this.instances.push(inst);
    return inst;
  }

  evaluate(name, player, target, args) {
    const vm = this.vm,
      key = String(name).toUpperCase();
    const mine = (this.evaluators ||= new Map()),
      id = key + '|' + player.id;
    let ev = mine.get(id);
    if (ev === null) return undefined;
    if (!ev) {
      const src = this.source('EVALUATORS/' + key);
      if (src === undefined) return undefined;
      if (src === null) {
        mine.set(id, null);
        return undefined;
      }
      const env = vm.environment({ PlayerObject: this.player(player) });
      const err = vm.run(src, 'Evaluator ' + key, env);
      if (err) {
        vm.free(env);
        if (!err.includes('@@need')) {
          this.errors.set('Evaluator ' + key, err);
          mine.set(id, null);
        }
        return undefined;
      }
      mine.set(id, (ev = { env, name: 'Evaluator ' + key }));
    }
    const thing = target && this.game.targetThing ? this.game.targetThing(target) : null;
    const t = thing
      ? this.wrap(thing)
      : target &&
        (target.unit ? this.wrap(target.unit.squad || target.unit) : target.x !== undefined ? this.pos(target.x, target.y, 0) : undefined);
    vm.set(ev.env, 'Target', t);
    const was = this.current;
    this.current = ev;
    let r;
    try {
      r = vm.call(ev.env, 'Evaluate', ...args);
    } finally {
      this.current = was;
    }
    if (!r.ok) {
      if (!r.missing) this.errors.set(ev.name, r.error);
      return undefined;
    }
    return typeof r.value === 'number' ? r.value : r.value === true ? 1 : 0;
  }

  async preloadAll() {
    const byFile = new Map();
    for (const [key, file] of this.index) {
      if (this.sources.has(key)) continue;
      if (!byFile.has(file)) byFile.set(file, []);
      byFile.get(file).push(key);
    }
    const files = [...byFile.keys()];
    const one = async () => {
      for (let file; (file = files.pop()); ) {
        const text = await fetchText(file.replace(/\\/g, '/')).catch(() => null);
        for (const key of byFile.get(file)) if (!this.sources.has(key)) this.sources.set(key, text ?? null);
      }
    };
    await Promise.all(Array.from({ length: 12 }, one));
    while (this.fetching || !this.plans.ready) await new Promise(r => setTimeout(r, 20));
    if (!this.land)
      await Promise.all(
        this.world.players.map(p =>
          loadSpaceBrain(p.factionName)
            .then(b => this.brains.set(p, b))
            .catch(() => {})
        )
      );
  }

  source(key) {
    if (this.sources.has(key)) return this.sources.get(key);
    const file = this.index.get(key);
    if (!file) {
      this.sources.set(key, null);
      return null;
    }
    this.fetch(key, file);
    return undefined;
  }
  // Reads the scripts of types a battle will need at once.
  readAhead(types = []) {
    for (const type of types) {
      const name = type.str('Lua_Script').trim();
      if (name) this.source(name.toUpperCase());
    }
  }
  // Reads a script and every module it requires, so it can start without waiting for a file.
  async readWithModules(key) {
    this.source(key);
    while (this.fetching) await new Promise(resolve => setTimeout(resolve, 5));
  }
  fetch(key, file) {
    if (this.sources.has(key) || this.pending?.has(key)) return;
    (this.pending ||= new Set()).add(key);
    this.fetching++;
    fetchText(file.replace(/\\/g, '/'))
      .catch(() => null)
      .then(text => {
        this.sources.set(key, text ?? null);
        this.pending.delete(key);
        this.fetching--;
        for (const k of requiredBy(text)) if (this.index.has(k)) this.fetch(k, this.index.get(k));
      });
  }

  orderOf(e) {
    if (this.land && e.members) {
      const q = e,
        pts =
          q.box && q.box.path && q.box.path.length
            ? [q.box.path[q.box.path.length - 1]]
            : q.members.filter(u => !u.dead && u.path && u.path.length).map(u => u.path[u.path.length - 1]);
      return {
        foe: q.foe && q.foe.members && q.foe.members.length ? q.foe : null,
        march: q.march ? { x: q.march.x, y: q.march.y } : null,
        post: q.post ? { ...q.post } : null,
        leash: q.leash || null,
        legs: q.legs ? q.legs.map(l => ({ x: l.x, y: l.y })) : null,
        dest: pts.length ? { x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length } : null
      };
    }
    return { order: e.order ? { ...e.order } : null, queue: e.queue ? e.queue.slice() : null };
  }

  resume(e, s) {
    if (gone(e)) return;
    if (!this.land || !e.members) {
      if (s.order && e.setOrder && !(s.order.target && gone(s.order.target))) {
        e.setOrder(s.order);
        if (s.queue) e.queue = s.queue;
      }
      return;
    }
    if (s.foe && !gone(s.foe)) this.cmd.attack([e], s.foe);
    else if (s.march) this.cmd.move([e], s.march.x, s.march.y, true, false);
    else if (s.dest) this.cmd.move([e], s.dest.x, s.dest.y, false, true);
    else this.cmd.stop([e]);
    e.post = s.post;
    e.leash = s.leash;
    e.legs = s.legs;
  }

  divertMove(e, p, threat) {
    const w = this.world,
      ai = this.current && this.current.ai,
      mind = this.land && ai && ai.mind && ai.side === e.side && ai.mind.threatAt ? ai.mind : null,
      tol = +threat;
    if (!mind || !(tol >= 0) || tol >= 1e18) return this.cmd.move([e], p.x, p.y, false, true);
    w.routeDanger = { at: (x, y) => mind.threatAt(x, y), threshold: tol, weight: 1 / Math.max(1, tol) };
    try {
      this.cmd.move([e], p.x, p.y, false, true);
    } finally {
      w.routeDanger = null;
    }
  }

  stepDiversions() {
    const D = this.diversions;
    if (!D || !D.size) return;
    const t = this.world.time;
    for (const [e, stack] of D) {
      const top = stack[stack.length - 1];
      if (gone(e) || !top) {
        D.delete(e);
        continue;
      }
      if (t <= top.born) continue;
      const k = e.order ? e.order.kind : 'idle',
        now = this.land && e.members && k !== 'idle' ? this.orderOf(e).dest : null,
        left =
          this.land && e.members
            ? !!(e.foe || e.march || (now && top.dest && Math.hypot(now.x - top.dest.x, now.y - top.dest.y) > 60))
            : e.order !== top.order && k !== 'idle';
      if (left) {
        D.delete(e);
        this.plans.signal(e, 'Unit_Diversion_Finished');
        continue;
      }
      if (k !== 'idle') continue;
      stack.pop();
      if (!stack.length) D.delete(e);
      this.plans.signal(e, 'Unit_Diversion_Finished');
      this.resume(e, top.saved);
      if (stack.length) {
        const next = stack[stack.length - 1];
        next.born = t;
        next.order = e.order;
        next.dest = this.orderOf(e).dest;
      }
    }
  }

  lock(e) {
    if (e && e.order && e.order.kind !== 'idle') (this.locks ||= new WeakMap()).set(e, e.order.kind);
  }
  // The engine runs an object's own script on creation, so its first step (often Prevent_AI_Usage) comes
  // before any AI plan can recruit the object. Ours start a few per step; the AI waits for that first step.
  scriptStarting(e) {
    const inst = e.ownScript;
    return !!inst && (inst.state === 'new' || (inst.state === 'run' && (!inst.services || inst.loading)));
  }
  locked(e) {
    const k = this.locks && this.locks.get(e);
    if (k === undefined) return false;
    if (gone(e) || !e.order || e.order.kind !== k) {
      this.locks.delete(e);
      return false;
    }
    return true;
  }
  effect(kind, data) {
    if (this.land) this.game.scriptEffect?.(kind, data);
    else this.world.onEvent?.(kind, data);
  }
  relate(p, q, ally) {
    p = this.present(p);
    q = this.present(q);
    if (!p || !q || p === q) return;
    (p.relations ||= new Map()).set(q, ally);
    // A faction with no player in this battle only records the relation; it takes sides once a script gives it units.
    if (!this.fightingPlayer(p) || !this.fightingPlayer(q)) return;
    const back = q.relations?.get(p) ?? (p.standsFor ? q.relations?.get(p.standsFor) : undefined);
    if (ally && back === true && p.team !== q.team) this.cmd.joinTeam?.(q, p);
    else if (!ally && p.team === q.team) this.cmd.leaveTeam?.(q);
  }
  fightingPlayer(p) {
    return !p.absent && p.id >= 0;
  }
  // The sides a campaign faction is allied with both ways (Make_Ally from it and to it).
  alliedSides(p) {
    return new Set(
      [...(p.relations || [])]
        .filter(([other, ally]) => ally && this.fightingPlayer(other) && other.relations?.get(p) === true)
        .map(([other]) => other.team)
    );
  }
  // A land battle has a fixed set of sides plus the Hostile player (an enemy of all) and Neutral, so a faction a
  // script brings in plays as Hostile when allied with no one and stands by as Neutral otherwise.
  landStandIn(p, sides) {
    const w = this.world,
      player = sides.size ? w.neutral : w.hostile;
    if (!player) return null;
    p.battlePlayer = player;
    return player;
  }
  // The battle player of a campaign faction, once it has one (see inBattle).
  present(p) {
    return p?.absent ? p.battlePlayer || p : p;
  }
  // A faction that is in the campaign but brought no forces has no player in the battle until a script gives it units
  // (Spawn_Unit, Change_Owner...). It then gets one, siding as the script's alliances say: with the one side it is
  // allied with, on a team of its own when allied with no one (an enemy of all), or as a bystander that neither
  // attacks nor is attacked when allied with both sides (Thrawn's Revenge's Katana Fleet allies its Warlords with the
  // player and the enemy).
  inBattle(p) {
    if (!p?.absent) return p;
    if (p.battlePlayer) return p.battlePlayer;
    const sides = this.alliedSides(p);
    if (this.land) return this.landStandIn(p, sides);
    const w = this.world,
      neutral = w.neutral;
    if (!neutral?.team || !w.addPlayer || !w.addTeam) return null;
    const PlayerType = neutral.constructor,
      TeamType = neutral.team.constructor;
    let player;
    if (sides.size > 1) {
      const id = -2 - (w.bystanders ||= []).length;
      player = new PlayerType(id, new TeamType(id, p.factionName));
      w.bystanders.push(player);
    } else {
      const team = sides.size ? [...sides][0] : w.addTeam(new TeamType(w.teams.length, p.factionName));
      player = w.addPlayer(new PlayerType(w.players.length, team, { credits: 0, name: p.factionName }));
    }
    player.faction = p.faction;
    player.factionName = p.factionName;
    player.standsFor = p;
    player.relations = new Map(p.relations || []);
    p.battlePlayer = player;
    this.wrapped.set(player, this.player(p));
    const playerType = player.id >= 0 && this.story?.controlFor?.(p.factionName);
    if (playerType) this.story.switchControl(p.factionName, playerType);
    return player;
  }
  absent(kind) {
    return name =>
      /^[A-Z]/.test(name) && !engineLacksMethod(kind, name)
        ? () => {
            const k = kind + '.' + name;
            this.missing.set(k, (this.missing.get(k) || 0) + 1);
          }
        : undefined;
  }

  wrap(x) {
    if (!x) return undefined;
    let w = this.wrapped.get(x);
    if (!w)
      this.wrapped.set(
        x,
        (w = x.isPlayerObject
          ? this.playerWrap(x)
          : x.isTypeObject
            ? this.typeWrap(x)
            : this.isSoldier(x)
              ? this.soldierWrap(x)
              : this.unitWrap(x))
      );
    return w;
  }
  // On land the original makes each soldier of a team an object of its own, with its own type, and the team its
  // parent: a script finds R2 by DROID_R2D2 and takes the droid team with Get_Parent_Object(), and an area watch
  // (Register_Prox) reports the soldiers in range, not the team. Here a team acts as one squad, so the soldier's
  // object answers for itself (type, health, position, parent) and passes every order on to its team.
  isSoldier(u) {
    const q = this.land && u && !u.isSquad && u.squad;
    return !!(q && q.members?.includes(u) && q.type !== u.type);
  }
  soldierWrap(u) {
    const team = this.wrap(u.squad),
      own = this.unitWrap(u),
      w = Object.assign({}, team);
    // Keep Get_Owner on the squad so individual proximity hits follow changes of side.
    for (const name of ['Is_Valid', 'Get_Type', 'Get_Position', 'Get_Hull', 'Hull', 'Get_Health', 'Get_Bone_Position', 'Play_Animation'])
      if (own[name]) w[name] = own[name];
    w.Get_Parent_Object = () => team;
    w.__soldier = u;
    return w;
  }
  player(p) {
    if (p) p.isPlayerObject = true;
    return this.wrap(p);
  }
  campaignPlayer(n) {
    if (!this.game.setup?.campaign) return null;
    const faction = db.faction(n);
    if (!faction) return null;
    const known = (this.campaignPlayers ||= new Map());
    let p = known.get(faction.name.toUpperCase());
    if (!p) {
      p = {
        id: 1000 + known.size,
        factionName: faction.name,
        faction,
        team: 'campaign:' + faction.name.toUpperCase(),
        credits: 0,
        human: false,
        difficulty: 'medium',
        techLevel: 0,
        absent: true
      };
      known.set(faction.name.toUpperCase(), p);
    }
    return p;
  }
  type(t) {
    if (t) t.isTypeObject = true;
    return this.wrap(t);
  }
  of(v) {
    return v && v.__entity ? v.__entity : null;
  }
  owner(e) {
    return (e && e.isPad && e.padOwner) || (e && e.player);
  }
  at(v) {
    if (v && v.__force) return this.plans.at(v);
    const e = v?.__soldier || this.of(v);
    if (!e) return v && v.__pos ? v : null;
    const center = this.land && e.box?.path && !e.ext ? e.box : e;
    return { x: center.x, y: center.y, z: e.z ?? e.fighters?.[0]?.z ?? 0 };
  }
  pos(x, y, z = 0, name = 'Position') {
    return {
      __wrap: true,
      __pos: true,
      __name: name,
      x,
      y,
      z,
      Is_Valid: () => true,
      Get_Game_Object: () => undefined,
      Get_Distance: o => {
        const b = this.at(o);
        return b ? Math.hypot(b.x - x, b.y - y) : 1e9;
      },
      Get_XYZ: () => new Multi(x, y, z),
      __missing: this.absent('Position')
    };
  }

  typeWrap(t) {
    return {
      __wrap: true,
      __type: t,
      __name: t.name,
      Get_Name: () => t.name.toUpperCase(),
      Is_Hero: () => /HERO/.test(t.str('CategoryMask').toUpperCase()),
      Get_Combat_Rating: () => tacticalPower(t),
      Get_Score_Cost_Credits: () => t.num('Score_Cost_Credits', 0),
      Get_Max_Range: () => t.num('Targeting_Max_Attack_Distance', t.num('Max_Attack_Distance', 800)),
      Get_Min_Range: () => t.num('Targeting_Min_Attack_Distance', 0),
      Get_Build_Cost: () => t.num('Tactical_Build_Cost_Multiplayer', t.num('Build_Cost_Credits', 0)),
      Get_Tactical_Build_Cost: () => tacticalCost(t),
      Get_Tech_Level: () => t.num('Tech_Level', 0),
      Is_Valid: () => true,
      Is_Affected_By_Missile_Shield: () => /^(ROCKET|MPTL_ROCKET)$/i.test(t.str('Projectile_Category').trim()),
      Is_Affiliated_With: o => {
        const q = o && o.__player;
        return !!q && t.list('Affiliation').some(a => a.toUpperCase() === String(q.factionName || '').toUpperCase());
      },
      Is_Build_Locked: o => {
        const q = o && o.__player;
        return (
          !!(q && q.lockedTech && q.lockedTech.has(t)) ||
          (t.bool('Build_Initially_Locked') && !(q && q.unlockedTech && q.unlockedTech.has(t)))
        );
      },
      Is_Obsolete: () => false,
      Get_Bribe_Cost: hero => {
        const q = this.of(hero);
        return q && this.cmd.bribeCost ? this.cmd.bribeCost(q, t) : 0;
      },
      Is_Affected_By_Laser_Defense: () => /^(MISSILE|ROCKET|MPTL_ROCKET)$/i.test(t.str('Projectile_Category').trim()),
      __missing: this.absent('Type')
    };
  }

  playerWrap(p) {
    const w = this.world,
      neutral = player => player === w.neutral || player.id < 0 || !!player.faction?.bool?.('Is_Neutral');
    return {
      __wrap: true,
      __player: p,
      __name: p.factionName,
      Is_Valid: () => true,
      Get_Faction_Name: () => p.factionName.toUpperCase(),
      Get_Name: () => p.name || p.factionName,
      Get_ID: () => p.id,
      Is_Human: () => !!p.human,
      Is_Neutral: () => neutral(p),
      Is_Enemy: o => {
        const q = o && o.__player;
        return !!q && !neutral(q) && !neutral(p) && q.team !== p.team;
      },
      Is_Ally: o => {
        const q = o && o.__player;
        return !!q && q.team === p.team;
      },
      Get_Credits: () => p.credits,
      Select_Object: o => {
        const e = this.of(o);
        if (e && this.cmd.selectFor) this.cmd.selectFor(p, e);
      },
      Give_Money: n => {
        n = +n || 0;
        p.credits += n > 0 && p.adjust ? n * p.adjust.credit : n;
      },
      Get_Tech_Level: () => p.techLevel,
      Give_Random_Sliceable_Tech: () => {
        const pick = this.randomSliceableTech(p);
        return pick ? this.typeWrap(pick) : undefined;
      },
      Release_Credits_For_Tactical: amount => {
        const s = this.world.tacticalSessions?.[p.id];
        if (!s || !s.ai) return;
        const left = s.reserve - s.released;
        let x = amount === undefined ? -1 : +amount;
        if (!Number.isFinite(x)) return;
        if (x < 0 || x >= left) x = left;
        p.credits = Math.max(0, p.credits + (x > 0 ? x * s.adjust : x));
        s.released = Math.min(s.reserve, s.released + x);
      },
      Get_Difficulty: () => LEVELS[p.difficulty] || 'Normal',
      Get_Space_Station: () => (p.station && !p.station.dead ? this.wrap(p.station) : undefined),
      Get_Enemy: () => {
        const foe = w.players.find(x => !neutral(x) && !neutral(p) && x !== p && x.team !== p.team);
        return foe ? this.player(foe) : undefined;
      },
      Retreat: () => !!w.retreat?.requestByScript(p.factionName),
      Make_Ally: o => this.relate(p, o && o.__player, true),
      Make_Enemy: o => this.relate(p, o && o.__player, false),
      Disable_Bombing_Run: on => {
        p.bombingRunOff = !!on;
      },
      Disable_Orbital_Bombardment: on => {
        p.bombardmentOff = !!on;
      },
      Remove_Orbital_Bombardment: on => {
        p.bombardmentRemoved = !!on;
      },
      Enable_As_Actor: () => {
        p.scriptActor = true;
      },
      Set_Black_Market_Tutorial: on => {
        p.blackMarketTutorial = !!on;
      },
      Set_Sabotage_Tutorial: on => {
        p.sabotageTutorial = !!on;
      },
      Lock_Tech: o => {
        const t = o && o.__type;
        if (t) {
          (p.lockedTech ||= new Set()).add(t);
          if (p.unlockedTech) p.unlockedTech.delete(t);
        }
      },
      Unlock_Tech: o => {
        const t = o && o.__type;
        if (t) {
          (p.unlockedTech ||= new Set()).add(t);
          if (p.lockedTech) p.lockedTech.delete(t);
        }
      },
      __missing: this.absent('Player')
    };
  }

  randomSliceableTech(p) {
    const faction = String(p.factionName || '').toUpperCase(),
      galaxyPlayer = this.game.setup?.campaign?.galaxy?.players?.find(q => String(q.faction).toUpperCase() === faction),
      unlocked = (p.unlockedTech ||= new Set()),
      max = galaxyPlayer?.maxTech ?? 5;
    const unlock = t => {
      unlocked.add(t);
      if (galaxyPlayer && !(galaxyPlayer.unlockedTypes ||= []).some(n => String(n).toUpperCase() === t.name.toUpperCase()))
        galaxyPlayer.unlockedTypes.push(t.name);
    };
    const below = () => {
      for (const t of db.types.values())
        if (
          t.bool('Build_Initially_Locked') &&
          t.bool('Build_Can_Be_Unlocked_By_Slicer') &&
          t.num('Tech_Level', 0) < p.techLevel &&
          t.list('Affiliation').some(n => n.toUpperCase() === faction) &&
          !unlocked.has(t)
        )
          unlock(t);
    };
    const raise = level => {
      p.techLevel = Math.max(0, Math.min(max, level));
      if (galaxyPlayer) galaxyPlayer.tech = p.techLevel;
      below();
    };
    const rows = [];
    let total = 0;
    for (const t of db.types.values()) {
      if (!t.bool('Build_Initially_Locked') || !t.bool('Build_Can_Be_Unlocked_By_Slicer') || unlocked.has(t)) continue;
      if (!t.list('Affiliation').some(n => n.toUpperCase() === faction) || t.num('Tech_Level', 0) > (p.techLevel || 0)) continue;
      const weight = Math.fround(1 / t.num('Slice_Cost_Credits', 0));
      if (!(weight > 0)) continue;
      total = Math.fround(total + weight);
      rows.push([t, total]);
    }
    if (!rows.length) {
      if ((p.techLevel || 0) !== 0 || max <= 0) return null;
      raise(1);
      return this.randomSliceableTech(p);
    }
    const r = Math.fround(total * Math.fround(Math.floor(simRandom() * 32768) / 32767)),
      pick = (rows.find(([, at]) => r <= at) || rows[rows.length - 1])[0];
    if (rows.length === 1) {
      if ((p.techLevel || 0) < max) raise((p.techLevel || 0) + 1);
    } else unlock(pick);
    return pick;
  }

  unitWrap(e) {
    const w = this.world,
      self = this;
    const members = () => (self.land && e.members && !e.mapMarker ? e.members.filter(u => !u.dead) : e.isSquad ? e.fighters : [e]);
    // A squad Spawn_Unit just made may still be forming with no members yet; the engine spawns it whole, so a
    // flag set right away has to wait for the members and then reach all of them.
    const whenFormed = go => {
      if (self.land && e.forming && !e.members?.length) (e.scriptQueue ||= []).push(go);
      else return go();
    };
    const place = (x, y, heading, z) => {
      const dx = x - e.x,
        dy = y - e.y;
      for (const u of members()) {
        u.x += dx;
        u.y += dy;
        if (z !== undefined && u.type) u.z = z + u.type.num('Layer_Z_Adjust', 0);
        if (heading !== undefined) u.heading = heading;
        u.isPlaced = true;
        // The engine's Teleport sets the locomotor down at the new spot, so an idle unit holds there
        // instead of flying back to where it idled before.
        u.homeOf = null;
        if (u.syncObj) u.syncObj();
      }
      if (e.isSquad && settable(e, 'homeOf')) e.homeOf = null;
      if (e.isSquad && settable(e, 'x')) {
        e.x = x;
        e.y = y;
      }
    };
    const ab = name => {
      const u = lead(e);
      return u && u.abilities ? u.abilities.find(s => s.def.kind === String(name || '').toUpperCase()) : null;
    };
    const healthFraction = () => {
      const unit = lead(e);
      if (!unit) return 0;
      return unit.healthFrac ?? (unit.maxHealth > 0 ? Math.max(0, Math.min(1, unit.health / unit.maxHealth)) : 0);
    };
    const obj = {
      __wrap: true,
      __entity: e,
      __name: e.type.name,
      Is_Valid: () => !gone(e) || self.dying === e,
      Service_Wrapper: () => self.serviceProximity(e),
      Get_Owner: () => self.player(self.owner(e)),
      Get_Type: () => self.type(e.scriptType || e.type),
      Get_Game_Scoring_Type: () => self.type(e.type),
      Get_Position: () => {
        const position = self.at(obj);
        return self.pos(position.x, position.y, position.z);
      },
      Get_Bone_Position: name => {
        const u = e.members?.[0] || lead(e) || e,
          inst = u && (u.inst || u.model),
          bone = name && inst?.bone ? inst.bone(String(name)) : null;
        if (!bone) return self.pos(e.x, e.y, e.z || 0);
        if (self.world.fixed && self.world.boneAt) {
          const v = self.world.boneAt(u, bone, {
            set(x, y, z) {
              this.x = x;
              this.y = y;
              this.z = z;
              return this;
            }
          });
          return self.pos(v.x, v.y, v.z);
        }
        if (u.localOf && u.model) {
          // A space unit: the bone from the unit's own position and heading, the way weapons are placed. The drawn
          // model is never moved on the battle thread, so its matrices would put the bone around the map centre.
          const local = u.localOf(bone),
            cos = Math.cos(u.heading),
            sin = Math.sin(u.heading);
          return self.pos(u.x + cos * local.x - sin * local.y, u.y + sin * local.x + cos * local.y, (u.z || 0) + local.z);
        }
        bone.updateWorldMatrix(true, false);
        const m = bone.matrixWorld.elements;
        let top = bone;
        while (top.parent) top = top.parent;
        if (top !== bone && !top.isScene && u.obj && top !== u.obj) {
          u.obj.updateWorldMatrix(true, false);
          const o = u.obj.matrixWorld.elements,
            x = m[12],
            y = m[13],
            z = m[14];
          return self.pos(
            o[0] * x + o[4] * y + o[8] * z + o[12],
            o[1] * x + o[5] * y + o[9] * z + o[13],
            o[2] * x + o[6] * y + o[10] * z + o[14]
          );
        }
        return self.pos(m[12], m[13], m[14]);
      },
      Get_Hull: healthFraction,
      Get_Health: healthFraction,
      // Some damage handlers use Hull() for the same fraction as Get_Hull().
      Hull: healthFraction,
      Get_Shield: () => {
        const u = lead(e);
        return u && u.maxShield > 0 ? u.shield / u.maxShield : 0;
      },
      // one side of a shield with sides, or the whole shield of a ship without them
      Get_Shield_Side: name => {
        const u = lead(e),
          side = SIDES.findIndex(known => known.toLowerCase() === String(name || '').toLowerCase());
        if (side < 0) throw new Error('Get_Shield_Side: there is no side ' + name + ', only ' + SIDES.join(', '));
        if (!u || !(u.maxShield > 0)) return 0;
        return u.shieldSides ? sideShare(u, side) : u.shield / u.maxShield;
      },
      Get_Rate_Of_Damage_Taken: () => {
        const u = lead(e);
        if (!u) return 0;
        const now = w.time,
          total = u.health + (u.shield || 0),
          last = obj.__seen;
        obj.__seen = { t: now, total };
        if (!last || now - last.t < 0.05) return obj.__rate || 0;
        return (obj.__rate = Math.max(0, (last.total - total) / (now - last.t)));
      },
      Is_Category: name => {
        const u = lead(e),
          c = String(name || '').toUpperCase();
        return !!u && c.split(/\s*\|\s*/).some(x => u.type.categories().has(x));
      },
      Get_Parent_Object: () => {
        const u = e.isSquad ? null : e;
        return u && u.squad ? self.wrap(u.squad) : u && u.carrier ? self.wrap(u.carrier) : undefined;
      },
      Is_In_Garrison: () => !!(self.cmd.inGarrison && self.cmd.inGarrison(e)),
      Get_Garrisoned_Units: () => (self.cmd.garrisoned ? self.cmd.garrisoned(e).map(x => self.wrap(x)) : []),
      Can_Garrison: o => !!(self.cmd.canGarrison && self.cmd.canGarrison(e, self.of(o))),
      Garrison: o => {
        if (self.cmd.garrison) self.cmd.garrison(e, self.of(o));
      },
      Leave_Garrison: () => {
        if (self.cmd.leaveGarrison) self.cmd.leaveGarrison(e);
      },
      Should_Switch_Weapons: o => shouldSwitch(body(e), body(self.of(o))),
      Fire_Special_Weapon: o => {
        const t = self.of(o);
        if (!e.isSpecialWeapon || !t || gone(t)) return undefined;
        return e.fire(t.squad || t) ? undefined : obj;
      },
      Turn_To_Face: o => {
        const p = self.at(o);
        if (!p) return;
        if (self.cmd.face) return self.cmd.face(e, p);
        for (const u of members()) {
          u.heading = Math.atan2(p.y - u.y, p.x - u.x);
          u.isPlaced = true;
          if (u.syncObj) u.syncObj();
        }
      },
      Face_Immediate: o => obj.Turn_To_Face(o),
      Play_Animation: (name, loop, index) => {
        if (self.cmd.animate) self.cmd.animate(e, String(name || '').toUpperCase(), !!loop, +index || 0);
      },
      Has_Garrison: () => !!(self.cmd.garrisoned && self.cmd.garrisoned(e).length),
      Eject_Garrison: () => {
        if (self.cmd.leaveGarrison) self.cmd.leaveGarrison(e);
      },
      Get_Hint: () => {
        const u = lead(e),
          index = e.mapIndex ?? u?.mapIndex,
          o = index !== undefined && self.game.map ? self.game.map.objects[index] : null;
        return (
          (o && o.hint) ||
          e.hint ||
          (e.point && e.point.hint) ||
          (w.dynamicHints || w.w?.dynamicHints || []).find(entry => entry.object === e)?.hint ||
          ''
        );
      },
      Disable_Capture: on => {
        if (e.point) e.point.locked = on !== false;
      },
      Reset_Ability_Counter: () => {
        for (const u of members()) for (const s of u.abilities || []) s.cooldown = 0;
        for (const s of e.abilities || []) s.cooldown = 0;
      },
      Force_Ability_Recharge: (name, secs) => {
        const s = ab(name);
        if (!s) return;
        if (secs === undefined || secs === null) recharge(lead(e), s);
        else if (Number(secs) >= 0) recharge(lead(e), s, Number(secs));
      },
      Set_Single_Ability_Autofire: (name, on) => {
        const s = ab(name);
        if (s) s.auto = on !== false;
      },
      Set_All_Abilities_Autofire: on => {
        for (const u of (e.isSquad ? e.fighters : e.members) || [e]) for (const s of u?.abilities || []) s.auto = on !== false;
      },
      Cancel_Ability: name => {
        const kind = String(name || '').toUpperCase();
        if (ab(kind)) self.cmd.ability(e, kind, false);
      },
      Get_Energy: () => {
        const en = lead(e)?.energy;
        return en && en.cap > 0 ? en.value / en.cap : 0;
      },
      Get_AI_Power_Vs_Unit: () => {
        const u = lead(e);
        return u ? u.type.num('AI_Combat_Power', 0) * (u.healthFrac ?? 1) : 0;
      },
      Can_Garrison_Fire: () => (lead(e)?.type.num('Num_Garrison_Guns', 0) || 0) > 0,
      Contains_Hero: () => {
        const list = (e.isSquad ? e.fighters : e.members) || [e];
        return list.some(u => u && (u.type.bool('Is_Named_Hero') || u.type.bool('Is_Generic_Hero')));
      },
      Get_Contained_Heroes: () =>
        ((e.isSquad ? e.fighters : e.members) || [])
          .filter(u => u && !u.dead && (u.type.bool('Is_Named_Hero') || u.type.bool('Is_Generic_Hero')))
          .map(u => self.wrap(u)),
      Set_Targeting_Stickiness_Time_Threshold: seconds => {
        const v = +seconds;
        for (const u of (e.isSquad ? e.fighters : e.members) || [e]) if (u) u.stickiness = v >= 0 ? v : undefined;
      },
      Set_Prefer_Ground_Over_Space: on => {
        e.preferGround = !!on;
      },
      Show_Emitter: (name, on) => {
        (e.hiddenEmitters ||= new Set())[on === false ? 'add' : 'delete'](String(name || '').toUpperCase());
      },
      Sell: () => {
        if (self.cmd.sell) self.cmd.sell(e);
      },
      Mark_Parent_Mode_Object_For_Death: () => {
        (this.world.parentModeDeaths ||= new Set()).add(e);
      },
      Get_Planet_Location: () => this.story?.planet(this.story.galaxy?.planets[this.story.game.setup.campaign?.planet]),
      Get_Attack_Target: () => {
        const u = lead(e),
          t = (e.order && e.order.kind === 'attack' && e.order.target) || (u && u.target);
        return t && !gone(t) ? self.wrap(t.squad || t) : undefined;
      },
      Get_Current_Projectile_Type: () => {
        const u = lead(e),
          h = u && (u.hardpoints || []).find(x => x.isWeapon && x.alive !== false && x.proj);
        const t = h ? h.proj : u && db.type(u.type.list('Projectile_Types')[0] || '');
        return t ? self.type(t) : undefined;
      },
      Get_All_Projectile_Types: () => {
        const out = new Set(),
          u = lead(e);
        for (const n of u ? u.type.list('HardPoints') : []) {
          const h = db.hardpoint(n),
            t = h && db.type(h.str('Fire_Projectile_Type'));
          if (t) out.add(t);
        }
        for (const n of u ? u.type.list('Projectile_Types') : []) {
          const t = db.type(n);
          if (t) out.add(t);
        }
        return [...out].map(t => self.type(t));
      },
      Is_Affected_By_Missile_Shield: () => !!obj.Get_Type()?.Is_Affected_By_Missile_Shield(),
      Is_Affected_By_Laser_Defense: () => !!obj.Get_Type()?.Is_Affected_By_Laser_Defense(),
      Has_Active_Orders: () => {
        const u = e;
        return !!u.order && u.order.kind !== 'idle';
      },
      Are_Engines_Online: () => {
        const u = lead(e);
        return !!u && (!u.engineAlive || u.engineAlive());
      },
      Get_Distance: o => {
        const p = self.at(o);
        return p ? dist(e, p) : 1e9;
      },
      Is_Ability_Ready: name => {
        const s = ab(name);
        return !!s && !s.active && !(s.cooldown > 0);
      },
      Is_Tactical_Superweapon_Ready: () => !!self.world.tacticalSuperweapons?.ready(lead(e)),
      Fire_Tactical_Superweapon: () => !!self.world.tacticalSuperweapons?.fire(lead(e)),
      Is_Ability_Active: name => {
        const s = ab(name);
        return !!s && !!s.active;
      },
      Is_Ability_Autofire: name => {
        const s = ab(name);
        return !!s && !!s.auto;
      },
      Activate_Ability: (name, arg) => {
        const kind = String(name || '').toUpperCase(),
          said = v => (self.land ? undefined : v);
        if (!ab(kind)) return said(false);
        if (arg === false) return said(self.cmd.ability(e, kind, false) == null);
        if (arg === true || arg === undefined) return said(self.cmd.ability(e, kind, true) == null);
        const t = self.of(arg) || self.at(arg);
        return said(!!t && self.cmd.ability(e, kind, true, t) == null);
      },
      Move_To: o => {
        const p = self.at(o);
        if (!p) return undefined;
        self.cmd.move([e], p.x, p.y, false, true);
        return self.plans.block(() => gone(e) || !e.order || e.order.kind === 'idle' || dist(e, p) < 300);
      },
      Attack_Move: o => {
        const t = self.land ? null : self.of(o),
          x = t && t.isPad ? t.padChild : t;
        if (x && !gone(x) && x !== e && x !== e.squad && e.player && self.plans.enemy(x, e.player)) return self.plans.chase(e, x);
        const p = self.at(o);
        if (!p) return undefined;
        self.cmd.move([e], p.x, p.y, true, false);
        return self.plans.block(() => gone(e) || !e.order || e.order.kind === 'idle');
      },
      Attack_Target: o => {
        const t = self.of(o);
        if (!t || gone(t)) return undefined;
        if (e.isActive?.('HUNT')) self.world.useAbility(e, 'HUNT', false);
        self.cmd.attack([e], t);
        return self.plans.block(() => gone(e) || gone(t));
      },
      // Guard_Target takes an object, which the unit follows, or a position (Get_Position, a marker's spot), which it holds:
      // story scripts post their defenders with unit.Guard_Target(unit.Get_Position())
      Guard_Target: o => {
        const guarded = self.of(o);
        if (guarded) {
          if (gone(guarded)) return undefined;
          self.cmd.guard([e], guarded);
          return self.plans.block(() => gone(e) || gone(guarded));
        }
        const spot = self.at(o);
        if (!spot) return undefined;
        self.cmd.guard([e], null, 0, { x: spot.x, y: spot.y });
        return self.plans.block(() => gone(e));
      },
      Divert: (o, threat) => {
        const p = self.at(o);
        if (!p || gone(e) || !e.order || e.order.kind === 'idle' || self.locked(e)) return false;
        const saved = self.orderOf(e);
        self.divertMove(e, p, threat);
        const D = (self.diversions ||= new Map());
        if (!D.has(e)) D.set(e, []);
        D.get(e).push({ at: { x: p.x, y: p.y }, threat, saved, born: self.world.time, order: e.order, dest: self.orderOf(e).dest });
        return true;
      },
      Is_On_Diversion: () => !!(self.diversions && self.diversions.get(e)?.length),
      Lock_Current_Orders: () => {
        self.lock(e);
      },
      Unlock_Current_Orders: () => {
        if (self.locks) self.locks.delete(e);
      },
      Set_Targeting_Priorities: name => {
        const set = namedSet(name);
        if (set) for (const b of (e.isSquad ? e.fighters : e.members) || [e]) if (b) b.prioSet = set;
      },
      Has_Attack_Target: () => {
        const u = lead(e);
        return !!(u && u.target && !u.target.dead);
      },
      Has_Property: name => !!lead(e) && hasProp(e.scriptType || lead(e).type, name),
      Has_Ability: name => !!ab(name),
      Is_Good_Against: o => {
        const a = lead(e),
          b = lead(self.of(o));
        return !!(a && b && a.type && b.type && self.goodAgainst(a.scriptType || a.type, b.scriptType || b.type));
      },
      Get_Game_Object: () => obj,
      // Seconds until the object dies at the damage it is taking now: what is left to destroy (hull, or the
      // destroyable hard points of a hard-point ship, plus shields) over the recent damage per second. In
      // space that rate is the one the battle keeps for targeting (World.damageRate). Where the world keeps
      // none (land), it is measured between two calls. Not taking damage gives a very long time, so the
      // scripts' "about to die" tests (PGEVENTS Default_Unit_Damaged: < 20) stay false.
      Get_Time_Till_Dead: () => {
        const us = members().filter(u => !u.dead);
        if (!us.length) return 0;
        let left = 0,
          rate = 0;
        for (const u of us) left += Math.max(0, u.toKill ?? u.health ?? 0) + Math.max(0, u.shield || 0);
        if (typeof w.damageRate === 'function') for (const u of us) rate += w.damageRate(u);
        else {
          const now = w.time,
            last = obj.__ttd;
          if (!last || now - last.t >= 0.05) {
            rate = last && now > last.t ? Math.max(0, (last.left - left) / (now - last.t)) : 0;
            obj.__ttd = { t: now, left, rate };
          } else rate = last.rate;
        }
        return rate > 0 ? left / rate : 1e6;
      },
      Get_Build_Pad_Contents: () => {
        const c = self.cmd.padContents ? self.cmd.padContents(e) : e.padContents ? e.padContents() : e.padChild;
        return c && c.type ? self.wrap(c) : undefined;
      },
      Build: (type, check) => {
        const t = (type && type.__type) || db.type(String(type || ''));
        if (!t) {
          self.missing.set('Build: unknown type', (self.missing.get('Build: unknown type') || 0) + 1);
          return false;
        }
        return !!(self.cmd.build && self.cmd.build(e, t, check === true));
      },
      Stop: () => self.cmd.stop([e]),
      Hide: on =>
        whenFormed(() => {
          if (self.cmd.hide) return self.cmd.hide(e, on !== false);
          for (const u of members()) u.scriptHidden = on !== false;
        }),
      Make_Invulnerable: on =>
        whenFormed(() => {
          if (self.cmd.invulnerable) return self.cmd.invulnerable(e, on !== false);
          for (const u of members()) u.invulnerable = on !== false;
        }),
      Set_Cannot_Be_Killed: on =>
        whenFormed(() => {
          for (const u of members()) u.cannotDie = on !== false;
        }),
      Prevent_All_Fire: on =>
        whenFormed(() => {
          for (const u of members()) u.holdFire = on !== false;
        }),
      Prevent_AI_Usage: on => {
        e.noAI = e.scriptNoAI = on !== false;
        if (e.noAI) self.plans?.letGo(e);
      },
      Suspend_Locomotor: on =>
        whenFormed(() => {
          for (const u of members()) u.suspended = on !== false;
        }),
      Set_Garrison_Spawn: on =>
        whenFormed(() => {
          for (const u of members()) u.noGarrison = on === false;
        }),
      Is_Selectable: () => {
        if (gone(e)) return null;
        if (e.selectable !== undefined) return e.selectable;
        const selectable = type => self.land
          ? /\bSELECTABLE\b/i.test(type?.str?.('Behavior') + ' ' + type?.str?.('LandBehavior'))
          : type?.behaviors?.().has('SELECTABLE');
        return !!(selectable(e.type) || e.members?.some(member => !member.dead && selectable(member.type)));
      },
      Is_In_Nebula: () => members().some(u => u.inNebula),
      Is_In_Asteroid_Field: () => members().some(u => u.inAsteroids),
      Is_In_Ion_Storm: () => members().some(u => u.inIon),
      Get_Contained_Object_Count: () => {
        const g = self.cmd.garrisoned ? self.cmd.garrisoned(e) : [];
        if (g.length) return g.length;
        if (!(e.isSquad || (self.land && e.members))) return 0;
        // A squad spawned this step is still loading its members; the engine would already count them.
        const n = members().length;
        return e.forming && e.expected > n ? e.expected : n;
      },
      Override_Max_Speed: v => {
        if (self.land && e.overrideTeamSpeed?.(+v)) return;
        for (const u of self.land && e.members?.length ? e.members : members()) {
          const k = 'maxSpeed' in u ? 'maxSpeed' : 'speed',
            b = k === 'maxSpeed' ? 'baseMaxSpeed' : 'baseSpeed';
          u[b] ??= u[k];
          const multiplier = db.constants.num(self.land ? 'Object_Max_Speed_Multiplier_Land' : 'Object_Max_Speed_Multiplier_Space', 1);
          u[k] = +v > 0 ? +v * 30 * multiplier : u[b];
        }
      },
      Teleport: o => {
        const p = self.at(o);
        if (!p) return;
        if (self.cmd.teleport) return self.cmd.teleport(e, p.x, p.y, p.z);
        place(p.x, p.y, undefined, p.z);
      },
      Teleport_And_Face: o => {
        const p = self.at(o),
          t = self.of(o),
          heading = t && t.heading !== undefined ? t.heading : undefined;
        if (!p) return;
        if (!self.cmd.teleport) {
          place(p.x, p.y, heading, p.z);
          return;
        }
        self.cmd.teleport(e, p.x, p.y, p.z);
        if (heading !== undefined) {
          for (const u of members()) {
            u.heading = heading;
            if (u.syncObj) u.syncObj();
          }
          if (e.mapMarker) e.heading = heading;
          if (self.land && !e.mapMarker) e.scriptHeading = heading;
        }
      },
      Change_Owner: o => {
        const p = self.inBattle(o && o.__player);
        if (!p) return;
        if (self.cmd.owner) return self.cmd.owner(e, p);
        for (const u of members()) u.player = p;
        e.player = p;
        w.recountPop();
      },
      Play_SFX_Event: name => {
        const owner = lead(e) ? lead(e).player : null;
        if (w.audio.playAt && owner && !self.localizedSFX) w.audio.playAt(owner, String(name || ''), e.x, e.y, lead(e) || e);
        else w.audio.play(String(name || ''), e.x, e.y);
      },
      // Gives the script the effect as an object, so it can be taken away again.
      Attach_Particle_Effect: (kind, bone) => {
        const t = kind?.__type || db.type(String(kind || '')),
          host = lead(e);
        if (t && host && w.scriptEffect) return self.wrap(w.scriptEffect(t, host.player, host, host, typeof bone === 'string' ? bone : ''));
        const name = t?.name ?? kind,
          file = t ? t.str('Space_Model_Name') || t.str('Land_Model_Name') : String(name || '');
        const fx = self.game.renderer && self.game.renderer.fxParticles;
        if (fx && file)
          try {
            fx.spawn(
              file,
              f => {
                f.x = e.x;
                f.y = e.y;
                f.z = e.z || 0;
                f.rot = 0;
                f.scale = 1;
                f.vx = f.vy = 0;
                return !gone(e);
              },
              { maxEmit: 4 }
            );
          } catch {}
      },
      Cinematic_Hyperspace_In: frames => {
        if (!self.land && Number.isFinite(frames)) w.startHyperspace(e, frames);
      },
      Cancel_Hyperspace: () => {
        for (const u of members())
          if (u.hyper) {
            u.x = u.hyper.tx;
            u.y = u.hyper.ty;
            u.hyper = null;
            u.obj.scale.setScalar(u.scale);
            u.obj.updateMatrix();
            u.syncObj();
          }
        if (e.isSquad) e.hyper = 0;
      },
      Hyperspace_Away: () => obj.Despawn(),
      Take_Damage: n => {
        if (self.cmd.damage) return self.cmd.damage(e, +n || 0);
        for (const u of e.isSquad ? e.fighters.slice() : [e]) if (!u.dead) w.damage(u, +n || 0, { quiet: true, script: true });
      },
      Get_Parent_Mode_Object_ID: () => (typeof e.id === 'number' ? e.id : 0),
      Set_Importance: () => {},
      Set_Selectable: on => {
        e.scriptSelectable = on !== false;
        if (self.cmd.selectable) return self.cmd.selectable(e, on !== false);
        for (const u of e.isSquad ? e.fighters : [e]) u.selectable = on !== false;
        e.selectable = on !== false;
      },
      Despawn: () => {
        if (e.passenger) return e.despawn(w);
        if (e.scriptOnly) {
          e.dead = true;
          return;
        }
        for (const u of e.isSquad ? e.fighters.slice() : [e]) w.removeUnit(u);
        if (!e.isSquad) w.handOverStation?.(e);
        if (e.isSquad) {
          e.fighters.length = 0;
          e.dead = true;
        }
        w.recountPop();
      },
      Event_Object_In_Range: (fn, range, filter) => {
        const inst = self.current;
        if (inst && fn instanceof LuaRef) inst.prox.push({ fn, range: +range || 0, who: (filter && filter.__player) || null, of: e });
      },
      // Cancels the handler given (an object can carry several, e.g. FoC UM02 Prox_UseControls and
      // Prox_UseControls_Wrong on one marker); with no handler every one on the object goes.
      Cancel_Event_Object_In_Range: fn => {
        const inst = self.current;
        if (!inst) return;
        const given = fn instanceof LuaRef;
        inst.prox = inst.prox.filter(p => p.of !== e || (given && !self.vm.sameRef(p.fn, fn)));
      },
      Highlight: (on, z) => self.effect('scriptHighlight', { unit: e, on: on === true, z: +z || 0, small: false }),
      Highlight_Small: (on, z) => self.effect('scriptHighlight', { unit: e, on: on === true, z: +z || 0, small: true }),
      Prevent_Opportunity_Fire: on => {
        e.noOpportunity = !!on;
        for (const u of members()) u.noOpportunity = !!on;
      },
      In_End_Cinematic: on => {
        e.inEndCinematic = !!on;
        for (const u of members()) u.inEndCinematic = !!on;
      },
      Set_In_Limbo: on => {
        e.limbo = !!on;
        for (const u of members()) u.limbo = !!on;
      },
      Lock_Build_Pad_Contents: on => {
        const pad = self.land ? e.padSite || e.site || e : e;
        if (pad) pad.padLocked = !!on;
      },
      Is_Under_Effects_Of_Ability: name => {
        const kind = { TRACTOR_BEAM: 'TRACTOR', ION_CANNON_SHOT: 'ION' }[String(name || '').toUpperCase()];
        return !!kind && members().some(u => (u.statuses || []).some(st => st.kind === kind));
      },
      Enable_Behavior: (id, on) => {
        if (!(id >= 0 && id <= 105)) return;
        const off = (e.behaviorsOff ||= new Set());
        if (on) off.delete(id | 0);
        else off.add(id | 0);
        if ((id | 0) === 78) for (const u of members()) u.holsterOff = !on;
      },
      Can_Move: () =>
        members().some(u => !u.dead && !u.hyper && !u.inside && !u.suspended && (u.maxSpeed > 0 || u.speed > 0) && !(u.moveLocks > 0)),
      Stop_SFX_Event: name => w.audio?.stopEvent?.(String(name || ''), e),
      Play_Cinematic_Engine_Flyby: () => {
        const t = lead(e)?.type || e.type,
          sfx = t?.str('SFXEvent_Engine_Cinematic_Focus_Loop') || t?.str('SFXEvent_Fire_Cinematic') || '';
        if (sfx.trim()) w.audio.play(sfx.trim(), e.x, e.y);
      },
      Enable_Dynamic_LOD: on => {
        e.dynamicLOD = !!on;
      },
      __missing: this.absent('Object')
    };
    return obj;
  }

  globals() {
    const vm = this.vm,
      w = this.world,
      self = this;
    for (const n of NATIVES)
      vm.global(
        n,
        n.startsWith('_')
          ? () => {}
          : () => {
              this.missing.set(n, (this.missing.get(n) || 0) + 1);
            }
      );
    vm.global('Add_Objective', (id, flag) => {
      if (typeof id !== 'string' || typeof flag !== 'boolean') throw new Error('Add_Objective -- expected a text id and a boolean');
      this.story?.objectives.add(id, flag);
    });
    vm.global('Start_Cinematic_Space_Retreat', (id, seconds) => {
      this.game.startCinematicRetreat?.(Number(id), Number(seconds));
    });
    const hollow = (this.hollow = kind => {
      const o = { __wrap: true, __name: kind, __hollow: kind, Is_Valid: () => true };
      o.__missing = name =>
        /^[A-Z]/.test(name)
          ? () => {
              const k = kind + '.' + name;
              this.missing.set(k, (this.missing.get(k) || 0) + 1);
              return /^(Create|Get|Find|Parse)/.test(name) ? hollow(kind) : undefined;
            }
          : undefined;
      return o;
    });
    vm.global(
      'SFXManager',
      Object.assign(hollow('SFXManager'), {
        Allow_Ambient_VO: on => w.audio?.allowAmbientVO?.(on === undefined ? true : !!on),
        Allow_HUD_VO: on => w.audio?.allowVO?.('hudVOOff', on === undefined ? true : !!on),
        Allow_Unit_Reponse_VO: on => w.audio?.allowVO?.('unitResponseOff', on === undefined ? true : !!on),
        Allow_Localized_SFXEvents: on => w.audio?.allowVO?.('localizedOff', on === undefined ? true : !!on),
        Allow_Enemy_Sighted_VO: on => {
          w.enemySightedVOOff = on === undefined ? false : !on;
        }
      })
    );
    vm.global('Thread', {
      __wrap: true,
      __name: 'Thread',
      Kill: id => {
        const inst = this.current,
          t = inst?.threads.find(t => t.id === id);
        if (t && t !== inst.running) {
          vm.free(t.ref);
          inst.threads = inst.threads.filter(x => x !== t);
        }
      },
      Kill_All: () => {
        const inst = this.current;
        if (!inst) return;
        for (const t of inst.threads) if (t !== inst.running) vm.free(t.ref);
        inst.threads = inst.threads.filter(t => t === inst.running);
      },
      Get_Current_ID: () => this.current?.running?.id ?? 0,
      __missing: this.absent('Thread')
    });
    const inField = kind => value => {
      const at = this.at(value);
      if (!at || !w.fields) return false;
      return w.fields.some(f => f[kind] && (at.x - f.x) ** 2 + (at.y - f.y) ** 2 <= f.r * f.r);
    };
    vm.global('Is_Point_In_Asteroid_Field', inField('asteroid'));
    vm.global('Is_Point_In_Ion_Storm', inField('ion'));
    vm.global('Is_Point_In_Nebula', inField('nebula'));
    vm.global('Are_On_Opposite_Sides_Of_Shield', (a, b, player) => {
      const p = this.at(a),
        q = this.at(b);
      if (!p || !q) return false;
      const side = player?.__player ? (player.__player.side ?? player.__player.id) : undefined;
      return (w.shields || []).some(
        s => (side === undefined || s.side === side) && Math.hypot(p.x - s.x, p.y - s.y) < s.r !== Math.hypot(q.x - s.x, q.y - s.y) < s.r
      );
    });
    vm.global('Camera_To_Follow', value => {
      const e = value ? this.of(value) : null,
        g = this.game;
      if (g.landBattle) {
        if (e) g.startTrack?.(e);
        else g.endTrack?.();
      } else if (g.ui) {
        if (e) g.ui.startTrack?.(e);
        else g.ui.endTrack?.();
      }
    });
    vm.global('Rotate_Camera_To', (angle, seconds, shortest) => {
      const g = this.game,
        rig = g.landBattle ? g.view : g.renderer?.rig;
      if (!rig || !Number.isFinite(+angle)) return;
      const to = -Math.PI / 2 - (+angle * Math.PI) / 180,
        from = rig.yaw,
        turn = Math.PI * 2;
      let delta = to - from;
      if (shortest === undefined || +shortest > 0 || shortest === true) delta = ((((delta + Math.PI) % turn) + turn) % turn) - Math.PI;
      const time = Math.max(0, +seconds || 0);
      if (!time || typeof requestAnimationFrame !== 'function') {
        rig.yaw = from + delta;
        return;
      }
      const start = performance.now(),
        token = (this.cameraTurn = {});
      const step = () => {
        if (this.cameraTurn !== token) return;
        const k = Math.min(1, (performance.now() - start) / (time * 1000));
        rig.yaw = from + delta * k;
        if (k < 1) requestAnimationFrame(step);
      };
      step();
    });
    // The game camera's free cinematic mode (AotR's Zhar intro enters and leaves it at once): we have no such mode to
    // enter; End_Cinematic_Mode below, or the linked presentation's, ends what the scripts started.
    vm.global('Start_Cinematic_Mode', () => {});
    if (!this.game.setup?.linkedTactical) {
      vm.global('Fade_On', () => {});
      vm.global('Fade_Off', () => {});
      vm.global('End_Cinematic_Mode', () => {
        this.game.tacticalCinematics?.stop?.();
        this.localizedSFX = false;
        w.audio?.allowVO?.('localizedOff', true);
      });
    }
    vm.global(
      'DiscreteDistribution',
      (this.distributions = {
        __wrap: true,
        __name: 'DiscreteDistribution',
        __missing: this.absent('DiscreteDistribution'),
        Create: () => {
          const items = [];
          return {
            __wrap: true,
            __name: 'DiscreteDistribution',
            __dist: items,
            Is_Valid: () => true,
            __missing: this.absent('DiscreteDistribution'),
            Insert: (value, weight) => {
              items.push([value, Math.max(0, +weight || 0)]);
            },
            Sample: () => {
              let sum = 0;
              for (const [, x] of items) sum += x;
              let r = simRandom() * sum;
              for (const [v, x] of items) {
                r -= x;
                if (r <= 0) return v;
              }
              return items.length ? items[items.length - 1][0] : undefined;
            }
          };
        }
      })
    );
    vm.global('Game_Message', id => {
      const t = db.t(String(id || '')) || String(id || '');
      if (t && this.game.message) this.game.message(t);
    });
    vm.global('Enable_Fog', on => {
      if (this.land && typeof on === 'boolean') (w.game || this.game).environmentFogEnabled = on;
    });
    vm.global('Enable_Distance_Fog', (...args) => {
      const [on] = args;
      const environment = (w.game || this.game).map?.environment;
      if (args.length === 1 && typeof on === 'boolean' && environment?.fog) environment.fog.on = on;
    });
    vm.global('Hide_Object', (o, on) => {
      const x = this.wrap(this.of(o));
      if (x && x.Hide) x.Hide(on !== 0 && on !== false);
    });
    // A story's TRIGGER_AI in a battle reaches the AI scripts of that faction here, as on the galaxy.
    vm.global('Check_Story_Flag', (player, name, target, clear) => !!this.story?.checkAIFlag?.(player, name, target, clear));
    vm.global('Get_Story_Plot', name => this.story?.plotWrapper(name));
    vm.global('Story_Event', name => this.story?.signal('STORY_AI_NOTIFICATION', name));
    vm.global('FindPlanet', {
      __wrap: true,
      __name: 'FindPlanet',
      __call: name => this.story?.planet(this.story.galaxy?.planets.find(p => p.name.toUpperCase() === String(name).toUpperCase())),
      Get_All_Planets: () => this.story?.galaxy?.planets.filter(p => !p.background).map(p => this.story.planet(p)) || []
    });
    const weighted = () => {
      const list = [];
      const kinds = [];
      const add = (t, wgt) => {
        const ty = typeOf(t);
        if (ty) list.push([ty, +wgt || 0]);
        else if (typeof t === 'string' && t.trim()) kinds.push([t.trim().toUpperCase(), +wgt || 0]);
      };
      return {
        __wrap: true,
        __name: 'WeightedTypeList',
        __weighted: list,
        __kinds: kinds,
        Is_Valid: () => true,
        Parse: (names, weights) => {
          if (Array.isArray(names)) names.forEach((n, i) => add(n, Array.isArray(weights) ? weights[i] : weights));
          else {
            const parts = String(names || '')
              .split(',')
              .map(x => x.trim())
              .filter(Boolean);
            if (Array.isArray(weights)) parts.forEach((n, i) => add(n, weights[i]));
            else for (let i = 0; i + 1 < parts.length; i += 2) add(parts[i], parts[i + 1]);
          }
        },
        Add_Type: add,
        Get_Count: () => list.length,
        Get_Weight: t => {
          const ty = typeOf(t),
            e = list.find(x => x[0] === ty);
          return e ? e[1] : 0;
        },
        Get_Type_At: i => (list[+i - 1] ? this.type(list[+i - 1][0]) : undefined),
        __missing: this.absent('WeightedTypeList')
      };
    };
    vm.global(
      'WeightedTypeList',
      (this.weightedLists = { __wrap: true, __name: 'WeightedTypeList', Create: weighted, __missing: this.absent('WeightedTypeList') })
    );
    vm.global('Play_Bink_Movie', name => this.game.playScriptMovie?.(name));
    vm.global('Stop_Bink_Movie', () => this.game.stopScriptMovie?.());
    vm.global('Find_Hint', (type, hint) => {
      const t = typeOf(type);
      if (!t) return undefined;
      return this.wrap(hintedObjects(this, t, hint)[0]);
    });
    vm.global('Find_All_Objects_With_Hint', (...args) =>
      args.length === 1 && typeof args[0] === 'string' ? hintedObjects(this, null, args[0]).map(o => this.wrap(o)) : undefined
    );
    // a map prop or land sky gets its script object when a script first asks for its type
    const typeOf = n => {
      const t = (n && n.__type) || db.type(String(n || ''));
      if (t) w.revealScriptObjects?.(t);
      return t;
    };
    const playerOf = n => this.present((n && n.__player) || null);
    const live = () => [...w.selectables()].filter(e => !gone(e));
    const objects = () => {
      if (this.land || !w.squads) return [...live(), ...scriptMarkers(w).filter(m => !m.dead)];
      const out = [];
      for (const s of w.squads) if (!gone(s)) out.push(s);
      for (const u of w.units) if (!u.dead) out.push(u);
      out.sort((a, b) => a.id - b.id);
      for (const s of w.specialWeapons || []) if (!s.dead) out.push(s);
      for (const m of scriptMarkers(w)) if (!m.dead) out.push(m);
      return out;
    };
    const ofType = (e, t) =>
      e.type === t || e.scriptType === t || e.teamType === t || (!e.isSquad || this.land ? lead(e) && lead(e).type === t : false);
    // for story rewards: the wrapped objects of a type, in the order Find_All_Objects_Of_Type gives them
    this.objectsOfType = name => {
      const t = typeOf(name);
      return t
        ? objects()
            .filter(e => ofType(e, t))
            .map(e => this.wrap(e))
        : [];
    };
    vm.global('Hide_Sub_Object', (o, hide, name) => {
      const e = this.of(o),
        want = String(name || '').toUpperCase(),
        off = !(hide === 0 || hide === false);
      if (!e || !want) return;
      for (const u of e.isSquad ? e.fighters : e.members && e.members.length ? e.members : [e]) {
        const inst = u.model || u.inst;
        if (!inst || !inst.meshByName) continue;
        for (const [k, node] of inst.meshByName)
          if (k === want || k.startsWith(want + '#')) {
            node.visible = !off;
            node.userData.hidByBone = false;
            node.userData.scriptHid = off;
          }
      }
    });
    vm.global('Spawn_Special_Weapon', (name, player) => {
      const t = db.type(String(name ?? '')),
        p = playerOf(player);
      if (this.land || !w.specialWeapons || !t || !t.bool('Is_Special_Weapon_In_Space') || t.num('Special_Weapon_Index', -1) < 0 || !p)
        return undefined;
      const source = w.specialWeaponSource;
      if (!source) return undefined;
      const weapon = new SpecialWeapon(w, t, p, source.x, source.y, source.z || 0);
      w.specialWeapons.push(weapon);
      return this.wrap(weapon);
    });
    vm.global('Add_Radar_Blip', (where, name) => {
      const at = this.at(where),
        world = this.game.world;
      if (!at || typeof name !== 'string' || !world) return;
      const obj = this.of(where);
      (world.storyBlips ||= new Map()).set(name, obj ? { obj } : { x: at.x, y: at.y });
    });
    vm.global('Remove_Radar_Blip', name => {
      if (typeof name === 'string') this.game.world?.storyBlips?.delete(name);
    });
    vm.global('Set_Hint_At_Object', where => {
      const obj = this.of(where),
        at = this.at(where),
        world = this.game.world;
      if (!obj || !at || !world) return;
      const keys = (this.hintBlipKeys ||= new WeakMap());
      let key = keys.get(obj);
      if (!key) {
        this.hintBlipSeq = (this.hintBlipSeq || 0) + 1;
        key = `hint_${this.hintBlipSeq}`;
        keys.set(obj, key);
      }
      (world.storyBlips ||= new Map()).set(key, { obj });
      this.effect('scriptHighlight', { unit: obj, on: true, z: 0, small: false });
    });
    vm.global('Remove_Hint_At_Object', where => {
      const obj = this.of(where);
      if (!obj) return;
      const key = this.hintBlipKeys?.get(obj);
      if (key) {
        this.game.world?.storyBlips?.delete(key);
        this.hintBlipKeys.delete(obj);
      }
      this.effect('scriptHighlight', { unit: obj, on: false, z: 0, small: false });
    });
    vm.global('Get_Game_Mode', () => (this.land ? 'Land' : 'Space'));
    vm.global('Set_New_Environment', n => {
      this.game.setEnvironmentIndex?.(Number(n) || 0);
    });
    vm.global('Play_Lightning_Effect', (name, from, to) => {
      const lw = w.w,
        a = this.at(from),
        b = this.at(to),
        def = lw?.tables?.lightning?.get(String(name || '').toUpperCase());
      if (!lw?.bolts || !a || !b || !def) return;
      lw.bolts.push({
        a: { x: a.x, y: a.y, z: a.z || 0, aimZ: 0 },
        b: { x: b.x, y: b.y, z: b.z || 0, aimZ: 0 },
        effect: name,
        until: lw.time + def.bolts * def.every[1] + 1e-3
      });
    });
    this.localizedSFX = false;
    vm.global('Allow_Localized_SFX', on => {
      if (this.land) this.localizedSFX = on === true || on === 1;
    });
    // The engine keeps the three numbers as given, NaN and infinity included.
    const coordinate = value => (typeof value === 'number' ? value : +value || 0);
    vm.global('Create_Position', (x, y, z) => this.pos(coordinate(x), coordinate(y), coordinate(z)));
    vm.global('StringCompare', (a, b) => String(a ?? '').toUpperCase() === String(b ?? '').toUpperCase());
    vm.global('Is_Multiplayer_Mode', () => !!(this.game && this.game.setup && this.game.setup.net));
    vm.global('Cancel_Fast_Forward', () => {
      const g = this.game;
      if (g && !g.setup?.net && g.speed > 1 && g.setSpeed) g.setSpeed(1);
    });
    vm.global('Is_Campaign_Game', () => !!this.game?.setup?.campaign);
    vm.global('GetThreadID', () => 0);
    vm.global('_ScriptExit', () => {
      if (this.current) this.current.exit = true;
    });
    vm.global('GetCurrentTime', {
      __wrap: true,
      __name: 'GetCurrentTime',
      __call: () => (this.current?.story ? this.storyTime : w.time),
      Frame: () =>
        this.current?.story ? Math.fround(Math.fround(Math.floor(w.time * 30 + 1e-6)) * Math.fround(1 / 30)) : Math.round(w.time * 30)
    });
    vm.global('GameRandom', {
      __wrap: true,
      __name: 'GameRandom',
      __call: (a, b) => Math.floor(a + simRandom() * (b - a + 1)),
      Free_Random: (a, b) => Math.floor(a + simRandom() * (b - a + 1)),
      Get_Float: (a = 0, b = 1) => a + simRandom() * (b - a),
      // the battle's chance starts again from this number, so that the same things happen every time
      Set_Seed: seed => seedSim(Number(seed) >>> 0)
    });
    vm.global('GlobalValue', {
      __wrap: true,
      __name: 'GlobalValue',
      Get: key => {
        const unit = this.current?.e;
        return unitGlobal(this.values, this.eraGovernments, unit?.unitEra ?? unit?.squad?.unitEra, String(key));
      },
      Set: (k, v) => {
        this.values.set(String(k), v);
      }
    });
    // The local player. In multiplayer every machine has to mean the same side: the one whose campaign story asked for
    // the battle, else the first side people play.
    const localPlayer = () => {
      if (!this.game.setup?.net && !this.game.lockstepBattle) return this.game.human;
      const asked = String(this.game.setup?.linkedTactical?.player || '').toUpperCase();
      return (
        (asked && w.players.find(p => p.human && p.factionName.toUpperCase() === asked)) || w.players.find(p => p.human) || this.game.human
      );
    };
    const findPlayer = (this.findPlayer = name => {
      const n = String(name || '').toUpperCase();
      if (n === 'LOCAL') return this.player(localPlayer());
      if (n === 'NEUTRAL') return this.player(w.neutral);
      return this.player(
        w.players.find(player => player.factionName.toUpperCase() === n) ||
          (n === 'HOSTILE' && w.hostile) ||
          this.campaignPlayer(n) ||
          this.game.scriptPlayer?.(n) ||
          (n === 'HOSTILE' ? w.neutral : null)
      );
    });
    vm.global('Find_Player', findPlayer);
    vm.global('Evaluate_In_Galactic_Context', (name, player) => {
      const table = this.game.setup?.campaign?.galacticPerceptions,
        p = player && player.__player;
      if (!table || !p) return undefined;
      const value = table[String(p.factionName || '').toUpperCase()]?.[String(name || '').toUpperCase()];
      return typeof value === 'number' ? value : undefined;
    });
    vm.global('Find_Object_Type', n => this.type(typeOf(n)));
    // On land each soldier of a squad is an object of its own type in the original: a script that looks for the
    // soldier's type (Geonosis's GEONOSIAN, Fondor's CIVILIAN_INDEPENDENT_AI) gets one entry for each live soldier,
    // so its counts and caps match. The entry is the soldier's object (soldierWrap), whose orders reach its squad.
    const soldiersOfType = (e, t) => (this.land && e.members && !ofType(e, t) ? e.members.filter(u => !u.dead && u.type === t) : []);
    vm.global('Find_First_Object', n => {
      const t = typeOf(n);
      if (!t) return undefined;
      for (const e of objects()) {
        if (ofType(e, t)) return this.wrap(e);
        const soldier = soldiersOfType(e, t)[0];
        if (soldier) return this.wrap(soldier);
      }
      return undefined;
    });
    vm.global('Find_All_Objects_Of_Type', (a, b) => {
      const p = playerOf(a),
        t = p ? null : typeOf(a),
        cat =
          p && b
            ? String(b)
                .toUpperCase()
                .split('|')
                .map(s => s.trim())
                .filter(Boolean)
            : null;
      if (!p && !t && typeof a === 'string') {
        const of = playerOf(b);
        return objects()
          .filter(e => lead(e) && hasProp(e.scriptType || lead(e).type, a) && (!of || this.owner(e) === of))
          .map(e => this.wrap(e));
      }
      if (t) {
        const out = [];
        for (const e of objects()) {
          if (ofType(e, t)) out.push(this.wrap(e));
          else for (const soldier of soldiersOfType(e, t)) out.push(this.wrap(soldier));
        }
        return out;
      }
      return objects()
        .filter(e => (p ? this.owner(e) === p && (!cat?.length || (lead(e) && cat.some(c => lead(e).type.categories().has(c)))) : false))
        .map(e => this.wrap(e));
    });
    const lua = vm.lua;
    const spawnUnit = L => {
      const t = typeOf(vm.get(1, L)),
        where = vm.get(2, L),
        at = this.at(where),
        p = this.inBattle(playerOf(vm.get(3, L)));
      const now = () => {
        if (!t || !at || !p) return [];
        const from = this.of(where),
          free = w.freeSpot ? w.freeSpot(t, at.x, at.y) : null,
          e = w.spawn(t, p, free ? free.x : at.x, free ? free.y : at.y, from && from.heading !== undefined ? from.heading : 0);
        return e ? [this.wrap(e)] : [];
      };
      if (this.game.spawnNow) {
        const e = t && at && p ? this.game.spawnNow(t, p, at, true) : null;
        vm.push(
          (Array.isArray(e) ? e : e ? [e] : []).map(x => this.wrap(x)),
          L
        );
        return 1;
      }
      return whenArt(L, t, now);
    };
    const whenArt = (L, t, now) => {
      const wait = t && this.game.artFor ? this.game.artFor(t) : null,
        inst = this.current,
        side = inst && inst.running && L === inst.running.co ? inst.running : null;
      if (wait && inst && (side || (inst.thread && L === inst.thread.co))) {
        const owner = side || inst,
          hold = (owner.blocked = { ready: false });
        wait.then(() => {
          hold.ready = true;
        });
        return lua.lua_yieldk(L, 0, 0, L2 => {
          owner.blocked = null;
          vm.push(now(), L2);
          return 1;
        });
      }
      vm.push(now(), L);
      return 1;
    };
    spawnUnit.__raw = true;
    vm.global('Spawn_Unit', spawnUnit);
    const createObject = L => {
      const t = typeOf(vm.get(1, L)),
        at = this.at(vm.get(2, L)),
        p = this.inBattle(playerOf(vm.get(3, L)));
      if (!t || !at || !p) {
        vm.push(undefined, L);
        return 1;
      }
      if (t.tag.toLowerCase() === 'upgradeobject') {
        if (this.game.grantUpgrade) this.game.grantUpgrade(t, p);
        else w.applyUpgrade?.(p, t);
        vm.push(undefined, L);
        return 1;
      }
      if (w.scriptEffect && isEffectType(t)) {
        vm.push(this.wrap(w.scriptEffect(t, p, at)), L);
        return 1;
      }
      if (this.game.spawnNow) {
        const e = this.game.spawnNow(t, p, at);
        vm.push(e ? this.wrap(e) : undefined, L);
        return 1;
      }
      return whenArt(L, t, () => this.wrap(w.spawn(t, p, at.x, at.y, 0)));
    };
    const reinforceUnit = L => {
      const t = typeOf(vm.get(1, L)),
        where = vm.get(2, L),
        at = this.at(where),
        p = this.inBattle(playerOf(vm.get(3, L)));
      // With true/false for the position the unit does not drop in: it joins the player's reinforcement pool (the
      // original puts it in the conflict's galactic fleet), for Spawn_From_Reinforcement_Pool or the player to bring in.
      // AotR's Endor (Empire) adds the Executor this way and takes it straight out of the pool.
      if (t && p && typeof where === 'boolean') {
        (p.reinforcements ||= []).push(t);
        vm.push(undefined, L);
        return 1;
      }
      if (!t || !at || !p) {
        vm.push(undefined, L);
        return 1;
      }
      if (this.game.reinforceAt) {
        vm.push(this.game.reinforceAt(t, p, at, vm.get(5, L) !== false), L);
        return 1;
      }
      // The engine hands back a blocking status, not the unit: IsFinished() turns true once the unit has come in
      // (out of hyperspace, or formed up on land) and Result() is the table of what arrived. PGSpawnUnits'
      // ReinforceList and BlockOnCommand wait on it, and only then run the mission's callback.
      return whenArt(L, t, () => {
        const e = w.spawn(t, p, at.x, at.y, 0, { hyperspace: true });
        const arrived = () =>
          !e ||
          gone(e) ||
          !(e.forming || e.arriving || (e.isSquad ? e.fighters : e.members || [e]).some(u => u && u.hyper && typeof u.hyper === 'object'));
        return this.plans.block(arrived, () => (e && !gone(e) ? [this.wrap(e)] : undefined));
      });
    };
    createObject.__raw = reinforceUnit.__raw = true;
    vm.global('Create_Generic_Object', createObject);
    vm.global('Reinforce_Unit', reinforceUnit);
    const fromPool = L => {
      const t = typeOf(vm.get(1, L)),
        at = this.at(vm.get(2, L)),
        p = this.inBattle(playerOf(vm.get(3, L)));
      const pool = p && (p.reinforcements || []),
        i = t && pool ? pool.findIndex(x => (x?.type || x) === t) : -1;
      if (this.game.spawnFromPool) {
        const made = t && at && p ? this.game.spawnFromPool(t, p, at) : null;
        vm.push(made ? made.map(x => this.wrap(x)) : undefined, L);
        return 1;
      }
      if (!t || !at || !p || i < 0) {
        vm.push(undefined, L);
        return 1;
      }
      pool.splice(i, 1);
      const book = this.game.campaignBook,
        record = book?.waiting?.find(r => r.type === t && r.team === p.team?.id);
      if (record) book.waiting.splice(book.waiting.indexOf(record), 1);
      return whenArt(L, t, () => {
        const e = w.spawn(t, p, at.x, at.y, 0);
        w.bonusArrival?.(p, t, e);
        if (record && e) book.entity?.set(record.gid, e);
        w.recountPop?.();
        return e ? [this.wrap(e)] : undefined;
      });
    };
    fromPool.__raw = true;
    vm.global('Spawn_From_Reinforcement_Pool', fromPool);
    if (!this.land && this.game.setup?.emptyBattle) {
      // Wait inside the launching script so a paused flight keeps its reserve and
      // the caller still receives a real squadron when launches resume.
      vm.global('__flightPaused', name => {
        if (w.carrierFighters || !this.current?.e) return false;
        const type = typeOf(name);
        return !!type && isFighterFlight(type);
      });
      vm.exec(
        `local function gateLaunch(spawn)
          return function(unitType, ...)
            while __flightPaused(unitType) and coroutine.isyieldable() do coroutine.yield() end
            return spawn(unitType, ...)
          end
        end
        Spawn_Unit = gateLaunch(Spawn_Unit)
        Create_Generic_Object = gateLaunch(Create_Generic_Object)
        Reinforce_Unit = gateLaunch(Reinforce_Unit)
        Spawn_From_Reinforcement_Pool = gateLaunch(Spawn_From_Reinforcement_Pool)`,
        'paused launches'
      );
    }
    vm.global('Do_End_Cinematic_Cleanup', () => {
      const local = localPlayer() || w.viewer;
      for (const e of [...w.selectables()]) {
        const l = lead(e);
        if (gone(e) || !l || e.inEndCinematic || l.inEndCinematic || l.player === local || !(l.maxSpeed > 0 || l.speed > 0)) continue;
        const o = this.wrap(e);
        o.Hide?.(true);
        o.Teleport?.(this.pos(1, 1, 0));
      }
    });
    vm.global('Master_Volume_Restore', () => w.audio?.restoreMaster?.());
    const nearest = (from, pred) => {
      if (typeof w.nearestUnit === 'function' && w.squads) return nearestInSpace(from, pred);
      let best = null,
        bd = 1e18;
      for (const e of live()) {
        if (e === from || !pred(e)) continue;
        const d = dist(e, from);
        if (d < bd) {
          bd = d;
          best = e;
        }
      }
      return best;
    };
    // Squadrons win ties. Scripts can also find UNIT_AI mission objects without SELECTABLE.
    const nearestInSpace = (from, pred) => {
      let best = null,
        bestDistance = 1e18;
      for (const squad of w.squads) {
        if (squad === from || gone(squad) || !pred(squad)) continue;
        const distance = dist(squad, from);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = squad;
        }
      }
      const unit = w.nearestUnit(
        from,
        candidate =>
          !candidate.squad &&
          !candidate.isPad &&
          (candidate.selectable || (candidate.type.behaviors().has('UNIT_AI') && candidate.type.categories().size > 0)) &&
          pred(candidate)
      );
      return unit && dist(unit, from) < bestDistance ? unit : best;
    };
    const worth = u => {
      const l = lead(u);
      return l ? l.type.num('AI_Combat_Power', 0) * (l.healthFrac ?? 1) || 1 : 0;
    };
    vm.global('Find_Best_Local_Threat_Center', (list, radius) => {
      const us = (Array.isArray(list) ? list : []).map(o => this.of(o)).filter(e => !gone(e)),
        r = +radius || 300;
      let best = null,
        top = 0;
      for (const a of us) {
        let s = 0,
          x = 0,
          y = 0,
          n = 0;
        for (const b of us)
          if (dist(a, b) <= r) {
            s += worth(b);
            x += b.x;
            y += b.y;
            n++;
          }
        if (s > top) {
          top = s;
          best = { x: x / n, y: y / n };
        }
      }
      return best ? new Multi(this.pos(best.x, best.y, 0), top) : new Multi(undefined, 0);
    });
    vm.global('Get_Most_Defended_Position', (o, player) => {
      const from = this.at(o),
        p = playerOf(player);
      if (!from || !p) return undefined;
      const own = w.units.filter(u => !u.dead && u.player.team === p.team && !u.isPad && !u.isFighter);
      let best = null,
        top = 0;
      for (const a of own) {
        if (dist(a, from) > 6000) continue;
        let s = 0;
        for (const b of own) if (dist(a, b) <= 1200) s += worth(b) * (b.isStructure ? 3 : 1);
        if (s > top) {
          top = s;
          best = a;
        }
      }
      return best ? this.pos(best.x, best.y, 0) : undefined;
    });
    vm.global('FogOfWar', {
      __wrap: true,
      __name: 'FogOfWar',
      __missing: this.absent('FogOfWar'),
      Reveal_All: player => {
        const target = playerOf(player);
        if (!target || target.absent) return;
        // A service can fill the same player fog buffer every tick.
        if (w.reveals.some(reveal => reveal.playerOnly === target.id)) return;
        w.reveals.push({
          playerOnly: target.id, team: target.team, pl: target, x: 0, y: 0, r: 1e7,
          until: Infinity, by: this.current, env: this.current?.env
        });
      },
      Temporary_Reveal: (player, where, radius) => {
        const p = playerOf(player),
          at = this.at(where),
          e = this.of(where);
        if (!p || !at) return undefined;
        const r = +radius || (e && (e.radius || e.visualRadius)) || 10;
        const shown = {
          team: p.team,
          pl: p,
          x: at.x,
          y: at.y,
          r,
          until: w.time + 1,
          by: this.current,
          env: this.current && this.current.env
        };
        w.reveals.push(shown);
        w.applyReveal?.(shown);
        return undefined;
      },
      Reveal: (player, where, radius) => {
        const p = playerOf(player),
          at = this.at(where);
        if (!p || !at) return undefined;
        const r = {
          team: p.team,
          pl: p,
          x: at.x,
          y: at.y,
          r: +radius || 500,
          until: Infinity,
          by: this.current,
          env: this.current && this.current.env
        };
        w.reveals.push(r);
        return this.revealWrap(r);
      }
    });
    vm.global('FindDeadlyEnemy', o => {
      const us = o && o.__force ? o.__force.units : [this.of(o)].filter(Boolean);
      const sum = new Map();
      for (const e of us)
        for (const u of e.isSquad ? e.fighters : e.members || [e])
          for (const [who, rec] of u.hurtBy || []) {
            const v = rec.v * Math.exp(-(w.time - rec.at) / HARM_FADE);
            if (v > 0.5 && !gone(who)) sum.set(who, (sum.get(who) || 0) + v);
          }
      let best = null,
        bv = 0;
      for (const [who, v] of sum)
        if (v > bv) {
          bv = v;
          best = who;
        }
      return best ? this.wrap(best.squad && (best.squad.isSquad || best.squad.members) ? best.squad : best) : undefined;
    });
    vm.global('Project_By_Unit_Range', (unit, place) => {
      const a = this.at(unit),
        b = this.at(place);
      if (!a || !b) return undefined;
      const u = unit && unit.__force ? lead(unit.__force.units[0]) : lead(this.of(unit)),
        d = Math.hypot(b.x - a.x, b.y - a.y);
      if (!(d > 1e-6)) return undefined;
      const reach = (u && (u.maxRange || u.range)) || 800;
      return this.pos(b.x + ((b.x - a.x) / d) * reach, b.y + ((b.y - a.y) / d) * reach, 0);
    });
    vm.global('Find_Nearest_Space_Field', (o, kind) => {
      const a = this.at(o),
        k = String(kind || '').toUpperCase();
      let best = null,
        bd = 1e18;
      for (const f of a ? w.fields : []) {
        if (k === 'ASTEROID' ? !f.asteroid : k === 'NEBULA' ? !f.nebula : false) continue;
        const d = Math.hypot(f.x - a.x, f.y - a.y);
        if (d < bd) {
          bd = d;
          best = f;
        }
      }
      return best ? this.pos(best.x, best.y, 0) : undefined;
    });
    const findTarget = (who, perception, kinds, fraction = 1, reach = 0, rc = null) => {
      const inst = this.current,
        ai = (who && who.__force && who.__force.inst.ai) || (inst && inst.ai),
        mind = ai && ai.mind;
      if (!mind) return undefined;
      const want = String(kinds || '').toUpperCase(),
        from = this.at(who),
        name = String(perception || '').toUpperCase(),
        p = ai.player;
      const cands = [],
        list = ai.findable ? ai.findable(want) : null;
      if (list) for (const { t, thing } of list) cands.push({ t, out: () => (thing ? this.wrap(thing) : this.pos(t.x, t.y, 0)), at: t });
      else {
        if (/LOCATION/.test(want)) for (const pl of ai.places) cands.push({ t: pl, out: () => this.pos(pl.x, pl.y, 0), at: pl });
        const units = (foe, struct) => {
          for (const u of w.units) {
            if (u.dead || u.player.id < 0 || u.isPad || (u.squad && u.squad.fighters[0] !== u)) continue;
            if ((u.player.team !== p.team) !== foe || !!u.isStructure !== struct) continue;
            if (foe && ai.enemies && !ai.enemies.includes(u)) continue;
            cands.push({ t: (ai.targetOf || mindTarget.unit)(u), out: () => this.wrap(u.squad || u), at: u });
          }
        };
        if (/ENEMY_UNIT|ENEMY(?!_)/.test(want)) units(true, false);
        if (/ENEMY_STRUCTURE|ENEMY(?!_)/.test(want)) units(true, true);
        if (/FRIENDLY_UNIT|FRIENDLY(?!_)/.test(want)) units(false, false);
        if (/FRIENDLY_STRUCTURE|FRIENDLY(?!_)/.test(want)) units(false, true);
      }
      let best = [],
        top = -Infinity;
      for (const c of cands) {
        if (reach > 0 && from && Math.hypot(c.at.x - from.x, c.at.y - from.y) > reach) continue;
        if (rc && !reachableFrom(mind, rc, c.t)) continue;
        const v = mind.fn(name, c.t);
        if (!(v > 0)) continue;
        c.v = v;
        best.push(c);
        if (v > top) top = v;
      }
      best = best.filter(c => c.v >= top * Math.min(1, Math.max(0, +fraction || 1)) - 1e-9);
      return best.length ? best[Math.floor(simRandom() * best.length)].out() : undefined;
    };
    const reachableFrom = (mind, rc, t) => {
      if (!mind.route || !mind.zoneOf || !t || !t.zone || !rc.from) return true;
      const k = ['NO_THREAT', 'LOW_THREAT', 'MEDIUM_THREAT', 'HIGH_THREAT', 'ANY_THREAT'].indexOf(rc.name);
      if (k < 0) return false;
      if (k === 4) return true;
      const tol =
        k === 0
          ? 0
          : db.constants.num(
              ['Low_Threat_Reachability_Tolerance', 'Medium_Threat_Reachability_Tolerance', 'High_Threat_Reachability_Tolerance'][k - 1],
              1000
            );
      const r = mind.route(mind.zoneOf(rc.from.x, rc.from.y), t.zone);
      return r >= 0 && Math.floor(r / 65536) * 100 <= tol;
    };
    vm.global('Purge_Goals', player => {
      const p = playerOf(player),
        me = this.current;
      for (const inst of this.plans.live)
        if (inst !== me && inst.ai.player === p && inst.state === 'run' && inst.removable !== false) inst.purged = true;
    });
    vm.global('FindTarget', {
      __wrap: true,
      __name: 'FindTarget',
      __call: findTarget,
      Reachable_Target: (player, perception, kinds, reachability, fraction, origin, most) =>
        findTarget(
          origin || player,
          perception,
          kinds,
          fraction,
          +most || 0,
          origin ? { name: String(reachability || '').toUpperCase(), from: this.at(origin) } : null
        ),
      __missing: this.absent('FindTarget')
    });
    this.messages = new Map();
    vm.global('_CustomScriptMessage', (file, text) => {
      const k = String(file || '');
      let l = this.messages.get(k);
      if (!l) this.messages.set(k, (l = []));
      if (l.length < 20000) l.push(String(text));
    });
    vm.global('Find_Nearest', (o, a, b, c) => {
      const entity = this.of(o);
      // A force with no surviving members still has a search position at the origin.
      const origin = entity ? (gone(entity) ? null : entity) : this.at(o) || (o?.__force && { x: 0, y: 0, z: 0 });
      if (!origin) throw new Error('Find_Nearest - parameter 1 is already dead; cannot extract a position from it.');
      const name = typeof a === 'string' ? a.trim().toUpperCase() : '',
        names = name
          .split('|')
          .map(n => n.trim())
          .filter(Boolean),
        p = playerOf(name ? b : a),
        mine = (name ? c : b) !== false,
        type = name && names.length === 1 ? typeOf(name) : null;
      const kindOf = x => {
        // a squadron or company answers to its own type's name as well, not only to that of its members
        if (type && ofType(x, type)) return true;
        const u = lead(x),
          t = u && (u.scriptType || u.type);
        if (!t) return false;
        const c = x.cats ? x.cats() : t.categories();
        return names.some(n => hasProp(t, n) || c.has(n) || t.name.toUpperCase() === n);
      };
      return this.wrap(
        nearest(
          origin,
          x =>
            (!name || kindOf(x)) &&
            !x.isPad &&
            x.player !== w.neutral &&
            x.player.id >= 0 &&
            (!p || ((mine ? x.player.team === p.team : x.player.team !== p.team) && (!w.fog || mine || w.canSee(p, lead(x) || x))))
        )
      );
    });
    vm.global('EvaluatePerception', (name, player, tgt) => {
      const p = playerOf(player),
        brain = p && this.brains.get(p);
      if (this.game.perceive) return this.game.perceive(p, String(name || '').toUpperCase(), this.of(tgt));
      if (!brain) return 0;
      const mind = (this.minds ||= new Map()).get(p) && this.mindAt === w.time ? this.minds.get(p) : null;
      const m =
        mind ||
        new SpaceMind(brain, w, p, {
          enemies: w.units.filter(u => !u.dead && u.player.id >= 0 && u.player.team !== p.team && u.targetableUnit)
        });
      if (!mind) {
        if (this.mindAt !== w.time) this.minds.clear();
        this.mindAt = w.time;
        this.minds.set(p, m);
      }
      const e = this.of(tgt),
        u = lead(e);
      return m.fn(String(name || '').toUpperCase(), u ? mindTarget.unit(u) : null);
    });
  }

  losses() {
    const inst = this.scoring,
      vm = this.vm,
      w = this.world;
    if (!inst || inst.state !== 'run' || inst.env === undefined) return null;
    if (!inst.asksLosses) {
      inst.asksLosses = true;
      vm.run(
        'function __Losses(pid) local all = TacticalKillStatsTable; local t = all and death_index and all[death_index] and all[death_index][pid]; local out = {}; if type(all) ~= "table" then return nil end; if t then for ty, pe in pairs(t) do table.insert(out, ty.Get_Name()); table.insert(out, pe.kills) end end; return out end',
        'losses',
        inst.env
      );
    }
    const out = new Map();
    for (const p of w.players) {
      if (p.id < 0) continue;
      const r = vm.call(inst.env, '__Losses', p.id);
      if (!r.ok || !Array.isArray(r.value)) return null;
      const m = out.get(p.team) || out.set(p.team, new Map()).get(p.team);
      for (let i = 0; i + 1 < r.value.length; i += 2) {
        const t = db.type(String(r.value[i]));
        if (t) m.set(t, (m.get(t) || 0) + (+r.value[i + 1] || 0));
      }
    }
    return out;
  }

  tell(name, ...args) {
    const inst = this.scoring;
    if (!inst || inst.state === 'over') return undefined;
    if (inst.state !== 'run') {
      if (this.told.length < 400) this.told.push([name, args]);
      return undefined;
    }
    this.current = inst;
    let r;
    try {
      r = this.vm.call(inst.env, name, ...args);
    } finally {
      this.current = null;
    }
    if (!r.ok && !r.missing) this.errors.set('GameScoring.' + name, r.error);
    return r.ok ? r.value : undefined;
  }

  contrast() {
    if (this.contrastTable) return this.contrastTable;
    const src = this.source('PGAICOMMANDS');
    if (src === undefined) return null;
    const table = new Map();
    if (typeof src === 'string') {
      const vals = new Map();
      const env = this.vm.environment({
        __contrast: (kind, list) => {
          if (list && list.__weighted)
            table.set(String(kind || '').toUpperCase(), { types: new Map(list.__weighted), kinds: list.__kinds || [] });
        },
        Script: {
          __wrap: true,
          __name: 'PGAICommands',
          Get_Name: () => 'PGAICommands',
          Debug_Should_Issue_Event_Alert: () => false,
          __missing: this.absent('Script')
        },
        ThreadValue: {
          __wrap: true,
          __name: 'ThreadValue',
          __call: k => vals.get(String(k)),
          Get: k => vals.get(String(k)),
          Set: (k, v) => {
            vals.set(String(k), v);
          },
          Reset: () => vals.clear()
        },
        GetEvent: { __wrap: true, __name: 'GetEvent', Reset: () => {}, __call: () => undefined, Params: () => undefined }
      });
      try {
        const err = this.vm.run(src, 'PGAICommands', env);
        if (err && String(err).includes('@@need')) {
          this.vm.free(env);
          return null;
        }
        this.vm.set(env, 'PlanDefinitionLoad', true);
        this.vm.call(env, 'Base_Definitions');
        this.vm.run('for i, e in pairs(EnemyContrastTypes or {}) do __contrast(e, FriendlyContrastTypes[i]) end', 'contrast', env);
      } finally {
        this.vm.free(env);
      }
    }
    if (table.size || typeof src !== 'string') this.contrastTable = table;
    return table;
  }

  goodAgainst(mine, theirs) {
    const table = this.contrast();
    if (!table) return false;
    let most = 0;
    const kinds = mine.categories();
    for (const k of theirs.categories()) {
      const list = table.get(k);
      if (!list) continue;
      let v = list.types.get(mine);
      if (v === undefined) {
        v = 1;
        for (const [name, wgt] of list.kinds)
          if (wgt !== 1 && kinds.has(name)) {
            v = wgt;
            break;
          }
      }
      if (v > most) most = v;
    }
    return most > 1;
  }

  logged(cmd) {
    const host = this;
    const log = (kind, us, text) => {
      const i = host.current,
        u = us && us[0],
        side = (i && (i.ai || i.player)) || (u && (u.player || host.game.world?.sidePlayers?.[u.side]));
      D.log(
        kind,
        host.land ? 'L' : 'S',
        host.world.time,
        who(side),
        (i && i.plan && i.goal ? i.goal + ': ' : '') + group(us) + ' ' + text,
        !i ? '' : i.plan ? 'plan' : i.fs ? 'freestore' : 'story'
      );
    };
    const out = { ...cmd };
    if (cmd.move)
      out.move = (us, x, y, attack, exact, through) => {
        if (D.on) log(attack ? 'attackmove' : 'move', us, (attack ? 'attack-move' : 'move') + ' to ' + targetOf({ x, y }));
        return cmd.move(us, x, y, attack, exact, through);
      };
    if (cmd.attack)
      out.attack = (us, t, hp, through) => {
        if (D.on) log('attack', us, 'attack ' + nameOf(t) + (hp ? ' at ' + hp.kind : ''));
        return cmd.attack(us, t, hp, through);
      };
    if (cmd.guard)
      out.guard = (us, t, through, spot) => {
        if (D.on) log('guard', us, 'guard ' + (t ? nameOf(t) : targetOf(spot)));
        return cmd.guard(us, t, through, spot);
      };
    if (cmd.stop)
      out.stop = us => {
        if (D.on) log('stop', us, 'stop');
        return cmd.stop(us);
      };
    if (cmd.ability)
      out.ability = (e, kind, on, t) => {
        if (D.on) log('ability', [e], (on === false ? 'off ' : 'use ') + kind + (t ? ' on ' + targetOf(t) : ''));
        return cmd.ability(e, kind, on, t);
      };
    if (cmd.garrison)
      out.garrison = (e, t) => {
        if (D.on) log('move', [e], 'garrison into ' + nameOf(t));
        return cmd.garrison(e, t);
      };
    return out;
  }

  freeStore(player, name, units, ai = null) {
    if (!this.land && ai && this.game.ais && !this.game.ais.includes(ai)) return;
    const had = this.instances.find(instance => instance.fs && instance.player === player && instance.state !== 'over');
    if (!name || (had && !had.restored)) return;
    const inst = had || {
      global: true,
      fs: true,
      player,
      ai,
      name,
      key: name.toUpperCase(),
      state: 'new',
      next: 0,
      prox: [],
      events: [],
      values: new Map(),
      exit: false,
      mainAt: 0
    };
    inst.ai = ai;
    inst.setup = () => {
      this.vm.set(inst.env, 'PlayerObject', this.player(player));
      this.vm.set(inst.env, 'FreeStore', this.freeStoreWrap(inst));
    };
    const due = new WeakMap();
    let phase = 0;
    inst.pollEachStep = true;
    inst.poll = () => {
      if (!inst.mainAt) return;
      const time = this.world.time,
        every = inst.rate;
      this.current = inst;
      try {
        for (const e of units()) {
          if (gone(e) || this.locked(e)) continue;
          let at = due.get(e);
          if (at === undefined) due.set(e, (at = time + ((phase++ % 8) / 8) * every));
          if (time < at) continue;
          due.set(e, time + every);
          const before = e.order;
          const r = this.vm.call(inst.env, 'On_Unit_Service', this.wrap(e));
          if (!r.ok && !r.missing) {
            this.errors.set(name + '.On_Unit_Service', r.error);
            break;
          }
          if (this.freeStoreOrdered(e, before)) {
            e.order.fs = true;
            e.fsKind = e.order.kind;
          }
        }
      } finally {
        this.current = null;
      }
    };
    if (had) {
      had.restored = false;
      return;
    }
    this.add(inst);
  }

  // Whether On_Unit_Service gave the unit its orders. A land squad's order is worked out afresh on every read, so
  // there it is the step from idle to busy; a unit that kept its own orders (a guard post) stays out of the free store.
  freeStoreOrdered(e, before) {
    if (!e.order) return false;
    if (!this.land) return e.order !== before;
    return (!before || before.kind === 'idle') && e.order.kind !== 'idle';
  }

  freeStoreWrap(inst) {
    return (inst.fsWrap ||= {
      __wrap: true,
      __name: 'FreeStore',
      __fsOf: inst,
      __missing: this.absent('FreeStore'),
      Get_Name: () => inst.name
    });
  }

  attach() {
    const w = this.world;
    for (const e of [...w.units, ...(w.squads || []), ...scriptMarkers(w)]) {
      // A land company can appear in Spawn_Unit before its members determine each squad's Lua_Script.
      if (e.scripted || e.dead || (this.land && e.forming)) continue;
      e.scripted = true;
      // The flight of a standalone fighter already runs its script and owns its movement orders.
      const type = e.scriptType || e.type,
        name = type.str('Lua_Script');
      // the scripts of the wrecks it can leave are read now, so they start with the wreck
      if (!this.land) for (const wreck of wreckScripts(type)) this.source(wreck.toUpperCase());
      if (!this.land && e.isFighter && e.squad?.type === e.type) continue;
      if (!name || this.inert.has(type)) continue;
      e.ownScript = this.add({
        e,
        name,
        key: name.toUpperCase(),
        state: 'new',
        next: 0,
        prox: [],
        events: [],
        values: new Map(),
        exit: false
      });
    }
  }

  start(inst) {
    const vm = this.vm,
      src = this.source(inst.key);
    if (src === undefined) return false;
    if (src === null) {
      inst.state = 'over';
      return false;
    }
    const need = msg => typeof msg === 'string' && msg.includes('@@need');
    const fail = (where, msg) => {
      if (need(msg)) {
        this.drop(inst);
        inst.state = 'new';
        return false;
      }
      this.errors.set(inst.name, where + ': ' + msg);
      this.drop(inst);
      inst.state = 'over';
      return false;
    };
    inst.prox = [];
    inst.events = [];
    inst.values.clear();
    inst.exit = false;
    inst.threads = [];
    inst.threadIds = 0;
    inst.running = null;
    this.makeEnv(inst);
    this.current = inst;
    try {
      const err = vm.run(src, inst.name, inst.env);
      if (err) return fail('load', err);
      const d = vm.call(inst.env, 'Base_Definitions');
      if (!d.ok && !d.missing) return fail('Base_Definitions', d.error);
      return this.started(inst);
    } finally {
      this.current = null;
    }
  }

  makeEnv(inst) {
    const vm = this.vm;
    const values = {
      Script: {
        __wrap: true,
        __name: inst.name,
        Get_Name: () => inst.name,
        Debug_Should_Issue_Event_Alert: () => false,
        __missing: this.absent('Script')
      },
      ThreadValue: (() => {
        const of = () => {
          const t = inst.running || inst;
          return (t.values ||= new Map());
        };
        return {
          __wrap: true,
          __name: 'ThreadValue',
          __call: k => of().get(String(k)),
          Get: k => of().get(String(k)),
          Set: (k, v) => {
            of().set(String(k), v);
          },
          Reset: () => of().clear()
        };
      })(),
      Create_Thread: {
        __wrap: true,
        __name: 'Create_Thread',
        __call: (name, arg) => {
          const t = vm.thread(inst.env, String(name));
          if (!t) return -1;
          t.id = ++inst.threadIds;
          t.arg = arg;
          t.values = new Map();
          inst.threads.push(t);
          return t.id;
        },
        Is_Thread_Active: id => inst.threads.some(t => t.id === id),
        Kill: id => {
          const t = inst.threads.find(t => t.id === id);
          if (t && t !== inst.running) {
            vm.free(t.ref);
            inst.threads = inst.threads.filter(x => x !== t);
          }
        }
      },
      GetEvent: {
        __wrap: true,
        __name: 'GetEvent',
        Reset: () => {
          inst.events.length = 0;
        },
        __call: () => {
          const ev = inst.events.shift();
          inst.params = ev ? ev.params : undefined;
          return ev ? ev.fn : undefined;
        },
        Params: () => inst.params
      }
    };
    if (inst.mode) Object.assign(values, this.modes.values(inst));
    inst.env = vm.environment(values);
    this.persistence?.owned(inst, values);
    return inst.env;
  }

  started(inst) {
    const vm = this.vm;
    const fail = () => {
      this.drop(inst);
      inst.state = 'over';
      return false;
    };
    {
      if (inst.e) vm.set(inst.env, 'Object', this.wrap(inst.e));
      if (inst.setup) inst.setup();
      if (inst.begin) {
        if (!inst.begin()) return fail();
        inst.thread = null;
        inst.state = 'run';
        inst.services = 0;
        return true;
      }
      inst.thread = vm.thread(inst.env, 'main');
      if (!inst.thread && !inst.story) return fail();
      inst.rate = Math.max(inst.story ? 1 / 30 : 0.05, +vm.read(inst.env, 'ServiceRate') || (inst.story ? 0.2 : 1));
      if (inst.fs) {
        inst.mainEvery = inst.rate;
        inst.rate = Math.max(0.25, +vm.read(inst.env, 'UnitServiceRate') || 2);
      }
      inst.state = 'run';
      inst.services = 0;
      return true;
    }
  }

  drop(inst) {
    if (inst.thread) {
      this.vm.free(inst.thread.ref);
      inst.thread = null;
    }
    for (const t of inst.threads || []) this.vm.free(t.ref);
    inst.threads = [];
    if (inst.fns) {
      for (const r of inst.fns.values()) if (r) this.vm.free(r);
      inst.fns.clear();
    }
    if (inst.events) inst.events.length = 0;
    if (inst.env !== undefined) {
      this.vm.free(inst.env);
      inst.env = undefined;
    }
  }

  // Every object within the registered range, each service. The scripts expect all of them in one service:
  // DARTHVADER.LUA counts 10 distinct units between two OnUpdate resets before it tries FORCE_WHIRLWIND, and
  // nothing in the scripts or the data names a cap. In space the objects are the individual ships and
  // fighters, not the squadrons: SLAVE_I.LUA ("Don't track sub-squadron individuals") and the FoC hero
  // scripts turn a fighter or bomber into its squadron with Get_Parent_Object(). Land still reports the
  // squads or companies of world.selectables(). In space the units come from the unit grid, in world order.
  //
  // The engine calls the callbacks there and then, inside the object's Service_Wrapper(): PGBASE's PumpEvents
  // services every Register_Prox object (Process_Proximities) and the script's own Object before it marks the thread
  // as pumping, and each callback is a protected call of its own, so its error ends that callback only.
  //
  // A callback that sleeps cannot yield out of that protected call in the engine. The stock scripts avoid it: the
  // Sleeps of M04's Prox_StartDestroyers_B and M06's PROX_Dialog_Prison01_Frontdoor are commented out, and the other
  // callbacks hand waits to Create_Thread or Register_Timer. Coruscant's Prox_AdeptsTaunts still sleeps until its
  // chatter ends. Here such a callback goes on as a thread of the script, with its own ThreadValues, and its prox
  // fires no more callbacks until it ends. Run from the GetEvent queue instead, it set the pumping thread's
  // InPumpEvents and ended the mission's main thread.
  serviceProximity(e) {
    const inst = this.current;
    if (!inst || !inst.prox?.length || gone(e)) return;
    const running = inst.running;
    try {
      for (const prox of inst.prox.filter(p => p.of === e && !p.busy)) {
        for (const o of this.proximityHits(prox)) {
          if (gone(e) || !inst.prox.includes(prox) || prox.busy) break;
          const t = this.vm.threadOf(prox.fn, inst.name + ' (proximity)');
          if (!t) break;
          t.id = ++inst.threadIds;
          t.values = new Map();
          inst.running = t;
          const r = this.vm.resume(t, this.wrap(e), this.wrap(o));
          if (r.done) {
            if (r.error) this.errors.set(inst.name + ' (proximity)', r.error);
            this.vm.free(t.ref);
            continue;
          }
          prox.busy = t;
          t.prox = prox;
          inst.threads.push(t);
        }
      }
    } finally {
      inst.running = running;
    }
  }
  // The engine's area watch asks the object grid for every object whose bounding box meets a box reaching the range
  // out from the watched object on each axis, so a ship counts once its hull edge is that close, not its centre
  // (Kessel's prisoner shuttles are rescued by the Sundered Heart coming alongside, 75 from the shuttle). On land
  // the objects found are the soldiers themselves, each reported on its own.
  proximityHits(prox) {
    const w = this.world,
      centre = prox.of,
      r = prox.range;
    const inBox = o => {
      const hl = o.halfLen ?? o.radius ?? 0,
        hw = o.halfWid ?? o.radius ?? 0,
        c = Math.abs(Math.cos(o.heading || 0)),
        s = Math.abs(Math.sin(o.heading || 0));
      return Math.abs(o.x - centre.x) <= r + c * hl + s * hw && Math.abs(o.y - centre.y) <= r + s * hl + c * hw;
    };
    const take = o => {
      if (o === centre || gone(o) || (prox.who && o.player !== prox.who)) return;
      if (this.land && o.members?.length && !o.mapMarker && o.members.some(u => this.isSoldier(u))) {
        for (const member of o.members) {
          if (member.dead || member === centre || !inBox(member)) continue;
          // A solo unit running its own script is already represented by the team in Find_First_Object.
          hits.push(o.members.length === 1 && o.scriptType === member.type ? o : member);
        }
        return;
      }
      if (inBox(o)) hits.push(o);
    };
    const hits = [];
    if (typeof w.near !== 'function' || !w.squads) {
      for (const o of w.selectables()) take(o);
      return hits;
    }
    const own = centre.isSquad ? centre.fighters : null;
    for (const unit of w.near(centre, r * Math.SQRT2 + 200, (this.proximityNear ||= [])))
      if (unit.dead) continue;
      else if (unit.squad) {
        if (!unit.squad.dead && !(own && own.includes(unit))) take(unit);
      } else if (unit.selectable && !(unit.isPad && unit.padChild)) take(unit);
    return hits;
  }

  service(inst) {
    const t0 = performance.now();
    try {
      this.serviceStep(inst);
    } finally {
      const ms = performance.now() - t0;
      if (ms > 200) {
        const w = this.world,
          err = this.errors.get(inst.name) || this.errors.get(inst.name + ' (thread)'),
          e = {
            script: inst.name,
            ms: Math.round(ms),
            time: Math.round(w.time),
            units: w.units.length,
            squads: w.squads ? w.squads.length : 0,
            error: err ? String(err).slice(0, 1500) : null
          };
        this.slow.push(e);
        if (this.slow.length > 20) this.slow.shift();
        console.warn('Slow script step', JSON.stringify(e));
      }
    }
  }

  serviceStep(inst) {
    const vm = this.vm,
      w = this.world,
      e = inst.e;
    const clock = inst.story ? this.storyTime : w.time;
    if (!inst.global && gone(e)) {
      this.drop(inst);
      inst.state = 'over';
      return;
    }
    if (inst.blocked) {
      if (!inst.blocked.ready) {
        inst.next = clock + 0.1;
        return;
      }
    }
    if (inst.poll && !inst.pollEachStep) inst.poll();
    this.current = inst;
    let r;
    try {
      if (inst.fs && w.time < inst.mainAt) r = { done: false };
      else {
        const waits = vm.requireWaits;
        // a failing call in a story script (a mod's broken event handler) is skipped and the script goes on
        if (inst.thread && inst.story) inst.thread.isolate = true;
        r = inst.thread ? vm.resume(inst.thread) : { done: false };
        this.reportSkipped(inst, r.skipped);
        // The main thread stopped in a require whose file is still on its way: in the engine that code
        // runs at once, so try again next step instead of a whole service interval later.
        inst.loading = !r.done && vm.requireWaits !== waits;
        if (inst.fs) inst.mainAt = w.time + inst.mainEvery;
      }
      if (!inst.blocked)
        for (const t of inst.threads.slice()) {
          if (t.blocked && !t.blocked.ready) continue;
          inst.running = t;
          if (inst.story) t.isolate = true;
          const tr = vm.resume(t, t.arg);
          inst.running = null;
          this.reportSkipped(inst, tr.skipped);
          if (tr.error && tr.error.includes('@@need')) {
            r = { done: true, error: tr.error };
            break;
          }
          if (tr.done || tr.value === false) {
            if (t.prox) t.prox.busy = null;
            if (tr.error && !inst.exit) this.errors.set(inst.plan ? inst.name : inst.name + ' (thread)', tr.error);
            vm.free(t.ref);
            inst.threads = inst.threads.filter(x => x !== t);
          }
        }
    } finally {
      this.current = null;
      inst.running = null;
    }
    if (inst.blocked && !r.done) {
      inst.next = clock + 0.1;
      return;
    }
    inst.services++;
    if (r.error && r.error.includes('@@need')) {
      this.drop(inst);
      inst.state = inst.story ? 'over' : 'new';
      if (inst.story) this.errors.set(inst.name, 'Runtime module was not prefetched; story stopped to prevent replay: ' + r.error);
      return;
    }
    if (r.error && !inst.exit) this.errors.set(inst.name, r.error);
    if (r.done || r.value === false || inst.exit || (inst.plan && !inst.threads.length)) {
      // A script whose main simply returned on its first service does nothing for any object of its type, so
      // later objects of that type are not given one. A ScriptExit() is left out: the stock scripts call it
      // for one object only (when Object.Get_Owner().Is_Human(), DARTHVADER.LUA, SLAVE_I.LUA, INTERDICTOR.LUA
      // and others), and an AI-owned object of the same type keeps its own script, as in the original.
      if (inst.services === 1 && !r.error && e && r.done && !inst.exit && r.value !== false) this.inert.add(e.scriptType || e.type);
      this.drop(inst);
      inst.state = 'over';
    }
    if (inst.loading && inst.state === 'run') inst.next = clock;
  }

  // Each failed call once per script, so a handler that fails on every service doesn't flood the log.
  reportSkipped(inst, skipped) {
    if (!skipped) return;
    const seen = (this.skippedSeen ||= new WeakMap()).get(inst) || new Set();
    this.skippedSeen.set(inst, seen);
    for (const s of skipped) {
      const key = s.call + ' ' + s.error;
      if (seen.has(key)) continue;
      seen.add(key);
      this.errors.set(inst.name + ' (skipped ' + s.call + ')', s.text);
      console.error(
        'Story script ' +
          inst.name +
          ': the call into ' +
          s.call +
          ' from ' +
          s.from +
          ' failed and was skipped, the script goes on: ' +
          s.text
      );
    }
  }

  async prime() {
    const w = this.world;
    this.attach();
    const s = this.scoring;
    if (s && s.state === 'new') {
      this.source(s.key);
      while (this.fetching) await new Promise(r => setTimeout(r, 10));
      if (this.start(s)) {
        s.next = w.time + simRandom() * 0.3;
        for (const [name, args] of this.told.splice(0)) this.tell(name, ...args);
      }
    }
    const mine = this.instances.filter(i => i.e && !i.plan && !i.story && !i.fs && i.state === 'new');
    for (let round = 0; round < 8; round++) {
      for (const inst of mine) if (inst.state === 'new') this.source(inst.key);
      while (this.fetching) await new Promise(r => setTimeout(r, 10));
      let waiting = 0;
      for (const inst of mine) {
        if (inst.state !== 'new') continue;
        if (this.start(inst)) {
          inst.next = w.time + inst.rate;
          this.service(inst);
        } else if (inst.state === 'new') waiting++;
      }
      if (!waiting) break;
    }
    // Scripts that stopped in a require get their files and carry on before the battle starts, as the
    // engine runs every object's script on creation.
    for (let round = 0; round < 32; round++) {
      const loading = mine.filter(inst => inst.state === 'run' && inst.loading);
      if (!loading.length) break;
      while (this.fetching) await new Promise(r => setTimeout(r, 10));
      for (const inst of loading) if (inst.state === 'run') this.service(inst);
    }
  }

  update(dt) {
    const w = this.world;
    this.attach();
    this.modes?.update();
    this.stepDiversions();
    if (!w.aiSuspended) this.plans.update();
    let started = 0;
    const list = this.instances,
      n = list.length,
      budget = this.budgetMs ?? Infinity,
      t0 = budget < Infinity ? performance.now() : 0;
    const first = budget < Infinity && n ? (this.turn = ((this.turn || 0) + 1) % n) : 0;
    for (let i = 0; i < n; i++) {
      const inst = list[(first + i) % n];
      if (budget < Infinity && performance.now() - t0 > budget) break;
      if (inst.story || inst.mode || ((w.aiSuspended || this.commanderIdle?.(inst.player || inst.ai?.player)) && (inst.plan || inst.fs))) continue;
      if (inst.state === 'new') {
        if (started < 2 && !this.fetching && this.start(inst)) {
          started++;
          inst.next = w.time + simRandom() * 0.3;
          if (inst === this.scoring) for (const [name, args] of this.told.splice(0)) this.tell(name, ...args);
        }
        continue;
      }
      if (inst.state === 'run' && w.time >= inst.next) {
        inst.next = w.time + inst.rate;
        this.service(inst);
      }
      if (inst.state === 'run' && inst.pollEachStep && !inst.blocked) inst.poll();
    }
    if (this.instances.length > 64 && this.instances.some(i => i.state === 'over'))
      this.instances = this.instances.filter(i => i.state !== 'over');
  }

  async settle(ms = 4000) {
    const w = this.world,
      t0 = performance.now();
    for (;;) {
      w.refresh?.();
      this.attach();
      let left = 0;
      for (const inst of this.instances) {
        if (inst.story || inst.plan || inst.mode) continue;
        if (inst.state === 'new') {
          if (!this.fetching && this.start(inst)) {
            if (inst === this.scoring) for (const [name, args] of this.told.splice(0)) this.tell(name, ...args);
          } else {
            left++;
            continue;
          }
        }
        if (inst.state === 'run' && (inst.services || 0) < 2) {
          this.service(inst);
          inst.next = w.time + simRandom() * inst.rate;
          if (inst.state === 'run' && inst.services < 2) left++;
        }
      }
      // A company can finish its opening steps while its vehicles are still loading.
      // Their own scripts may deploy the infantry on the next pass.
      if ((!left && !w.spawnsPending) || performance.now() - t0 > ms) break;
      await new Promise(r => setTimeout(r, 20));
    }
  }

  addStoryScript(name, plot) {
    const inst = {
      global: true,
      story: true,
      plot,
      name,
      key: String(name)
        .replace(/\.lua$/i, '')
        .replace(/[\\.]/g, '/')
        .toUpperCase(),
      state: 'new',
      next: 0,
      prox: [],
      events: [],
      values: new Map(),
      exit: false
    };
    this.add(inst);
    this.storyInstances.push(inst);
    this.source(inst.key);
    return inst;
  }
  storyCallback(inst, name) {
    if (inst.env == null) return;
    const previous = this.current;
    this.current = inst;
    try {
      const result = this.vm.call(inst.env, 'Story_Event_Trigger', name);
      if (!result.ok && !result.missing) this.errors.set(inst.name, result.error);
    } finally {
      this.current = previous;
    }
  }
  storyEscape() {
    let handled = false;
    for (const inst of this.storyInstances) {
      if (inst.env == null) continue;
      const previous = this.current;
      this.current = inst;
      try {
        const result = this.vm.call(inst.env, 'Story_Handle_Esc');
        if (!result.missing) {
          handled = true;
          if (!result.ok) this.errors.set(inst.name, result.error);
        }
      } finally {
        this.current = previous;
      }
    }
    return handled;
  }
  updateStory(dt = 0) {
    this.storyTime += Math.max(0, +dt || 0);
    for (const inst of this.storyInstances) {
      if (inst.state === 'new' && !this.fetching) this.start(inst);
      if (inst.state === 'run' && this.storyTime >= inst.next) {
        inst.next = this.storyTime + inst.rate;
        this.service(inst);
      }
    }
  }
  async compileAll(ms = 8000) {
    const t0 = performance.now(),
      pause = () => new Promise(r => setTimeout(r, 20));
    while (performance.now() - t0 < ms && (this.fetching || !this.plans.ready)) await pause();
    for (const [key, src] of this.sources) {
      if (performance.now() - t0 > ms) break;
      if (typeof src === 'string') {
        this.vm.compile(src, key);
        await null;
      }
    }
    return t0;
  }

  async warm(ms = 8000) {
    const t0 = await this.compileAll(ms),
      pause = () => new Promise(r => setTimeout(r, 20));
    while (performance.now() - t0 < ms) {
      this.update(0);
      this.updateStory(0);
      if (!this.fetching && (!this.scoring || this.scoring.state !== 'new') && this.storyInstances.every(i => i.state !== 'new')) break;
      await pause();
    }
  }

  report() {
    const by = {};
    for (const i of this.instances) by[i.name + ' ' + i.state] = (by[i.name + ' ' + i.state] || 0) + 1;
    return {
      instances: by,
      inert: [...this.inert].map(t => t.name),
      errors: Object.fromEntries(this.errors),
      missing: Object.fromEntries([...this.missing].sort((a, b) => b[1] - a[1]))
    };
  }
}
