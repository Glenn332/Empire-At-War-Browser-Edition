// The page's stock of craft models built ahead (model.js prebuildModel) in a Starfighter battle. Its squadrons come
// in waves, several at once: their craft take models from the stock instead of all building theirs in one frame. The
// stock is topped up a model at a time, on frames with time to spare, for each kind of craft the battle has.
// Before the battle goes live it is filled for the opening: the AI squadrons every side jumps in with (their kinds are
// the side's AI fighter pool, picked at random, so a little over an even share of each) and each pilot's pick. Those
// all arrive in the go-live step, and their models would otherwise all be built in one frame.
import * as THREE from '../../vendor/three/build/three.module.js';
import { getModelData, prebuildModel, prebuiltCount } from '../model.js';
import { db } from '../gamedata.js';
import { unitTeamColor } from './teamcolor.js';
import { sfSquadsPerSide } from './starfightermodes.js';

const LOOK_MS = 2000,
  // (models kept of each kind: a squadron's worth, at most)
  MOST = 6,
  // (a frame that has taken longer than this builds none)
  BUSY_MS = 14,
  // (before go-live: ms of each frame spent building the opening's models)
  OPEN_MS = 3;

// The models built for this battle's opening (by name): a ship of a type whose models are all here is made at once
// when it comes; one of another type is made a few at a time (sfnetclient.js reliableInTurn).
const opened = new Set();
export function preparedType(type) {
  if (!type) return false;
  const names = type.has('Squadron_Units') ? type.list('Squadron_Units') : [type.name];
  for (const n of names) {
    const m = getModelData(db.type(n)?.str('Space_Model_Name'));
    if (m && !opened.has(m.name)) return false;
  }
  return true;
}

export class CraftStock {
  constructor(world, renderer = null) {
    this.world = world;
    this.renderer = renderer; // (the page's: game/render.js)
    this.warm = []; // opening models built and not yet on the card
    this.warmed = new Set();
    opened.clear();
    this.want = new Map(); // model -> Map(team colour's value -> { color, n })
    this.open = new Map(); // the same, for the opening (until the battle goes live)
    this.lookAt = 0;
  }

  // Once a frame, `took` ms into it.
  frame(now, took) {
    const m = this.world.starfighterMode;
    if (m && !m.matchLive) {
      if (now >= this.lookAt) {
        this.lookAt = now + LOOK_MS;
        this.lookOpening(m);
      }
      const end = performance.now() + OPEN_MS;
      while (performance.now() < end && this.buildOne(this.open, true));
      if (this.warm.length) this.warmOne();
      return;
    }
    if (this.open.size) this.open = new Map();
    this.warm.length = 0;
    if (now >= this.lookAt) {
      this.lookAt = now + LOOK_MS;
      this.look();
    }
    if (took > BUSY_MS) return;
    this.buildOne(this.want);
  }

  // Builds one model `wants` is short of; false when it is short of none.
  buildOne(wants, warm = false) {
    for (const [model, byColor] of wants)
      for (const [key, { color, n }] of byColor)
        if (prebuiltCount(model, color) < n) {
          const inst = prebuildModel(model, color, 1),
            seen = model.name + '|' + key;
          if (warm) opened.add(model.name);
          if (warm && inst?.root && !this.warmed.has(seen)) {
            this.warmed.add(seen);
            this.warm.push(inst.root);
          }
          return true;
        }
    return false;
  }

  // How many models `wants` is still short of (for tests and timing runs).
  short(wants = this.open) {
    let n = 0;
    for (const [model, byColor] of wants) for (const { color, n: want } of byColor.values()) n += Math.max(0, want - prebuiltCount(model, color));
    return n;
  }

  // One opening model's first draw, out of sight (into a 4x4 target), before go-live: its geometry and textures go to
  // the card, and its shaders are made for the screen, now rather than in the frames after go-live (each new kind of
  // ship cost those up to 65 ms). One model a Hangar frame.
  warmOne() {
    const root = this.warm.shift(),
      R = this.renderer,
      gl = R?.renderer;
    if (!root || !gl?.compile || !gl.setRenderTarget || root.parent) return;
    const scene = (this.warmScene ||= new THREE.Scene()),
      culled = [];
    scene.add(root);
    root.updateMatrixWorld(true);
    root.traverse(o => {
      if (o.isMesh) {
        culled.push([o, o.frustumCulled]);
        o.frustumCulled = false;
      }
    });
    const was = gl.getRenderTarget ? gl.getRenderTarget() : null;
    try {
      gl.compile(scene, R.camera);
      R.instances?.warmModel?.(root, gl, R.camera);
      gl.setRenderTarget((this.warmTarget ||= new THREE.WebGLRenderTarget(4, 4)));
      gl.render(scene, R.camera);
    } catch (e) {
      console.warn('craft stock: warm-up', e);
      this.renderer = null;
    } finally {
      gl.setRenderTarget(was);
      scene.remove(root);
      for (const [o, f] of culled) o.frustumCulled = f;
    }
  }

