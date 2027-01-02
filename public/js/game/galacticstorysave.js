import { db } from '../gamedata.js';
import { LuaPersist, joinedGame } from '../luapersist.js';
import { generatedPlotSave, restoreGeneratedPlot } from './randomstory.js';
import { EngineHash } from './enginehash.js';

const key = s =>
  String(s || '')
    .replace(/\\/g, '/')
    .toUpperCase();
export const STORY_SAVE_VERSION = 1;

const modScript = (host, id) => (host.mods)?.running.find(inst => inst.mode.id === id);

export function installPersistence(host) {
  const persist = (host.persist = new LuaPersist(host.vm));
  persist.checkCode = () => joinedGame(host.game?.setup);
  host.envOwners = new WeakMap();
  persist.hooks.describe = o => describeObject(host, o);
  persist.hooks.resolve = d => resolveObject(host, d);
  persist.hooks.bound = t => {
    const o = host.envOwners.get(t);
    if (o && (o.kind === 'oenv' || o.kind === 'oloaded') && !host.savingObjects?.has(o.i)) return undefined;
    return o ? o.kind + ':' + o.i : undefined;
  };
  persist.hooks.boundTable = name => {
    const colon = name.indexOf(':'),
      kind = name.slice(0, colon),
      i = name.slice(colon + 1);
    if (kind === 'menv' || kind === 'mloaded') {
      const script = modScript(host, i);
      if (script?.env == null) return null;
      const env = persist.refValue(script.env).value;
      return kind === 'menv' ? env : host.vm.envInfo.get(env)?.loaded;
    }
    const inst =
      kind === 'oenv' || kind === 'oloaded'
        ? [...(host.objectScripts?.values() || [])].find(o => o && o.oid === +i)
        : host.instances[+i];
    if (kind === 'oenv' || kind === 'oloaded') {
      if (!inst || inst.env == null) return null;
      const env = persist.refValue(inst.env).value;
      return kind === 'oenv' ? env : host.vm.envInfo.get(env)?.loaded;
    }
    if (!inst || inst.env == null) return null;
    const info = host.vm.envInfo.get(persist.refValue(inst.env).value);
    return kind === 'env' ? persist.refValue(inst.env).value : info?.loaded;
  };
  persist.freezePerms();
  return persist;
}

// While a save runs the galaxy does not change, so every record's place is looked up once.
// The map holds the same first match the scan below finds: planets in order, then fleets with
// units, then objects the story created.
let placed = null;
function placeIndex(host) {
  const g = host.game.galaxy,
    map = new Map(),
    put = (r, at) => {
      if (!map.has(r)) map.set(r, at);
    };
  for (const p of g.planets)
    for (const [code, list] of [
      ['g', 'groundStructures'],
      ['o', 'orbitalStructures'],
      ['r', 'garrison']
    ]) {
      const l = p[list];
      if (l) for (let i = 0; i < l.length; i++) put(l[i], { l: code, p: p.index, i });
    }
  let f = 0;
  for (const fleet of g.fleets) {
    if (!fleet.units.length) continue;
    for (let i = 0; i < fleet.units.length; i++) put(fleet.units[i], { f, i });
    f++;
  }
  for (let c = 0; c < host.created.length; c++) put(host.created[c], { c });
  return map;
}

export function withPlaces(host, fn) {
  if (placed?.host === host) return fn();
  const outer = placed;
  placed = { host, map: placeIndex(host) };
  try {
    return fn();
  } finally {
    placed = outer;
  }
}

