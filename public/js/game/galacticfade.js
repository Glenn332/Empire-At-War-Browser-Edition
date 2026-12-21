import * as THREE from 'three';

// The fade starts at the engine's galactic camera near plane; ours sits closer for planet close-ups, so the fade keeps
// the engine's own value.
const ENGINE_GALACTIC_NEAR = 10;

export function galacticDistanceFade(distance, radius, near, excluded = false) {
  if (excluded) return 1;
  const d = distance - near;
  const t = d <= 0 ? 0 : radius <= 0 ? 1 : Math.min(1, d / (radius * 0.5));
  return 0.1 + 0.9 * t * t * (3 - 2 * t);
}

function bindPoseBox(model) {
  const box = new THREE.Box3(),
    part = new THREE.Box3(),
    bind = [];
  (model.bones || []).forEach((b, i) => {
    const m = b.matrix,
      local = new THREE.Matrix4().set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11], 0, 0, 0, 1);
    bind[i] = b.parent >= 0 && bind[b.parent] ? new THREE.Matrix4().multiplyMatrices(bind[b.parent], local) : local;
  });
  for (const mesh of model.meshes) {
    if (!mesh.bbox) continue;
    part.set(new THREE.Vector3(...mesh.bbox.slice(0, 3)), new THREE.Vector3(...mesh.bbox.slice(3, 6)));
    if (bind[mesh.bone]) part.applyMatrix4(bind[mesh.bone]);
    box.union(part);
  }
  return box;
}

export class GalacticModelFade {
  constructor(inst, type, singleSided = false) {
    this.inst = inst;
    this.excluded = type.bool('Exclude_From_Distance_Fade');
    // The engine sizes the fade by the model's bounding box in its bind pose, not the animated one: an idle animation
    // that swings a part out (the galaxy backdrop's star sphere) does not change where the model starts to fade.
    this.half = bindPoseBox(inst.model).getSize(new THREE.Vector3()).multiplyScalar(0.5);
    this.frame = -1;
    this.camera = null;
    this.near = -1;
    this.value = 1;
    this.tint = new THREE.Vector3(1, 1, 1);
    inst.fade = this;
    const materials = new Map();
    inst.root.traverse(o => {
      if (!o.isMesh) return;
      const source = o.material;
      let material = materials.get(source);
      if (!material) {
        // The fade shares the original uniforms below. Cloning them first would
        // reload every released planet texture for a copy we immediately discard.
        material = Object.create(source, { uniforms: { value: {} } }).clone();
        material.userData = { ...source.userData };
        if (source.userData.planet && source.userData.ready)
          material.userData.ready = source.userData.ready.then(() => {
            if (JSON.stringify(material.defines) !== JSON.stringify(source.defines)) {
              material.defines = { ...source.defines };
              material.needsUpdate = true;
            }
            material.userData.planetTechnique = source.userData.planetTechnique;
          });
        material.uniforms = {
          ...source.uniforms,
          ...(source.uniforms.opacity ? { opacity: { value: source.uniforms.opacity.value } } : {}),
          ...(source.uniforms.lightScale ? { lightScale: { value: source.uniforms.lightScale.value.clone() } } : {})
        };
        if (!source.transparent) {
          material.blendSrc = THREE.SrcAlphaFactor;
          material.blendDst = THREE.OneMinusSrcAlphaFactor;
          material.blendEquation = THREE.AddEquation;
        }
        if (singleSided) material.side = THREE.FrontSide;
        materials.set(source, material);
      }
      o.material = material;
      const before = o.onBeforeRender;
      o.onBeforeRender = (renderer, scene, camera, geometry, drawMaterial, group) => {
        before.call(o, renderer, scene, camera, geometry, drawMaterial, group);
        this.update(renderer.info.render.frame, camera);
        if (material.uniforms.lightScale) {
          const s = source.uniforms.lightScale.value,
            L = material.uniforms.lightScale.value,
            t = this.tint;
          if (L.x !== s.x * t.x || L.y !== s.y * t.y || L.z !== s.z * t.z || L.w !== s.w) {
            L.set(s.x * t.x, s.y * t.y, s.z * t.z, s.w);
            material.uniformsNeedUpdate = true;
          }
        }
        if (material.uniforms.opacity) {
          const opacity = source.userData.ignoresLightScale
            ? source.uniforms.opacity.value
            : source.uniforms.opacity.value * Math.min(1, this.value * (source.userData.lightScaleGain || 1));
          if (material.uniforms.opacity.value !== opacity) {
            material.uniforms.opacity.value = opacity;
            material.uniformsNeedUpdate = true;
          }
          if (!source.transparent)
            material.blending = opacity * (material.uniforms.lightScale?.value.w ?? 1) < 1 ? THREE.CustomBlending : THREE.NormalBlending;
        }
      };
    });
  }

  update(frame, camera) {
    if (this.frame === frame && this.camera === camera && this.near === camera.near) return;
    this.frame = frame;
    this.camera = camera;
    this.near = camera.near;
    if (this.excluded) {
      this.value = 1;
      return;
    }
    const e = this.inst.root.matrixWorld.elements,
      h = this.half;
    const radius = Math.hypot(
      Math.abs(e[0] * h.x) + Math.abs(e[4] * h.y) + Math.abs(e[8] * h.z),
      Math.abs(e[1] * h.x) + Math.abs(e[5] * h.y) + Math.abs(e[9] * h.z),
      Math.abs(e[2] * h.x) + Math.abs(e[6] * h.y) + Math.abs(e[10] * h.z)
    );
    const c = camera.matrixWorld.elements;
    this.value = galacticDistanceFade(Math.hypot(e[12] - c[12], e[13] - c[13], e[14] - c[14]), radius, ENGINE_GALACTIC_NEAR);
  }
}
