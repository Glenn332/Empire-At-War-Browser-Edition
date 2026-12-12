import * as THREE from 'three';
import { CloudDeck } from './orbitclouds.js';

const DURATION = 1600;
const smooth = (start, end, value) => {
  const fraction = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return fraction * fraction * (3 - 2 * fraction);
};

// Height is reversible. Both cameras move backwards on ascent and forwards
// on descent. The two views meet inside the opaque portion of the cloud.
export function flightPose(height) {
  const space = height >= 0.5;
  const depth = 2 * (space ? 1 - height : height);
  const travel = depth * depth;
  return {
    distance: space ? -0.62 * travel : 1.65 * travel,
    altitude: space ? 1.5 + (1 - travel) * 3 : -0.45 + travel * 2,
    banks: smooth(0.06, 0.78, depth),
    mist: smooth(0.28, 0.91, depth),
    hud: 1 - smooth(0, 0.25, depth)
  };
}

// Fine vapour close to the lens hides the change of renderer. Generate the
// layers once with local noise, independent of the battles' random streams.
function vapour(seed) {
  const canvas = document.createElement('canvas');
  const size = 384;
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  const noise = document.createElement('canvas');
  context.imageSmoothingQuality = 'high';
  for (let cells = 5; cells <= 320; cells *= 2) {
    noise.width = noise.height = cells;
    const source = noise.getContext('2d');
    const pixels = source.createImageData(cells, cells);
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const shade = seed >>> 24;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = shade;
      pixels.data[i + 3] = 255;
    }
    source.putImageData(pixels, 0, 0);
    context.globalAlpha = (5 / cells) ** 0.85;
    context.drawImage(noise, 0, 0, size, size);
  }
  const image = context.getImageData(0, 0, size, size);
  const pixels = image.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const light = smooth(45, 205, pixels[i]);
    pixels[i] = 126 + 128 * light;
    pixels[i + 1] = 151 + 101 * light;
    pixels[i + 2] = 178 + 69 * light;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

export class PlanetaryFlight {
  constructor(link) {
    this.link = link;
    const frame = link.frame.contentWindow;
    this.bodies = [document.body, frame.document.body];
    this.landDeck = new CloudDeck(THREE, window, document);
    this.spaceDeck = new CloudDeck(link.lib.THREE, frame, frame.document);
    this.veil = document.createElement('div');
    this.veil.className = 'planetary-flight';
    this.veil.setAttribute('aria-hidden', 'true');
    this.far = vapour(37);
    this.near = vapour(126);
    this.veil.append(this.far, this.near);
    this.veil.addEventListener('wheel', event => event.preventDefault(), { passive: false });
    this.tick = now => {
      if (!this.active) return;
      const elapsed = Math.max(0, (now - this.startTime) / DURATION);
      if (elapsed >= 1) return this.finish();
      this.update(elapsed);
      this.frame = requestAnimationFrame(this.tick);
    };
  }

  start(toSpace) {
    this.toSpace = toSpace;
    this.active = true;
    this.link.game.keys.clear();
    this.link.space.ui.keys.clear();
    this.spaceZoom = this.link.space.renderer.camera.zoom;
    this.link.space.renderer.planetaryFlight = this;
    for (const body of this.bodies) body.classList.add('planetary-travel');
    document.body.appendChild(this.veil);
    this.startTime = performance.now();
    this.tick(this.startTime);
  }

  update(progress) {
    const height = this.toSpace ? progress : 1 - progress;
    this.view = flightPose(height);
    if (progress >= 0.5 && this.link.inSpace !== this.toSpace) this.link.setView(this.toSpace);
    const descent = 1 - height;
    this.veil.style.opacity = this.view.mist;
    this.far.style.transform = 'scale(' + Math.exp(1.35 * descent) + ')';
    this.near.style.transform = 'scale(' + Math.exp(2.35 * descent) + ')';
    this.near.style.opacity = 0.65 * this.view.banks;
    for (const body of this.bodies) body.style.setProperty('--planetary-hud', this.view.hud);
  }

  // Applied after the normal rig on each draw. Neither the saved zoom nor
  // the camera target of either battle changes during the flight.
  pose(space) {
    if (!this.active || space !== this.link.inSpace) return;
    const renderer = space ? this.link.space.renderer : this.link.game;
    const distance = space ? renderer.rig.dist : renderer.view.dist;
    const camera = renderer.camera;
    // The distant planet stays centred on the eye. Narrow the lens as we
    // approach it so it grows in the sky while nearby ships pass the camera.
    if (space) {
      camera.zoom = this.spaceZoom * (1 - 2.8 * this.view.distance);
      camera.updateProjectionMatrix();
    }
    camera.translateZ(distance * this.view.distance);
    camera.updateMatrixWorld();
    const deck = space ? this.spaceDeck : this.landDeck;
    const inner = Math.max(camera.near, distance * (space ? 0.017 : 0.09));
    deck.draw(renderer.scene, camera, this.view.altitude, inner, this.view.banks, [0.83, 0.91, 1], camera.far, inner * 25);
  }

  finish() {
    this.cancel();
    this.link.setView(this.toSpace);
  }

  cancel() {
    if (!this.active) return;
    this.active = false;
    cancelAnimationFrame(this.frame);
    const renderer = this.link.space.renderer;
    renderer.planetaryFlight = null;
    renderer.camera.zoom = this.spaceZoom;
    renderer.camera.updateProjectionMatrix();
    this.landDeck.hide();
    this.spaceDeck.hide();
    this.veil.remove();
    for (const body of this.bodies) {
      body.classList.remove('planetary-travel');
      body.style.removeProperty('--planetary-hud');
    }
  }

  dispose() {
    this.cancel();
    this.landDeck.dispose();
    this.spaceDeck.dispose();
  }
}
