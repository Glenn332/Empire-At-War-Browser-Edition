// The passes of photo mode for WebGL; gpu/programs-photo.js has the same for WebGPU.
export const DEVELOP_VERT = 'varying vec2 vUv; /* photo */ void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export const GATHER_FRAG = 'uniform sampler2D map; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(map, vUv).rgb, 1.0); }';

// scale: one over the frames added up in map. frame: the part of the screen inside the picture's frame, so that the
// darker corners are the picture's. toning: how strongly the dark and the light parts take the colours of a filter.
export const DEVELOP_FRAG = `
uniform sampler2D map; uniform vec2 frame; uniform vec3 shade, light;
uniform float scale, exposure, contrast, saturation, warmth, vignette, grain, seed, aspect, toning; varying vec2 vUv;
float speck(vec2 at) { vec3 p = fract(vec3(at.xyx) * 0.1031 + seed); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
void main() {
  vec3 c = texture2D(map, vUv).rgb * scale * exp2(exposure / 2.2);
  c *= vec3(1.0 + 0.22 * warmth, 1.0 + 0.02 * warmth, 1.0 - 0.22 * warmth);
  c = (c - 0.5) * contrast + 0.5;
  float l = clamp(dot(c, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
  c = mix(vec3(l), c, saturation);
  c += toning * ((shade - 0.5) * (1.0 - l) + (light - 0.5) * l);
  vec2 q = (vUv - 0.5) / frame;
  c *= 1.0 - vignette * smoothstep(0.25, 0.75, length(q));
  float noise = speck(floor(vUv * vec2(aspect, 1.0) * 900.0)) - 0.5;
  c += noise * grain * (1.0 - 0.6 * l);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
