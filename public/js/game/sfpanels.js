import * as THREE from '../../vendor/three/build/three.module.js';

// Which way the pilot sees the cockpit's own panels, so the HUD draws no marker over the instruments (sfhud.js).
// A direction is looked up in the cockpit's frame, a degree at a time, and each degree is worked out once for a cockpit.

const DEG = Math.PI / 180,
  // Only what is well below the nose counts: the window's struts are thin, and a marker behind one is still wanted.
  LOWEST_NOSE = -5,
  THICK = 2,
  // A targeting computer's screen counts at any height, with this much around it.
  ROUND_SCREEN = 1;
const _ray = new THREE.Raycaster(),
  _dir = new THREE.Vector3(),
  _q = new THREE.Quaternion();
// (the cockpit is drawn on a layer of its own)
_ray.layers.enableAll();
const solid = o => o.isMesh && !o.userData.exterior && (!o.material.transparent || o.renderOrder > 10);

// Is there a panel of `view` (a CockpitView) at `x`, `y` of the screen (0 to 1 across, 0 to 1 down)?
export function panelAt(view, camera, x, y) {
  const first = view.procedural.children[0];
  if (!first || !view.root.visible) return false;
  if (view.panelsOf !== first) {
    view.panelsOf = first;
    view.panels = new Map();
    view.panelMeshes = [];
    view.screenMeshes = [];
    view.interior.traverse(o => solid(o) && view.panelMeshes.push(o));
    view.interior.traverse(o => o.userData.screen && view.screenMeshes.push(o));
  }
  _dir.set(x * 2 - 1, 1 - y * 2, 0.5).unproject(camera).sub(camera.position).normalize().applyQuaternion(_q.copy(view.root.quaternion).invert());
  const up = Math.round(Math.asin(Math.max(-1, Math.min(1, _dir.y))) / DEG);
  const side = Math.round(Math.atan2(_dir.x, -_dir.z) / DEG);
  for (const s of [-ROUND_SCREEN, ROUND_SCREEN]) for (const u of [-ROUND_SCREEN, ROUND_SCREEN]) if (hit(view, side + s, up + u, true)) return true;
  if (up > LOWEST_NOSE) return false;
  return hit(view, side, up) && hit(view, side - THICK, up) && hit(view, side + THICK, up) && hit(view, side, up - THICK);
}

function hit(view, side, up, screen = false) {
  const key = (side * 1000 + up) * 2 + (screen ? 1 : 0);
  let is = view.panels.get(key);
  if (is === undefined) {
    const s = side * DEG,
      u = up * DEG;
    _dir.set(Math.sin(s) * Math.cos(u), Math.sin(u), -Math.cos(s) * Math.cos(u)).applyQuaternion(view.root.quaternion);
    _ray.set(view.root.position, _dir);
    _ray.far = 4;
    is = _ray.intersectObjects(screen ? view.screenMeshes : view.panelMeshes, false).length > 0;
    view.panels.set(key, is);
  }
  return is;
}
