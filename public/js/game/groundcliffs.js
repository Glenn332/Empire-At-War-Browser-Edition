// The <Cliffs> of a battle over land (<Ground_Look>): its steep rock has relief, as if it were cut out of the hill. Broad
// buttresses and gullies, smaller crags on them, and in places folded beds, a hard one standing out over a soft one. All of it
// comes from noise that is folded over at its middle, so that it has edges and not only soft bumps, and from the place of a dot
// alone, so that it goes on over the whole land without a seam. It changes how the rock is lit, not its shape: craft meet the
// same ground. groundfinish.js puts it into the shader of the ground, for both renderers.
//
//   <Cliffs Relief="1" Ledges="0.6" Ledge_High="24" Chips="0.8" Pictures="rock cliff" />
import { number, words } from './effectrows.js';

const ROCKY = 'ROCK CLIFF RCK MOUNT MNT CRATER CRTR STONE LAVA VOLC';
const THINNEST = 4, // bed
  THICKEST = 400;
const IN_ONE = 16; // pictures of the ground that one number of the shader tells of

// { relief, ledges, high, chips, pictures }, or null without the row. pictures: words of the names of pictures that are rock
export const readCliffs = node =>
  node
    ? {
        relief: Math.min(1, number(node, 'Relief', 1)),
        ledges: Math.min(1, number(node, 'Ledges', 0.6)),
        high: Math.min(THICKEST, number(node, 'Ledge_High', 24, THINNEST)),
        chips: Math.min(1, number(node, 'Chips', 0.8)),
        pictures: words(node.attrs.Pictures || ROCKY)
      }
    : null;

// Which of the pictures `names` the ground is painted with are rock, as four numbers with a bit for each.
export function rockyPictures(cliffs, names) {
  const bits = [0, 0, 0, 0];
  names.forEach((name, slot) => {
    const isRock = cliffs.pictures.some(word => (name || '').toUpperCase().includes(word));
    if (isRock && slot < bits.length * IN_ONE) bits[Math.floor(slot / IN_ONE)] += 2 ** (slot % IN_ONE);
  });
  return bits;
}

// ---- the relief ----

