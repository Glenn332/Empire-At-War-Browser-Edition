// Writes down the runs of the craft this computer's pilot flies, keeps those a script wants to keep, and flies them again as
// see-through craft (keptruns.js). Each page does it for itself from what the scripts said and the time of the battle.
import { unitById } from './battleids.js';
import { SceneEffect } from './battlescene.js';
import { cutRun, EACH, loadRun, LONGEST, placeAt, placeOf, saveRun } from './keptruns.js';
import { modelFileOf } from './scenedata.js';

const WAITS = 3; // seconds a page that is behind the host waits for the end of a run

// A run that is shown.
class RunCraft extends SceneEffect {
  constructor(scene, element, run) {
    super(scene, { ...element, seconds: run.seconds, points: [[0, 0, 0]], file: element.file || modelFileOf(run.type, 'Runs.Show') });
    this.run = run;
    this.own = []; // its own materials
  }

  async load() {
    await super.load();
    const thin = 1 - this.element.opacity;
    // (models that look the same share their materials: how far it can be seen through is its own, all else stays shared)
    this.root?.traverse(part => {
      const { material } = part;
      if (!material?.uniforms?.dissolve) return;
      const own = material.clone();
      own.uniforms = { ...material.uniforms, dissolve: { value: thin } };
      own.userData = material.userData;
      part.material = own;
      this.own.push(own);
    });
  }

  // (what it shares with others stays)
  end() {
    this.isGone = true;
    this.stop();
    this.root?.removeFromParent();
    for (const material of this.own) material.dispose();
    this.own = [];
  }

  pose(time) {
    const { heading, ...place } = placeAt(this.run.path, time - this.element.at);
    return { ...place, rot: heading, scale: this.run.scale };
  }
}

export class RunView {
  constructor(scene) {
    this.scene = scene;
    this.recordings = new Map(); // by the number of the unit: { at, places, type, scale }
    this.keeps = new Map(); // by name, those already done with too
    this.runs = new Map(); // by name: { key, element, craft }
  }

  show(elements) {
    const wanted = new Set();
    for (const element of elements) {
      const { kind, owner, id, unit } = element,
        name = `${owner}:${id}`,
        key = JSON.stringify(element);
      if (kind === 'recording') {
        const known = this.recordings.get(unit);
        if (known) Object.assign(known, { at: element.at, isOver: false });
        else this.recordings.set(unit, { at: element.at, places: [] });
        wanted.add(unit);
      } else if (kind === 'kept') {
        if (this.keeps.get(name)?.key !== key) this.keeps.set(name, { key, element, isDone: false });
      } else {
        wanted.add(name);
        if (this.runs.get(name)?.key === key) continue;
        this.runs.get(name)?.craft?.end();
        this.runs.set(name, { key, element, craft: null });
      }
    }
    for (const [unit, recording] of this.recordings) if (!wanted.has(unit)) recording.isOver = true;
    for (const [name, { craft }] of this.runs)
      if (!wanted.has(name)) {
        craft?.end();
        this.runs.delete(name);
      }
  }

  // Whether this page writes down the run of a unit: that of the one who flies here, and the host's that of computer pilots.
  isOurs(unit) {
    const { game } = this.scene;
    return unit === game.spaceShooter?.me || (!game.netClient && !unit.pilot?.isRemote);
  }

  frame(time) {
    for (const [id, recording] of this.recordings) this.record(id, recording, time);
    for (const keep of this.keeps.values()) if (!keep.isDone) this.keep(keep, time);
    for (const [name, shown] of this.runs) {
      const { element } = shown;
      // (one that is just being kept under this name is the one to show)
      if (shown.craft === null && this.keeps.get(name)?.isDone !== false) {
        const run = loadRun(element.owner, element.id);
        shown.craft = run ? new RunCraft(this.scene, element, run) : undefined;
      }
      shown.craft?.frame(time);
    }
  }

  record(id, recording, time) {
    const { game } = this.scene,
      { at, places } = recording,
      last = places[places.length - 1],
      isWanted = [...this.keeps.values()].some(({ isDone, element }) => !isDone && element.unit === id);
    if (!isWanted) {
      if (recording.isOver) return void this.recordings.delete(id);
      // (a new run began)
      if (places[0]?.[0] < at) recording.places = places.filter(place => place[0] >= at);
    }
    if (last && (time - last[0] < EACH || last[0] - places[0][0] > LONGEST)) return;
    const unit = unitById(game, id);
    if (!unit || unit.dead || !this.isOurs(unit)) return;
    recording.type = unit.type.name;
    recording.scale = unit.scale || 1;
    recording.places.push(placeOf(unit, time, last));
  }

  keep(keep, time) {
    const { owner, id, unit, from, until, ifShorter } = keep.element,
      recording = this.recordings.get(unit),
      last = recording?.places[recording.places.length - 1];
    if (time < until + EACH && time > until - WAITS) return;
    keep.isDone = true;
    const path = last && cutRun(recording.places, from, until);
    if (path) saveRun(owner, id, { type: recording.type, scale: recording.scale, seconds: until - from, path }, ifShorter);
  }

  dispose() {
    for (const { craft } of this.runs.values()) craft?.end();
    this.runs.clear();
  }
}
