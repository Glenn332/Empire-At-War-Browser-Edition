import * as THREE from 'three';
import { buildModel, setPlanetTextureCap, PLANET_TEXTURE_CAP } from '../model.js';
import { wholeTexture } from '../dds.js';

export function portraitBounds(inst) {
  const box = new THREE.Box3(),
    part = new THREE.Box3(),
    matrix = new THREE.Matrix4();
  const inverse = inst.root.matrixWorld.clone().invert();
  for (const mesh of inst.model.meshes) {
    if (!mesh.bbox) continue;
    part.min.fromArray(mesh.bbox);
    part.max.fromArray(mesh.bbox, 3);
    matrix.multiplyMatrices(inverse, (inst.bones[mesh.bone] || inst.root).matrixWorld);
    box.union(part.applyMatrix4(matrix));
  }
  return box.applyMatrix4(inst.root.matrixWorld);
}

// A portrait is drawn once, so its textures have to be there first. It draws the galaxy map's own; `whole` is for a
// picture that needs more than their capped size, and gets whole ones that no one else holds.
export async function preparePlanetPortrait(source, { info = false, whole = false, renderer = null } = {}) {
  const cap = setPlanetTextureCap(PLANET_TEXTURE_CAP);
  let inst;
  try {
    inst = buildModel(source.model, { alt: 1 });
  } finally {
    setPlanetTextureCap(cap);
  }
  inst.root.position.copy(source.root.position);
  inst.root.scale.copy(source.root.scale);
  inst.root.quaternion.copy(source.root.quaternion);
  if (info) inst.root.rotateZ(2.6179938316345215);
  inst.syncFromBones();
  const materials = new Set(),
    textures = new Set(),
    pending = [];
  inst.root.traverse(o => {
    if (!o.isMesh) return;
    materials.add(o.material);
    pending.push(o.material.userData.ready);
  });
  let opacity = 1,
    scale = null,
    found = false;
  source.root.traverse(o => {
    if (!o.isMesh) return;
    const u = o.material.uniforms;
    if (!found && u?.opacity) opacity = u.opacity.value;
    if (!scale && u?.lightScale) {
      opacity = u.opacity?.value ?? 1;
      scale = u.lightScale.value.clone();
      found = true;
    }
  });
  await Promise.all(pending);
  for (const m of materials) for (const u of Object.values(m.uniforms || {})) if (u.value?.isTexture) textures.add(u.value);
  await Promise.all([...textures].map(t => t.userData.ready));
  const own = new Map();
  if (whole) await Promise.all([...textures].map(async t => own.set(t, await wholeTexture(t))));
  // sending a texture whose pictures already went makes it read its file again
  const shared = [...textures].filter(t => !own.get(t));
  for (const t of shared) renderer?.initTexture?.(t);
  await Promise.all(shared.map(t => Promise.resolve(t.userData.pictures).catch(() => null)));
  const copies = new Map();
  for (const material of materials) {
    // (without its uniforms: cloning them would read every texture's file again, for copies replaced below)
    const copy = Object.create(material, { uniforms: { value: {} } }).clone();
    copy.userData = { ...material.userData };
    copy.uniforms = { ...material.uniforms };
    for (const [name, u] of Object.entries(copy.uniforms)) if (own.get(u.value)) copy.uniforms[name] = { value: own.get(u.value) };
    copy.side = material.side === THREE.FrontSide ? THREE.BackSide : material.side === THREE.BackSide ? THREE.FrontSide : material.side;
    if (copy.fragmentShader) copy.fragmentShader = copy.fragmentShader.replace(/\bgl_FrontFacing\b/g, '(!gl_FrontFacing)');
    if (copy.uniforms.opacity) copy.uniforms.opacity = { value: info ? 1 : opacity };
    if (copy.uniforms.lightScale) {
      copy.uniforms.lightScale = { value: info ? new THREE.Vector4(1, 1, 1, 1) : (scale || material.uniforms.lightScale.value).clone() };
      copy.blending =
        copy.uniforms.lightScale.value.w * (copy.uniforms.opacity?.value ?? 1) < 1 ? THREE.CustomBlending : THREE.NormalBlending;
    }
    copies.set(material, copy);
  }
  inst.root.traverse(o => {
    if (o.isMesh) o.material = copies.get(o.material);
  });
  return {
    inst,
    dispose: () => {
      for (const m of copies.values()) m.dispose();
      for (const t of own.values()) t?.dispose();
    }
  };
}

export function portraitViewport(bounds, width, height) {
  const [left, right, top, bottom] = bounds.map(Math.fround);
  const x = Math.trunc(Math.fround(width * left)),
    y = Math.trunc(Math.fround(height * Math.fround(1 - top)));
  return [x, y, Math.trunc(Math.fround(width * right)) - x, Math.trunc(Math.fround(height * Math.fround(1 - bottom))) - y];
}

export function alignPortraitPixels(camera, width, height) {
  const raster = new THREE.Matrix4().set(1, 0, 0, 1 / width, 0, -1, 0, 1 / height, 0, 0, 1, 0, 0, 0, 0, 1);
  camera.projectionMatrix.premultiply(raster);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