// The code is written once and put into the words of each renderer: `fn` begins a function, `let_` names a value.
// rockOf gives how the relief rises where the dot is (xyz: the way it rises, by how much) and what the colour of the rock is
// multiplied by (w): it is darker in the gullies. dot1: how wide one dot of the screen is there; what is finer is left out.
// strata: how strong the ledges are, how thick a bed is, how strong the smallest chips are, how deep the relief is.
const NOISE = ({ vec4, vec3, float, fn, let_ }) => `
  ${fn('hashOf', [['p', vec3]], float)} { ${let_('q', vec3)} = fract(p * ${vec3}(0.1031, 0.103, 0.0973)); ${let_('r', vec3)} = q + dot(q, q.yzx + 33.33); return fract((r.x + r.y) * r.z); }
  // (a noise from 0 to 1 in w, and the way it rises in xyz)
  ${fn('noiseOf', [['p', vec3]], vec4)} {
    ${let_('i', vec3)} = floor(p); ${let_('f', vec3)} = p - i; ${let_('u', vec3)} = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); ${let_('d', vec3)} = 30.0 * f * f * (f * (f - 2.0) + 1.0);
    ${let_('a', float)} = hashOf(i); ${let_('b', float)} = hashOf(i + ${vec3}(1.0, 0.0, 0.0)); ${let_('c', float)} = hashOf(i + ${vec3}(0.0, 1.0, 0.0)); ${let_('e', float)} = hashOf(i + ${vec3}(1.0, 1.0, 0.0));
    ${let_('g', float)} = hashOf(i + ${vec3}(0.0, 0.0, 1.0)); ${let_('h', float)} = hashOf(i + ${vec3}(1.0, 0.0, 1.0)); ${let_('j', float)} = hashOf(i + ${vec3}(0.0, 1.0, 1.0)); ${let_('k', float)} = hashOf(i + ${vec3}(1.0, 1.0, 1.0));
    ${let_('ab', float)} = mix(a, b, u.x); ${let_('ce', float)} = mix(c, e, u.x); ${let_('gh', float)} = mix(g, h, u.x); ${let_('jk', float)} = mix(j, k, u.x);
    ${let_('low', float)} = mix(ab, ce, u.y); ${let_('high', float)} = mix(gh, jk, u.y);
    return ${vec4}(d * ${vec3}(mix(mix(b - a, e - c, u.y), mix(h - g, k - j, u.y), u.z), mix(ce - ab, jk - gh, u.z), high - low), mix(low, high, u.z));
  }
`;
const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7].map(i => `${i & 1}.0, ${(i >> 1) & 1}.0, ${i >> 2}.0`);
const ROCK = ({ vec4, vec3, float, fn, let_ }) => `
  // (folded at its middle: ridges, 1 along them, and round hollows between; their edge is worn)
  ${fn(
    'ridgeOf',
    [
      ['p', vec3],
      ['size', vec3]
    ],
    vec4
  )} {
    ${let_('n', vec4)} = noiseOf(p / size); ${let_('s', float)} = 2.0 * n.w - 1.0;
    return ${vec4}(-2.0 * clamp(s * 2.0, -1.0, 1.0) * n.xyz / size, 1.0 - abs(s));
  }
  // (stone breaks into flat faces with straight edges: each piece of space round a point of its own leans its own way. Gives that
  // way, from -0.5 to 0.5; worn: how wide the edge between two faces is, in squares of a piece)
  ${fn('leanOf', [['c', vec3]], vec3)} { ${let_('q', vec3)} = fract(c * ${vec3}(0.1031, 0.103, 0.0973)); ${let_('r', vec3)} = q + dot(q, q.yzx + 33.33); return fract((r.xxy + r.yzz) * r.zyx); }
  ${fn(
    'faceOf',
    [
      ['p', vec3],
      ['worn', float]
    ],
    vec3
  )} {
    ${let_('base', vec3)} = floor(p - 0.5); ${let_('n0', vec4)} = ${vec4}(0.5, 0.5, 0.5, 9.0);
    ${CORNERS.map(
      (
        corner,
        i
      ) => `${let_(`c${i}`, vec3)} = base + ${vec3}(${corner}); ${let_(`r${i}`, vec3)} = leanOf(c${i}); ${let_(`o${i}`, vec3)} = c${i} + 0.15 + 0.7 * r${i} - p; ${let_(`d${i}`, float)} = dot(o${i}, o${i});
    ${let_(`n${i + 1}`, vec4)} = mix(n${i}, ${vec4}(r${i}, d${i}), clamp(0.5 + (n${i}.w - d${i}) / worn, 0.0, 1.0));`
    ).join('\n    ')}
    return n8.xyz - 0.5;
  }
  ${fn(
    'rockOf',
    [
      ['at', vec3],
      ['dot1', float],
      ['strata', vec4]
    ],
    vec4
  )} {
    ${let_('bend', vec4)} = noiseOf(at / 47.0 + 4.0); ${let_('p', vec3)} = at + 9.0 * bend.xyz + 14.0 * bend.w;
    // (each size lies another way, or all would show the same square grid)
    ${let_('p1', vec3)} = ${vec3}(0.8 * p.x + 0.6 * p.y, -0.6 * p.x + 0.8 * p.y, p.z + 0.35 * p.x);
    ${let_('p2', vec3)} = ${vec3}(0.45 * p.x - 0.89 * p.y, 0.89 * p.x + 0.45 * p.y, p.z - 0.6 * p.y + 0.3 * p.x) + 31.0;
    ${let_('p3', vec3)} = ${vec3}(0.94 * p.x + 0.34 * p.z, p.y - 0.5 * p.z, 0.8 * p.z - 0.55 * p.x + 0.3 * p.y) + 77.0;
    ${let_('g3', vec4)} = ridgeOf(p3, ${vec3}(13.0, 13.0, 17.0));
    ${let_('near3', float)} = 1.0 - smoothstep(1.2, 5.0, dot1); ${let_('near4', float)} = strata.z * (1.0 - smoothstep(0.8, 3.0, dot1));
    // (the edges of all that is larger are broken by what is smaller: from close by they were as smooth as wax)
    ${let_('broken', vec3)} = ${vec3}(0.7, -0.6, 0.8) * (7.0 * (g3.w - 0.5) * near3);
    ${let_('g1', vec4)} = ridgeOf(p1, ${vec3}(82.0, 82.0, 190.0)); ${let_('g2', vec4)} = ridgeOf(p2 + broken, ${vec3}(33.0, 33.0, 52.0));
    // (where it broke, by large pieces and by small ones; they lie flatter than they are high, and hardly bend with the rest)
    ${let_('a', vec3)} = at + 2.5 * bend.xyz + 0.4 * broken;
    ${let_('slab', vec3)} = faceOf(${vec3}(0.8 * a.x + 0.6 * a.y + 0.2 * a.z, -0.6 * a.x + 0.8 * a.y + 0.3 * a.z, a.z + 0.25 * a.x - 0.15 * a.y) / ${vec3}(34.0, 22.0, 13.0) + 31.0, 0.05 + 0.12 * dot1) * (1.0 - smoothstep(4.0, 12.0, dot1));
    ${let_('chip', vec3)} = faceOf(${vec3}(0.45 * a.x - 0.89 * a.y, 0.89 * a.x + 0.45 * a.y - 0.3 * a.z, a.z + 0.1 * a.x + 0.35 * a.y) / ${vec3}(11.0, 7.5, 4.5) + 7.0, 0.06 + 0.35 * dot1) * near4;
    // (and turned back: the way each rises, on the land)
    ${let_('big', vec3)} = ${vec3}(0.8 * g1.x - 0.6 * g1.y + 0.35 * g1.z, 0.6 * g1.x + 0.8 * g1.y, g1.z);
    ${let_('crag', vec3)} = ${vec3}(0.45 * g2.x + 0.89 * g2.y + 0.3 * g2.z, -0.89 * g2.x + 0.45 * g2.y - 0.6 * g2.z, g2.z);
    ${let_('fine', vec3)} = ${vec3}(0.94 * g3.x - 0.55 * g3.z, g3.y + 0.3 * g3.z, 0.34 * g3.x - 0.5 * g3.y + 0.8 * g3.z);
    // (beds: long flat lumps, folded as the whole hill was once; every fourth of their height is a ledge, so they are thick here
    // and thin there and run out by themselves)
    ${let_('lean', vec3)} = ${vec3}(p.x - 0.5 * p.y, p.y + 0.5 * p.x, p.z + 0.12 * p.x + 24.0 * sin(p.x * 0.013 + 1.7 * sin(p.y * 0.006)) + 17.0 * sin(p.y * 0.017 + p.x * 0.005));
    ${let_('wide', vec3)} = ${vec3}(strata.y * 11.0, strata.y * 11.0, strata.y * 1.7); ${let_('bed', vec4)} = noiseOf((lean + broken) / wide + 9.0);
    ${let_('step1', float)} = bed.w * 4.0; ${let_('t', float)} = clamp((fract(step1) - 0.45) / 0.5, 0.0, 1.0); ${let_('ledge', float)} = t * t * (3.0 - 2.0 * t);
    ${let_('shown', float)} = strata.x * smoothstep(0.25, 0.6, g2.w * 0.3 + bend.w * 0.8); ${let_('edge', vec3)} = bed.xyz / wide * (4.0 * 6.0 * t * (1.0 - t) / 0.5);
    ${let_('kind', float)} = hashOf(${vec3}(floor(step1), 2.0, 5.0));
    // (small ones stand on the large: a hollow has worn smooth)
    ${let_('worn', float)} = 0.55 + 0.45 * g1.w;
    ${let_('rise', vec3)} = strata.w * (big * 17.0 + (crag * 5.0 + fine * 2.0 * near3 * (0.4 + 0.6 * g2.w)) * worn + slab * 0.75 + chip * 0.75) + shown * edge * 2.0;
    ${let_('light', float)} = mix(1.0, 0.5 + 0.25 * g1.w + 0.25 * g2.w + (0.2 * g3.w - 0.05) * near3, strata.w) * mix(1.0, 0.7 + 0.2 * ledge + 0.34 * kind, shown);
    // (no face leans over so far that it is black)
    return ${vec4}(rise / (1.0 + 0.45 * length(rise)), light);
  }`;