  // `n` more of `craft` flown by `player`, with the model and team colour its unit takes (sim.js takeModelShape), and
  // the models its hardpoints attach in the same colour (sim.js attachHardpoint).
  add(wants, craft, player, n) {
    if (!(n > 0)) return;
    const w = this.world,
      color = player && player.id >= 0 ? unitTeamColor(w.colorize !== false, craft, player.factionName, player.color) : null,
      put = model => {
        if (!model) return;
        let byColor = wants.get(model);
        if (!byColor) wants.set(model, (byColor = new Map()));
        const key = color ? color.getHex() : -1,
          had = byColor.get(key);
        byColor.set(key, { color, n: (had?.n || 0) + n });
      };
    put(getModelData(craft.str('Space_Model_Name')));
    if (this.hardpoints !== false && craft.has('HardPoints'))
      for (const name of craft.list('HardPoints')) {
        const att = db.hardpoint(name)?.str('Model_To_Attach');
        if (att) put(getModelData(att));
      }
  }

  // `n` squadrons of `type` flown by `player`: each of its craft.
  addSquads(wants, type, player, n) {
    const per = new Map();
    for (const name of type.has('Squadron_Units') ? type.list('Squadron_Units') : [type.name]) {
      const craft = db.type(name);
      if (craft) per.set(craft, (per.get(craft) || 0) + 1);
    }
    for (const [craft, k] of per) this.add(wants, craft, player, k * n);
  }

  // What the opening brings (starfightermode.js beginLiveBattle, starfighterai.js spawnAiWave).
  lookOpening(m) {
    const w = this.world,
      wants = new Map();
    for (const team of m.teams || []) {
      const st = m.teamState?.get(team.id),
        pool = (st?.fleet?.aiFighters || []).map(n => db.type(n)).filter(Boolean),
        // (every AI pilot of a side has its colour: starfightermode.js init)
        base = w.players.find(p => p.team === team);
      if (!st || !base) continue;
      const humans = w.players.filter(p => p.team === team && p.human),
        squads = m.rules?.openingWave ? m.rules.openingWave(Math.max(0, sfSquadsPerSide(m.kind, m.options) - humans.length)) : 0;
      if (pool.length && squads > 0) {
        const even = squads / pool.length,
          each = Math.min(squads, Math.ceil(even + 0.5 * Math.sqrt(even)));
        for (const t of pool) this.addSquads(wants, t, base, each);
      }
      // the side's fleet, ship by ship (each lane's ship: on a copy, sfnetwire.js laneTypes), and one of each corvette it may send
      const owner = st.owner || base;
      for (const name of st.laneTypes || st.lanes?.map(l => l?.slots?.[0]?.type) || []) {
        const t = name && db.type(name);
        if (t) this.add(wants, t, owner, 1);
      }
      for (const e of st.fleet?.ships?.corvette || []) {
        const t = db.type(Array.isArray(e) ? e[0] : e);
        if (t) this.add(wants, t, owner, 1);
      }
      for (const p of humans) {
        const key = m.playerState?.get(p.id)?.queuedShip,
          t = key && db.type(key);
        if (t) this.addSquads(wants, t, p, 1);
      }
    }
    this.open = wants;
  }

  look() {
    const w = this.world;
    for (const f of w.units) {
      const q = f.squad;
      if (!f.isFighter || !q || f.dead || !f.model) continue;
      const model = f.model.model,
        color = f.player && f.player.id >= 0 ? unitTeamColor(w.colorize !== false, f.type, f.player.factionName, f.player.color) : null;
      let byColor = this.want.get(model);
      if (!byColor) this.want.set(model, (byColor = new Map()));
      const key = color ? color.getHex() : -1,
        had = byColor.get(key);
      byColor.set(key, { color, n: Math.min(MOST, Math.max(had?.n || 0, q.fighters.length)) });
    }
  }
}
