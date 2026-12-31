// How the plants of a battle over land move: they lean with the wind of its weather (battleweather.js windAt), in gusts that
// run over the land, and bend away from craft that fly by low. All of it is worked out where they are drawn
// (groundleaves.js, groundmaterials.js); this is the wind and the craft of the moment for that, and the sum itself.
import * as THREE from 'three';
import { lighting } from '../model.js';
import { clamp } from './groundshape.js';

const PUSHES = 12;
const BREEZE = 0.2; // the wind when the weather has none
const BREEZE_SPEED = 12; // units a second
const HARDEST = 1.9; // the most that wind bends them
const CLOCK = 800 * 2 * Math.PI; // seconds after which the time begins anew
// a craft is felt this high over the plants, this near to the eye and from this speed on, and pushes once for so many units
// of its way; each push lasts so many seconds, is this hard, and is as wide as this and the size of the craft
const CRAFT = { high: 150, far: 900, slow: 20, gap: 34, seconds: 2.2, hard: 3.2, wide: 34, wider: 26, size: 14 };
const MOST_PUSHES = 80;

// wind: where it blows, how strong it is, and how far it has blown. clock: the time, and how many pushes there are.
// push: where one is, how strong (below 0 plants swing back), and how wide.
export const swayValues = {
  wind: { value: new THREE.Vector4(1, 0, 0, 0) },
  clock: { value: new THREE.Vector4(0, 0, 0, 0) },
  push: { value: Array.from({ length: PUSHES }, () => new THREE.Vector4(0, 0, 0, 1)) }
};

// swayed: how far a place `high` over the foot of a plant moves, which stands at `at`. offset: 0 to 1, no two plants near each
// other in step; loose: how easily it bends in the wind; gives: and before a craft
export const SWAY_GLSL = `
  uniform vec4 wind, clock, push[${PUSHES}];
  vec3 swayed(vec2 at, float high, float offset, float loose, float gives) {
    float along = dot(at, wind.xy) - wind.w, time = clock.x;
    float gust = 0.6 + 0.4 * sin(along * 0.011) + 0.22 * sin(along * 0.036 + at.x * 0.013);
    float lean = (0.035 * high + 0.00042 * high * high) * smoothstep(0.0, 12.0, high) * wind.z * loose;
    vec2 to = wind.xy * gust * lean + vec2(-wind.y, wind.x) * lean * 0.3 * sin(time * 1.9 + offset * 6.3 + along * 0.02);
    float low = min(high, 13.0), down = 0.0;
    int count = int(clock.y);
    for (int i = 0; i < count; i++) {
      vec2 aside = at - push[i].xy;
      float away = length(aside), strong = push[i].z * gives * max(0.0, 1.0 - away / push[i].w) * (0.75 + 0.35 * sin(time * 21.0 + offset * 9.0));
      to += aside / max(away, 1.0) * strong * low;
      down += abs(strong) * low;
    }
    float far = length(to), most = max(high * 0.85, 0.001);
    to *= most / (most + far);
    return vec3(to, -min(high * 0.75, down * 0.45 + dot(to, to) / (2.0 * max(high, 1.0))));
  }`;

// (the same for WebGPU: change both together)
export const SWAY_WGSL = `
struct Sway { wind: vec4f, clock: vec4f, push: array<vec4f, ${PUSHES}> }
fn swayed(at: vec2f, high: f32, offset: f32, loose: f32, gives: f32) -> vec3f {
  let wind = S.wind; let along = dot(at, wind.xy) - wind.w; let time = S.clock.x;
  let gust = 0.6 + 0.4 * sin(along * 0.011) + 0.22 * sin(along * 0.036 + at.x * 0.013);
  let lean = (0.035 * high + 0.00042 * high * high) * smoothstep(0.0, 12.0, high) * wind.z * loose;
  var to = wind.xy * gust * lean + vec2f(-wind.y, wind.x) * lean * 0.3 * sin(time * 1.9 + offset * 6.3 + along * 0.02);
  let low = min(high, 13.0); var down = 0.0;
  for (var i = 0; i < i32(S.clock.y); i++) {
    let aside = at - S.push[i].xy; let away = length(aside);
    let strong = S.push[i].z * gives * max(0.0, 1.0 - away / S.push[i].w) * (0.75 + 0.35 * sin(time * 21.0 + offset * 9.0));
    to += aside / max(away, 1.0) * strong * low; down += abs(strong) * low;
  }
  let far = length(to); let most = max(high * 0.85, 0.001);
  to *= most / (most + far);
  return vec3f(to, -min(high * 0.75, down * 0.45 + dot(to, to) / (2.0 * max(high, 1.0))));
}
`;
export const swayBlock = {
  size: (PUSHES + 2) * 16,
  fill: ({ uniforms }, numbers) =>
    [uniforms.wind.value, uniforms.clock.value, ...uniforms.push.value].forEach((row, i) => row.toArray(numbers, i * 4))
};

export class GroundSway {
  // sway, bend: of the <Plants> of a mod (groundlook.js)
  constructor(ground, { sway, bend }) {
    this.ground = ground;
    this.sway = sway;
    this.bend = bend;
    this.pushes = []; // { x, y, strength, wide, age }
    this.owed = new WeakMap(); // how far each craft has flown since its last push
  }

  step(units, seconds, time, eye) {
    const { x, y, strength, blown } = lighting.weatherWind.value || { x: 1, y: 0, strength: BREEZE, blown: time * BREEZE_SPEED };
    swayValues.wind.value.set(x, y, Math.min(HARDEST, strength * this.sway), blown);
    if (this.bend) for (const craft of units) this.pushFrom(craft, seconds, eye);
    this.pushes = this.pushes.filter(push => (push.age += seconds) < CRAFT.seconds);
    const strongest = this.pushes
      .map(push => {
        const now = push.strength * Math.min(1, push.age * 9) * Math.exp(-push.age * 2) * Math.cos(push.age * 4.2);
        return { ...push, now, seen: Math.abs(now) / (1 + Math.hypot(push.x - eye.x, push.y - eye.y) / 250) };
      })
      .sort((one, other) => other.seen - one.seen)
      .slice(0, PUSHES);
    strongest.forEach(({ x, y, now, wide, age }, i) => swayValues.push.value[i].set(x, y, now, wide * (0.7 + age * 0.5)));
    swayValues.clock.value.set(time % CLOCK, strongest.length, 0, 0);
  }

  pushFrom(craft, seconds, eye) {
    if (!craft.isFighter || craft.dead || !(craft.speed > CRAFT.slow) || Math.hypot(craft.x - eye.x, craft.y - eye.y) > CRAFT.far) return;
    const low = clamp(1 - ((craft.z || 0) - this.ground.surfaceAt(craft.x, craft.y)) / CRAFT.high, 0, 1);
    if (!low) return;
    const flown = (this.owed.get(craft) ?? CRAFT.gap) + craft.speed * seconds;
    this.owed.set(craft, flown % CRAFT.gap);
    if (flown < CRAFT.gap || this.pushes.length >= MOST_PUSHES) return;
    const size = clamp((craft.visualRadius || 12) / CRAFT.size, 0.7, 1.7);
    this.pushes.push({
      x: craft.x,
      y: craft.y,
      strength: Math.min(1, low * low * size * (0.45 + Math.min(0.6, craft.speed / 400))) * CRAFT.hard * this.bend,
      wide: CRAFT.wide + CRAFT.wider * size,
      age: 0
    });
  }
}