export function locate(host, record) {
  if (record.stationPlanet) return record.dead ? null : { l: 's', p: record.stationPlanet.index };
  if (placed?.host === host) {
    const at = placed.map.get(record);
    return at ? { ...at } : null;
  }
  const g = host.game.galaxy;
  for (const p of g.planets)
    for (const [code, list] of [
      ['g', 'groundStructures'],
      ['o', 'orbitalStructures'],
      ['r', 'garrison']
    ]) {
      const i = p[list]?.indexOf(record);
      if (i >= 0) return { l: code, p: p.index, i };
    }
  const fleets = g.fleets.filter(f => f.units.length);
  for (let f = 0; f < fleets.length; f++) {
    const i = fleets[f].units.indexOf(record);
    if (i >= 0) return { f, i };
  }
  const c = host.created.indexOf(record);
  if (c >= 0) return { c };
  return null;
}

function describeObject(host, o) {
  if (o.__inst?.mode) return { k: 'mod', i: o.__inst.mode.id, w: o.__hostName };
  if (o.__inst) return o.__inst.oid !== undefined && !host.instances.includes(o.__inst) ? { k: 'oinst', i: o.__inst.oid, w: o.__hostName } : { k: 'inst', i: host.instances.indexOf(o.__inst), w: o.__hostName };
  if (o.__plotRef) return { k: 'plot', n: o.__plotRef.name, o: o.__plotRef.owner };
  if (o.__eventRef) return { k: 'ev', n: o.__eventRef.plot.name, o: o.__eventRef.plot.owner, e: o.__eventRef.name };
  if (o.__planet) return { k: 'pl', i: o.__planet.index };
  if (o.__effect) {
    const { id, type, planet, bone, ended } = o.__effect;
    return { k: 'fx', id, p: planet, t: type.name, b: bone, ended: ended || type.num('Particle_Lifetime_Frames', 0) > 0 };
  }
  if (o.__object) {
    const object = o.__object,
      record = object.record || object,
      where = locateObject(host, record);
    const flags = {};
    if (object.noAI) flags.noAI = 1;
    if (object.deleteAfterBattle) flags.del = 1;
    if (object.finalBlowOwner) flags.fb = object.finalBlowOwner;
    return {
      k: 'ob',
      ...(where || { dead: 1 }),
      // A planet can lose its entire surface while the campaign scripts are suspended.
      ...(!where || isSurfaceLocation(where) ? { t: object.type.name, ow: object.owner } : {}),
      ...(Object.keys(flags).length ? { fl: flags } : {})
    };
  }
  if (o.__force) return { k: 'fl', o: (o.__objects || []).map(x => describeObject(host, { __object: x })) };
  if (o.__moveBlock)
    return {
      k: 'mb',
      o: o.__moveBlock.objects.map(x => describeObject(host, { __object: x })),
      to: o.__moveBlock.to,
      born: o.__moveBlock.born
    };
  if (o.__type) return { k: db.hardpoint(o.__type.name) === o.__type ? 'hp' : 'ty', n: o.__type.name };
  if (o.__faction !== undefined) return { k: 'pc', n: o.__faction };
  if (o.__pos) return { k: 'ps', x: o.x, y: o.y, z: o.z };
  if (o.__dist) {
    const it = [];
    for (const [v, w] of o.__dist) {
      if (v && typeof v === 'object') {
        const d = describeObject(host, v);
        if (!d) return undefined;
        it.push([{ o: d }, w]);
      } else it.push([{ v }, w]);
    }
    return { k: 'dd', it };
  }
  if (o.__weighted) return { k: 'wt', it: o.__weighted.map(([t, w]) => [t.name, w]) };
  return undefined;
}

function locateObject(host, record) {
  if (record.memberOf) {
    const at = locate(host, record.memberOf),
      j = at ? host.membersOf(record.memberOf).indexOf(record) : -1;
    return j >= 0 ? { m: at, j } : null;
  }
  return locate(host, record);
}

function isSurfaceLocation(location) {
  const list = (location.m || location).l;
  return list === 'r' || list === 'g';
}

function objectAt(host, d) {
  if (d.m) {
    const holder = recordAt(host, d.m);
    const record = holder?.record && host.membersOf(holder.record)[d.j];
    return record ? { record, planet: holder.planet, owner: holder.owner } : null;
  }
  return recordAt(host, d);
}

