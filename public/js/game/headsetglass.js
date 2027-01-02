// The flight HUD of a pilot in a VR headset: it is drawn as on the screen, for a camera that looks ahead from the seat,
// onto a pane of glass that fills just what that camera sees. So its marks lie over what they mean, and it stays with
// the craft while the player looks round.
import * as THREE from 'three';

export const GLASS = { width: 1280, height: 720, pixels: 1.5 };
const IN_FRONT = 55; // drawn after the battle and the cockpit

// A picture to draw on, and what shows it in the battle.
export function pane(order, width, height, pixels = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * pixels);
  canvas.height = Math.round(height * pixels);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false })
  );
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { canvas, texture, mesh };
}

export function releasePane({ texture, mesh }) {
  mesh.removeFromParent();
  mesh.geometry.dispose();
  mesh.material.dispose();
  texture.dispose();
}

// Has the battle's HUD drawn as if the window were the picture, and the camera this one.
export function drawOverlay(view, shooter, context, camera) {
  const { camera: usual, width, height } = view;
  context.setTransform(GLASS.pixels, 0, 0, GLASS.pixels, 0, 0);
  context.clearRect(0, 0, GLASS.width, GLASS.height);
  Object.assign(view, { camera, width: GLASS.width, height: GLASS.height });
  try {
    shooter.overlay(context);
  } finally {
    Object.assign(view, { camera: usual, width, height });
    shooter.aimScreen = null; // (that was a place on the glass; what is aimed at by looking is in the middle of the view)
  }
}

export class HeadsetGlass {
  constructor(view) {
    this.view = view;
    this.camera = new THREE.PerspectiveCamera();
    this.pane = null;
  }

  begin(scene) {
    this.pane = pane(IN_FRONT, GLASS.width, GLASS.height, GLASS.pixels);
    this.context = this.pane.canvas.getContext('2d');
    scene.add(this.pane.mesh);
  }

  end() {
    releasePane(this.pane);
    this.pane = null;
  }

  hide() {
    this.pane.mesh.visible = false;
  }

  // seat: of the pilot. width: how many degrees of the view the glass fills, distance: how far ahead it stands, in metres.
  draw(shooter, { origin, turn, scale }, { width, distance }, { near, far }) {
    const { camera } = this,
      { mesh, texture } = this.pane,
      half = Math.tan(THREE.MathUtils.degToRad(width / 2)),
      away = Math.min(distance * scale, far * 0.9);
    camera.position.copy(origin);
    camera.quaternion.copy(turn);
    camera.aspect = GLASS.width / GLASS.height;
    camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(half / camera.aspect));
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    drawOverlay(this.view, shooter, this.context, camera);
    texture.needsUpdate = true;
    mesh.visible = true;
    mesh.position.set(0, 0, -away).applyQuaternion(turn).add(origin);
    mesh.quaternion.copy(turn);
    mesh.scale.set(2 * half * away, (2 * half * away) / camera.aspect, 1);
  }
}