const GLSL = {
  vec4: 'vec4',
  vec3: 'vec3',
  float: 'float',
  fn: (name, args, out) => `${out} ${name}(${args.map(([arg, type]) => `${type} ${arg}`).join(', ')})`,
  let_: (name, type) => `${type} ${name}`
};
const WGSL = {
  vec4: 'vec4f',
  vec3: 'vec3f',
  float: 'f32',
  fn: (name, args, out) => `fn ${name}(${args.map(([arg, type]) => `${arg}: ${type}`).join(', ')}) -> ${out}`,
  let_: name => `let ${name}`
};

// strata: as for rockOf; rocky: of rockyPictures. isRock: 1 where the picture in `slot` is rock
export const CLIFFS_GLSL = {
  declared: `uniform vec4 strata, rocky;${NOISE(GLSL)}${ROCK(GLSL)}
  float isRock(float slot) { int i = int(slot + 0.5); return i < 64 ? float((int(rocky[i / 16]) >> (i % 16)) & 1) : 0.0; }`,
  // n: the way the ground faces, which its pictures are lit by next
  read: `
    float cragged = 1.0;
    if (strata.x + strata.w > 0.0 && n.z < 0.93) {
      float steep = mix(mix(isRock(vLayers.x), isRock(vLayers.y), vCorner.x), mix(isRock(vLayers.z), isRock(vLayers.w), vCorner.x), vCorner.y) * (1.0 - smoothstep(0.72, 0.93, n.z));
      if (steep > 0.0) {
        vec4 rock = rockOf(vWorld, max(length(dPx), length(dPy)), strata); vec3 flatWay = n;
        cragged = mix(1.0, rock.w, steep); n = normalize(n - (rock.xyz - n * dot(rock.xyz, n)) * steep); n = normalize(vec3(n.xy, max(n.z, 0.06)));
        // (the light of the sky is stronger on the side of the sun and from above, or rock in shade would be flat)
        vec3 turned = n - flatWay; soft *= clamp(1.0 + 0.45 * (dot(turned.xy, sunDir.xy) / max(length(sunDir.xy), 0.2) + 0.4 * turned.z), 0.5, 1.6);
      }
    }`,
  applied: `
    c *= cragged;`
};
export const CLIFFS_WGSL = {
  declared: `${NOISE(WGSL)}${ROCK(WGSL)}
fn isRock(slot: f32) -> f32 { let i = i32(slot + 0.5); if (i > 63) { return 0.0; } return f32((i32(T.rocky[i / 16]) >> u32(i % 16)) & 1); }`,
  read: `
  var cragged = 1.0;
  if (T.strata.x + T.strata.w > 0.0 && n.z < 0.93) {
    let steep = mix(mix(isRock(v.vLayers.x), isRock(v.vLayers.y), v.vCorner.x), mix(isRock(v.vLayers.z), isRock(v.vLayers.w), v.vCorner.x), v.vCorner.y) * (1.0 - smoothstep(0.72, 0.93, n.z));
    if (steep > 0.0) {
      let rock = rockOf(vWorld, max(length(dPx), length(dPy)), T.strata); let flatWay = n;
      cragged = mix(1.0, rock.w, steep); n = normalize(n - (rock.xyz - n * dot(rock.xyz, n)) * steep); n = normalize(vec3f(n.xy, max(n.z, 0.06)));
      let turned = n - flatWay; soft *= clamp(1.0 + 0.45 * (dot(turned.xy, P.sunDir.xy) / max(length(P.sunDir.xy), 0.2) + 0.4 * turned.z), 0.5, 1.6);
    }
  }`,
  applied: `
  c *= cragged;`
};