const blankInstance = si => ({
  name: si.name,
  key: si.key,
  scoring: si.scoring,
  state: si.state,
  env: null,
  thread: null,
  events: [],
  tags: si.tags.slice(),
  history: si.history.slice(),
  values: new Map(),
  threads: [],
  next: si.next,
  exit: si.exit,
  initialized: si.initialized,
  starts: si.starts,
  needs: si.needs.slice(),
  rate: si.rate ?? undefined
});

export function recordAt(host, d) {
  const g = host.game.galaxy;
  let record, planet, owner;
  if (d.c !== undefined) record = host.created[d.c];
  else if (d.f !== undefined) {
    const fleet = g.fleets.filter(f => f.units.length)[d.f];
    record = fleet?.units[d.i];
    planet = g.planets[fleet?.planet];
    owner = fleet?.owner;
  } else if (d.l) {
    planet = g.planets[d.p];
    if (d.l === 's' && planet) {
      record = host.stationRecord(planet);
      owner = record?.owner;
    } else record = planet?.[{ g: 'groundStructures', o: 'orbitalStructures', r: 'garrison' }[d.l]]?.[d.i];
  } else return undefined;
  return record ? { record, planet, owner } : null;
}

function resolveObject(host, d) {
  const g = host.game.galaxy;
  switch (d.k) {
    case 'inst':
      return host.instances[d.i]?.hostValues?.[d.w];
    case 'mod':
      return modScript(host, d.i)?.hostValues?.[d.w];
    case 'oinst':
      return [...(host.objectScripts?.values() || [])].find(o => o && o.oid === d.i)?.hostValues?.[d.w];
    case 'plot':
      return host.plotWrapperOf([...host.plots.values()].find(p => key(p.name) === key(d.n) && key(p.owner) === key(d.o)));
    case 'ev': {
      const plot = [...host.plots.values()].find(p => key(p.name) === key(d.n) && key(p.owner) === key(d.o)),
        e = plot?.events.get(key(d.e));
      return e && host.eventWrapperOf(plot, e);
    }
    case 'pt':
      return host.planningTarget(g.planets[d.i]);
    case 'pl':
      return host.planet(g.planets[d.i]);
    case 'fx':
      return host.restoredEffect(d);
    case 'ty':
      return host.type(db.type(d.n));
    case 'hp':
      return host.type(db.hardpoint(d.n));
    case 'pc':
      return host.player(d.n);
    case 'ps':
      return host.position(d.x, d.y, d.z);
    case 'fl':
      return host.fleet(d.o.map(x => resolveObject(host, x)));
    case 'mb':
      return host.moveBlock(
        d.o.map(x => resolveObject(host, x)?.__object).filter(o => o && !o.dead),
        d.to,
        d.born
      );
    case 'wt': {
      const list = host.weightedTypes.Create();
      for (const [name, w] of d.it) list.Add_Type(name, w);
      return list;
    }
    case 'dd': {
      const dist = host.distributions.Create();
      for (const [x, w] of d.it) dist.Insert(x.o ? resolveObject(host, x.o) : x.v, w);
      return dist;
    }
    case 'ob': {
      let found = objectAt(host, d);
      if (found === undefined || (!found && d.t && isSurfaceLocation(d) && host.game.galaxy.planets[(d.m || d).p]?.destroyed))
        found = { record: { type: db.type(d.t), owner: d.ow, planet: null, pos: [0, 0, 0], dead: true } };
      if (!found) return undefined;
      const { record, planet, owner } = found;
      const wrapper = host.object(record, planet, owner),
        object = wrapper.__object;
      if (d.fl) {
        if (d.fl.noAI) object.noAI = true;
        if (d.fl.del) object.deleteAfterBattle = true;
        if (d.fl.fb) object.finalBlowOwner = d.fl.fb;
      }
      return wrapper;
    }
  }
  return undefined;
}

