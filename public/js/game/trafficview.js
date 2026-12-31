// Draws what flies along the lanes of a land map (groundtraffic.js): all of one kind as one.
import * as THREE from 'three';
import { trafficMatrix } from './groundtraffic.js';

const SEEN = 3600; // how far off they are drawn
const JUMP = 0.3, // seconds; when the battle's clock is further off than this, they are put where they belong at once
  CATCH_UP = 3; // and else come nearer to it so fast

const matrix = new THREE.Matrix4();

export class TrafficView {
  // props: groundprops.js, which knows how models are drawn
  constructor(traffic, props) {
    this.traffic = traffic;
    this.props = props;
    this.root = new THREE.Group();
    this.root.name = 'BattleTraffic';
    this.kinds = new Map(); // by model: { drawn: [{ mesh, own }], count }
    this.time = null;
    this.place = {};
  }

  async load() {
    const { lanes } = this.traffic,
      most = new Map();
    for (const { models, things } of lanes) for (const { kind } of things) most.set(models[kind], (most.get(models[kind]) || 0) + 1);
    for (const [model, count] of most)
      this.kinds.set(model, { drawn: (await this.props.partsOf(model)).map(part => this.meshOf(part, count)), count: 0 });
    return this;
  }

  meshOf({ geometry: source, material, matrix: own }, count) {
    const geometry = source.clone();
    geometry.setAttribute('instanceTint', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    this.root.add(mesh);
    return { mesh, own };
  }

  // The clock of the battle goes by its steps, thirty a second: between them they glide.
  step(seconds, eye) {
    const { traffic, kinds, place } = this,
      behind = this.time === null ? Infinity : traffic.time - this.time;
    this.time = Math.abs(behind) > JUMP ? traffic.time : this.time + seconds + (behind - seconds) * Math.min(1, seconds * CATCH_UP);
    for (const kind of kinds.values()) kind.count = 0;
    for (const lane of traffic.lanes)
      for (const thing of lane.things) {
        lane.placeOf(thing, this.time, place);
        if (Math.abs(place.x - eye.x) > SEEN || Math.abs(place.y - eye.y) > SEEN) continue;
        const kind = kinds.get(lane.models[thing.kind]),
          { matrix: at } = trafficMatrix(place);
        for (const { mesh, own } of kind.drawn) mesh.setMatrixAt(kind.count, matrix.fromArray(at).multiply(own));
        kind.count++;
      }
    for (const { drawn, count } of kinds.values())
      for (const { mesh } of drawn) {
        mesh.count = count;
        mesh.visible = count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
  }

  dispose() {
    for (const { drawn } of this.kinds.values())
      for (const { mesh } of drawn) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
  }
}
