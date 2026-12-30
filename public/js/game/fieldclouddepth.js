// How far off things are, for the solid clouds (fieldclouds.js) in WebGL. A shader there cannot ask that of the picture it is
// drawn into, so the depth of what is drawn already is copied once a picture, before the first cloud. Only for a cloud the
// camera is in or close to: farther off nothing in it is large enough to show the difference. In WebGPU the engine has such
// a copy of its own (softSplit in gpu/renderer.js).
import * as THREE from 'three';

const NEAR = 1.8; // in halves of the cloud: from here on, so in all of its box, the depth counts in full
const FAR = 2.4; // from here on it does not count

const _size = new THREE.Vector2();

// 0 to 1: how much a cloud goes by the depth, from this far off its middle.
export const depthShare = distance => 1 - THREE.MathUtils.smoothstep(distance, NEAR, FAR);

export class CloudDepth {
  copyOf = null;
  copiedIn = -1;
  // (the canvas of some graphics cards has another kind of depth, which cannot be copied)
  isRefused = false;

  // The depth of the picture being drawn, or null.
  read(renderer) {
    const { frame } = renderer.info.render;
    if (this.isRefused) return null;
    if (this.copiedIn !== frame) this.copy(renderer);
    this.copiedIn = frame;
    return this.isRefused ? null : this.copyOf.depthTexture;
  }

  copy(renderer) {
    const target = renderer.getRenderTarget(),
      { width, height } = target || renderer.getDrawingBufferSize(_size),
      gl = renderer.getContext(),
      { state, properties } = renderer,
      isFirst = this.copyOf?.width !== width || this.copyOf?.height !== height;
    if (isFirst) {
      this.dispose();
      const depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedInt248Type);
      depthTexture.format = THREE.DepthStencilFormat;
      this.copyOf = new THREE.WebGLRenderTarget(width, height, { depthTexture, stencilBuffer: true });
      renderer.initRenderTarget(this.copyOf);
      while (gl.getError() !== gl.NO_ERROR);
    }
    const drawn = target && properties.get(target),
      from = drawn ? drawn.__webglMultisampledFramebuffer || drawn.__webglFramebuffer : null;
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, properties.get(this.copyOf).__webglFramebuffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    // (asked once a size: the question holds the graphics card up)
    if (isFirst) this.isRefused = gl.getError() !== gl.NO_ERROR;
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    state.bindFramebuffer(gl.FRAMEBUFFER, from);
  }

  dispose() {
    this.copyOf?.dispose();
    this.copyOf = null;
  }
}