// One script with all it keeps, written into a save session, and the way back.
export function writeInstance(s, persist, inst) {
  const th = t =>
    t && {
      co: s.enc({ type: 8, value: t.co }),
      started: !!t.started,
      id: t.id ?? null,
      arg: s.js(t.arg),
      values: t.values ? s.js(t.values) : null
    };
  return {
    name: inst.name,
    key: inst.key,
    scoring: !!inst.scoring,
    state: inst.state,
    next: inst.next,
    exit: !!inst.exit,
    initialized: !!inst.initialized,
    starts: inst.starts,
    rate: inst.rate ?? null,
    tags: inst.tags.slice(),
    history: inst.history.slice(),
    needs: inst.needs.slice(),
    initialCallbacks: s.js(inst.initialCallbacks ?? null),
    plot: inst.plot ? { name: inst.plot.name, owner: inst.plot.owner } : null,
    ...(inst.side ? { side: inst.side } : {}),
    params: s.js(inst.params),
    values: s.js(inst.values),
    env: inst.env == null ? null : s.enc(persist.refValue(inst.env)),
    thread: th(inst.thread),
    threads: inst.threads.map(th),
    events: inst.events.map(e => ({ fn: s.js(e.fn ?? null), params: s.js(e.params), release: !!e.release }))
  };
}

export function fillInstance(persist, restored, si, inst) {
  inst.initialCallbacks = restored.js(si.initialCallbacks) || undefined;
  inst.params = restored.js(si.params);
  inst.values = restored.js(si.values);
  const thread = t => {
    if (!t) return null;
    const tv = restored.value(t.co);
    return {
      co: tv.value,
      ref: persist.newRef(tv),
      started: t.started,
      ...(t.id !== null ? { id: t.id } : {}),
      arg: restored.js(t.arg),
      ...(t.values ? { values: restored.js(t.values) } : {})
    };
  };
  inst.thread = thread(si.thread);
  inst.threads = si.threads.map(thread);
  inst.events = si.events.map(e => ({
    ...(restored.js(e.fn) ? { fn: restored.js(e.fn) } : {}),
    params: restored.js(e.params),
    ...(e.release ? { release: true } : {})
  }));
}

export function saveStory(host) {
  const vm = host.vm,
    persist = host.persist;
  if (!persist) throw new Error('the story has no persistence');
  if (host.running || host.current || vm.L.errorJmp) throw new Error('the story scripts are running');
  return withPlaces(host, () => saveStoryPlaced(host));
}

function saveStoryPlaced(host) {
  const objects = [...(host.objectScripts || [])]
    .filter(([record]) => !record.dead)
    .map(([record, inst]) => [locateObject(host, record), inst])
    .filter(([at]) => at);
  host.savingObjects = new Set(objects.filter(([, inst]) => inst && inst.env != null).map(([, inst]) => inst.oid));
  try {
    return writeStory(host, objects);
  } finally {
    host.savingObjects = null;
  }
}

