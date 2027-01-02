import * as THREE from 'three';

// What is drawn so far, as a texture for what is drawn after it: water bends the ground seen through it with this.
// Taken in the middle of a frame, so the scene is not drawn a second time for it.
export class ScenePicture {
  constructor() {
    this.target = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.target.texture.minFilter = this.target.texture.magFilter = THREE.LinearFilter;
    this.target.texture.generateMipmaps = false;
    this.target.texture.colorSpace = THREE.NoColorSpace;
    this.size = new THREE.Vector2();
  }

  get texture() {
    return this.target.texture;
  }

  // Whether this renderer can take one in the middle of a frame (the one that hands its frames to a worker cannot).
  static isTakenBy(renderer) {
    return !renderer.isMirror;
  }

  // From an object's onBeforeRender.
  take(renderer) {
    if (!ScenePicture.isTakenBy(renderer)) return;
    if (renderer.copyScene) renderer.copyScene(this.texture);
    else this.copy(renderer);
  }

  // Not every browser lets the picture of a VR headset be read: there the copy stays black, and water is not seen through.
  copyHeadset(renderer) {
    if (this.canCopyHeadset === false) return;
    const gl = renderer.getContext();
    if (this.canCopyHeadset === undefined) while (gl.getError() !== gl.NO_ERROR);
    renderer.copyFramebufferToTexture(this.target.texture);
    this.canCopyHeadset ??= gl.getError() === gl.NO_ERROR;
  }

  copy(renderer) {
    const { target, size } = this,
      drawn = renderer.getRenderTarget();
    if (drawn) size.set(drawn.width, drawn.height);
    else renderer.getDrawingBufferSize(size);
    if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
    renderer.initRenderTarget(target);
    if (drawn?.isOfHeadset) return this.copyHeadset(renderer);
    const multisampled = drawn && renderer.properties.get(drawn).__webglMultisampledFramebuffer;
    if (!multisampled) {
      renderer.copyFramebufferToTexture(target.texture);
      return;
    }
    const gl = renderer.getContext(),
      { state } = renderer;
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, multisampled);
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, renderer.properties.get(target).__webglFramebuffer);
    gl.blitFramebuffer(0, 0, size.x, size.y, 0, 0, size.x, size.y, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, multisampled);
  }
}