function writeStory(host, objects) {
  const persist = host.persist;
  const s = persist.begin();
  const planInst = inst => writeInstance(s, persist, inst);
  const out = {
    v: STORY_SAVE_VERSION,
    time: host.time,
    scriptLead: host.scriptLead || 0,
    serviceTime: host.serviceTime,
    lastLogicTick: host.lastLogicTick,
    storyGoalId: host.storyGoalId,
    goals: s.js(host.storyGoals),
    goalAt: host.storyGoalAt || 0,
    objectives: host.objectives.snapshot(),
    neutralized: [...(host.neutralized || [])],
    flags: host.flags.snapshot(),
    values: s.js(host.values),
    scoringInboxes: s.js(host.scoringInboxes || new Map()),
    battleClasses: (host.battleClasses || [[], []]).map(set => [...set]),
    aiFlags: [...host.aiFlags].map(([k, set]) => [k, [...set]]),
    created: host.created.map(o => ({
      t: o.type.name,
      ow: o.owner,
      p: o.planet ? o.planet.index : -1,
      pos: o.pos.slice(),
      dead: !!o.dead,
      ...(o.noAI ? { noAI: 1 } : {})
    })),
    ...(host.bountyOn !== undefined ? { bountyOn: !!host.bountyOn } : {}),
    ...(host.speaking?.length ? { speaking: host.speaking.slice() } : {}),
    ...(host.speechDone?.length ? { speechDone: host.speechDone.slice() } : {}),
    plotBuckets: host.plotHash?.buckets || 8,
    plots: [...host.plots.values()].map(p => ({
      name: p.name,
      owner: p.owner,
      scriptName: p.scriptName || '',
      ...(p.active === false ? { suspended: true } : {}),
      ...(p.generated ? { generated: generatedPlotSave(p) } : {}),
      events: [...p.events.values()].map(e => ({
        name: e.name,
        state: s.js({
          completed: e.completed,
          active: e.active,
          disabled: e.disabled,
          elapsedFrom: e.elapsedFrom,
          ...(e.inactiveDelay > 0 ? { inactiveFrom: e.inactiveFrom } : {}),
          params: e.params,
          rewards: e.rewards,
          reward: e.reward,
          dialog: e.dialog,
          entries: e.entries,
          battleCount: e.battleCount || 0,
          ...(e.sideFrom ? { sideFrom: e.sideFrom } : {}),
          ...(e.sideRewards ? { sideRewards: e.sideRewards } : {}),
          ...(e.sideDialogs ? { sideDialogs: e.sideDialogs } : {}),
          remainingCounts: e.remainingCounts || null,
          timed: host.timedEvents.has(e)
        })
      }))
    })),
    instances: host.instances.map(planInst),
    objectSeq: host.objectSeq || 0,
    objectScripts: objects.map(([at, inst]) => (inst ? { at, oid: inst.oid, ...planInst(inst) } : { at, none: 1 }))
  };
  out.lua = s.end();
  if (host.mods) out.mods = host.mods.save();
  return out;
}

export async function restoreStory(host, data) {
  const vm = host.vm,
    persist = host.persist;
  if (data.v !== STORY_SAVE_VERSION) throw new Error('this save was written by another version of the story');
  if (persist.checkCode()) {
    // the scripts the saved functions come from are read before the save is checked against them
    for (const chunk of persist.chunksOf(data.lua)) vm.chunkSource(chunk);
    while (host.pending?.size) await Promise.all([...host.pending.values()]);
  }
  host.time = data.time;
  host.scriptLead = +data.scriptLead || 0;
  host.serviceTime = data.serviceTime;
  host.lastLogicTick = data.lastLogicTick;
  host.storyGoalId = data.storyGoalId;
  host.plots.clear();
  host.plotHash = new EngineHash();
  host.plotHash.buckets = data.plotBuckets || 8;
  host.eventTypes.clear();
  host.timedEvents.clear();
  host.inactivityEvents?.clear();
  host.storyScripts.clear();
  for (const sp of data.plots) {
    if (sp.generated) restoreGeneratedPlot(host, sp);
    else await host.readPlot(sp.name, sp.scriptName, sp.owner);
  }
  host.plotHash = new EngineHash();
  host.plotHash.buckets = data.plotBuckets || 8;
  const ids = [...host.plots.entries()];
  for (const sp of data.plots) {
    const hit = ids.find(([, p]) => key(p.name) === key(sp.name) && key(p.owner) === key(sp.owner));
    if (hit) host.hashPlot(hit[0], hit[1]);
  }
  for (const [id, p] of ids) host.hashPlot(id, p);
  host.instances.length = 0;
  for (const si of data.instances) {
    const inst = blankInstance(si);
    host.instances.push(inst);
    if (si.plot) {
      const plot = [...host.plots.values()].find(p => key(p.name) === key(si.plot.name) && key(p.owner) === key(si.plot.owner));
      if (plot && si.side && plot.instance) host.linkCopy(plot.instance, inst, si.side);
      else if (plot) {
        inst.plot = plot;
        plot.instance = inst;
        host.storyScripts.set(plot, inst);
      }
    }
    if (si.scoring) host.scoring = inst;
    if (si.env !== null) inst.env = host.environment(inst);
  }
  // created objects come first: object scripts and Lua values refer to them by index
  host.created.length = 0;
  for (const c of data.created)
    host.created.push({
      type: db.type(c.t),
      owner: c.ow,
      planet: c.p >= 0 ? host.game.galaxy.planets[c.p] : null,
      pos: c.pos.slice(),
      dead: c.dead,
      ...(c.noAI ? { noAI: true } : {})
    });
  host.objectCache = null;
  host.objectScripts = new Map();
  host.objectSeq = data.objectSeq || 0;
  const objects = [],
    orphans = [];
  for (const so of data.objectScripts || []) {
    const at = objectAt(host, so.at);
    if (!at) {
      if (so.none || so.env === null) continue;
      const lost = { ...blankInstance(so), oid: so.oid },
        holder = {};
      host.objectScripts.set(holder, lost);
      lost.env = host.environment(lost);
      orphans.push([holder, lost]);
      continue;
    }
    if (so.none) {
      host.objectScripts.set(at.record, null);
      continue;
    }
    const inst = { ...blankInstance(so), oid: so.oid, object: at.record };
    inst.objectWrapper = host.object(at.record, at.planet || undefined, at.owner || at.record.owner || at.planet?.owner);
    host.objectScripts.set(at.record, inst);
    if (so.env !== null) inst.env = host.environment(inst);
    objects.push([so, inst]);
  }
  const restored = persist.restore(data.lua);
  const fill = (si, inst) => fillInstance(persist, restored, si, inst);
  data.instances.forEach((si, i) => fill(si, host.instances[i]));
  for (const [so, inst] of objects) fill(so, inst);
  for (const [holder, lost] of orphans) {
    host.drop(lost);
    host.objectScripts.delete(holder);
  }
  host.values = restored.js(data.values);
  host.scoringInboxes = data.scoringInboxes ? restored.js(data.scoringInboxes) : new Map();
  host.storyGoals = restored.js(data.goals);
  host.storyGoalAt = +data.goalAt || 0;
  if (data.objectives) host.objectives.restore(data.objectives);
  host.neutralized = new Map(data.neutralized || []);
  host.battleClasses = (data.battleClasses || [[], []]).map(list => new Set(list));
  host.aiFlags = new Map(data.aiFlags.map(([k, ids]) => [k, new Set(ids)]));
  if (data.bountyOn !== undefined) host.bountyOn = data.bountyOn;
  // a line cut off by the save counts as finished once the game goes on
  host.speaking = [];
  host.speechDone = [...(data.speechDone || []), ...(data.speaking || [])];
  for (const sp of data.plots) {
    const plot = [...host.plots.values()].find(p => key(p.name) === key(sp.name) && key(p.owner) === key(sp.owner));
    if (!plot) continue;
    // a plot a save had switched on stays on, also one an older save loaded late that now reads as suspended
    if (sp.suspended) plot.active = false;
    else if (plot.active === false) plot.active = true;
    for (const se of sp.events) {
      const e = plot.events.get(key(se.name));
      if (!e) continue;
      const st = restored.js(se.state),
        { timed, ...rest } = st;
      Object.assign(e, rest);
      if (timed) host.timedEvents.add(e);
      else host.timedEvents.delete(e);
    }
  }
  host.linkStoryGoals();
  host.objectCache = null;
  host.reasonCache.clear();
  if (restored.dropped.length) {
    const note = restored.dropped.length + ' value(s) loaded as nil: ' + restored.dropped.slice(0, 3).join('; ');
    console.warn('Story restore: ' + note);
    host.errors.set('Story restore', note);
  }
}
