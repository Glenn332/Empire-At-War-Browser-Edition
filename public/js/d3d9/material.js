// Materials drawn with a mod's own compiled effect: one the original game does not have, or a copy of an original one
// that takes material values the original does not or needs a newer shader model (see ownShader). Its shaders are
// translated and run as they are, with the constants the game supplies them (lights, matrices, bone palette, the
// material's values), rather than our look-alike of the original shader of that name.
import { fetchBinary, fetchBaseFile } from '../vfs.js';
import { decodeShader, fourcc } from './shadercode.js';
import { DEPTHS_GLSL } from '../game/grounddepths.js';
import { SHOT_LIGHT_GLSL, SHOT_LIGHT_WGSL } from '../shotlight.js';
import {
  ParameterShape,
  ParameterType,
  RegisterSet,
  RenderState,
  StateSource,
  annotationOf,
  objectString,
  objectTokens,
  packConstant,
  parameterByName,
  parameterFloats,
  readConstantTable,
  readEffect,
  readConstantProgram,
  runConstantProgram,
  stateInfo
} from './effect.js';
import { HELPERS, LANGUAGES, translateShader } from './translate.js';
import { MAX_REGISTERS, MAX_TEXTURES } from './limits.js';
import { readFixedState, fixedVertexLines, fixedPixelLines, stageCount, readsTexture } from './fixedfunction.js';
import { PASS_WGSL, MODEL_DRAW_WGSL } from '../gpu/programs.js';

const LOD = { FIXEDFUNCTION: 0, DX8: 1, DX8ATI: 2, DX9: 3 };

// Constants the shader works out per draw from the object and camera (no CPU table).
const MATRICES = new Set([
  'WORLD', 'VIEW', 'PROJECTION', 'WORLDVIEW', 'WORLDVIEWPROJECTION', 'VIEWPROJECTION', 'WORLDINVERSE', 'VIEWINVERSE',
  'WORLDVIEWINVERSE', 'WORLDINVERSETRANSPOSE'
]);
const PER_DRAW_VECTORS = /^(EYE_POSITION|EYE_OBJ_POSITION|LIGHT_SCALE|DIR_LIGHT_OBJ_VEC_[0-2])$/;
const perDrawSemantic = semantic => MATRICES.has(semantic) || PER_DRAW_VECTORS.test(semantic);
// (the per-draw values a pixel shader works out itself; it is handed the others by the vertex shader)
const PIXEL_OWN = new Set(['EYE_POSITION', 'LIGHT_SCALE', 'VIEW', 'VIEWINVERSE']);
const LAMP_GROUPS = 16; // of a land map (game/battletimes.js): MAP_LAMPS, four in each register
const PALETTE = 'SKINMATRIXARRAY';
const BONES = 24;

const sameBytes = (a, b) => {
  const x = new Uint8Array(a instanceof ArrayBuffer ? a : a.buffer, a.byteOffset || 0, a.byteLength),
    y = new Uint8Array(b instanceof ArrayBuffer ? b : b.buffer, b.byteOffset || 0, b.byteLength);
  if (x.byteLength !== y.byteLength) return false;
  for (let i = 0; i < x.byteLength; i++) if (x[i] !== y[i]) return false;
  return true;
};

// --- the effect a shader name stands for, when a mod changed it

const effects = new Map();
let nextEffectId = 1;

// ?nomodshaders: every material drawn by our own programs, as before mods' shaders were translated
const translationOff = typeof location !== 'undefined' && /[?&]nomodshaders(&|=|$)/.test(location.search);

// A promise of the compiled effect for `shader` (as a material names it, "MeshBumpColorize.fx") at shader detail
// `detail`, or of null when the game's own shader (or our look-alike of it) draws it.
export function loadModEffect(shader, detail) {
  if (translationOff) return Promise.resolve(null);
  const key = shader.toLowerCase() + '|' + detail;
  let entry = effects.get(key);
  if (!entry) {
    entry = { ready: false, value: null, promise: null };
    entry.promise = compileEffect(shader, detail)
      .catch(error => {
        console.warn('mod shader', shader, error.message);
        return null;
      })
      .then(value => {
        entry.ready = true;
        entry.value = value;
        return value;
      });
    effects.set(key, entry);
  }
  return entry.promise;
}
// A promise of the effect for `shader` translated whether or not a mod changed it (the parts of the game drawn with
// a mod's own effect use the original game's for what goes with it, such as the fog of war over a translated ground),
// or of null when it cannot be translated.
export function loadGameEffect(shader, detail) {
  const key = shader.toLowerCase() + '|' + detail + '|any';
  let entry = effects.get(key);
  if (!entry) {
    entry = { ready: false, value: null, promise: null };
    entry.promise = compileEffect(shader, detail, false)
      .catch(error => {
        console.warn('game shader', shader, error.message);
        return null;
      })
      .then(value => {
        entry.ready = true;
        entry.value = value;
        return value;
      });
    effects.set(key, entry);
  }
  return entry.promise;
}

// The compiled effect if it is already loaded: undefined while it loads, null for none.
export function modEffectNow(shader, detail) {
  if (translationOff) return null;
  const entry = effects.get(shader.toLowerCase() + '|' + detail);
  return entry && entry.ready ? entry.value : undefined;
}

async function compileEffect(shader, detail, ownOnly = true) {
  const file = shader.replace(/\.fx$/i, '.fxo');
  let path = null,
    bytes = null;
  for (const folder of ['Data/Art/Shaders/', 'Data/Art/Shaders/Engine/']) {
    bytes = await fetchBinary(folder + file).catch(() => null);
    if (bytes) {
      path = folder + file;
      break;
    }
  }
  if (!bytes) return null;
  if (ownOnly) {
    const original = await fetchBaseFile(path).catch(() => null);
    if (original && (sameBytes(bytes, original) || !ownShader(bytes, original, detail))) return null;
  }
  return compileEffectBytes(bytes, shader, detail);
}

// What an effect offers the game: its material parameters (those without a semantic) and the highest shader model
// it draws with at `detail`.
export function effectInterface(bytes, detail) {
  const effect = readEffect(bytes);
  const parameters = effect.parameters
    .filter(parameter => !parameter.semantic && parameter.class !== ParameterShape.object && !parameter.name.startsWith('_'))
    .map(parameter => parameter.name.toLowerCase());
  let model = 0;
  const technique = pickTechnique(effect, detail);
  for (const pass of technique?.passes || [])
    for (const state of pass.states) {
      const kind = stateInfo(state.operation).kind;
      if (kind !== 'vertexShader' && kind !== 'pixelShader') continue;
      const tokens = shaderTokens(effect, state);
      if (tokens && tokens.length > 1) model = Math.max(model, (tokens[0] >>> 8) & 0xff);
    }
  return { parameters: new Set(parameters), model };
}

// Whether a mod's copy of an original effect is its own shader rather than a rebuild of the original: it takes
// material values the original does not, or needs a newer shader model. (Most mods carry rebuilt copies of every
// original shader, and those keep our own drawing.)
function ownShader(bytes, original, detail) {
  const mine = effectInterface(bytes, detail),
    theirs = effectInterface(original, detail);
  return mine.model > theirs.model || [...mine.parameters].some(name => !theirs.parameters.has(name));
}

const setsShader = pass => pass.states.some(state => /^(vertex|pixel)Shader$/.test(stateInfo(state.operation).kind));

// The effect in `bytes` translated for drawing at shader detail `detail`, or null when it has no technique there that
// draws. Its first drawing pass is the result; further ones are in its `extraPasses`, drawn after it in order. Passes
// that only put render states back (no shaders) are left out. Throws for what it cannot translate.
export function compileEffectBytes(bytes, shader, detail) {
  const effect = readEffect(bytes);
  const technique = pickTechnique(effect, detail);
  if (!technique) return null;
  const passes = technique.passes.filter(setsShader).map(pass => compilePass(effect, pass, shader));
  if (!passes.length || passes.some(pass => !pass)) return null;
  passes[0].extraPasses = passes.slice(1);
  return passes[0];
}

function pickTechnique(effect, detail) {
  for (const technique of effect.techniques) {
    if (technique.name === 'max_viewport') continue;
    const annotation = annotationOf(technique, 'LOD');
    const lod = annotation ? (LOD[objectString(effect, annotation.object)] ?? 3) : 3;
    if (lod <= detail) return technique;
  }
  return null;
}

const literalOf = state => {
  if (state.source !== StateSource.constant || state.value.class === ParameterShape.object || !state.value.value?.length) return undefined;
  const word = state.value.value[0];
  return state.value.type === ParameterType.float ? Math.trunc(new Float32Array(new Uint32Array([word]).buffer)[0]) : word;
};

function shaderTokens(effect, state) {
  if (state.source === StateSource.constant) return objectTokens(effect, state.value.object);
  if (state.source === StateSource.parameter) {
    const parameter = parameterByName(effect, state.reference);
    return parameter ? objectTokens(effect, parameter.object) : null;
  }
  throw new Error('a shader chosen by an expression');
}

// D3DBLEND: 1 zero, 2 one, 3 source colour, 4 one minus it, 5 source alpha, 6 one minus it, 7 target alpha, 8 one
// minus it, 9 target colour, 10 one minus it. How the pass blends: from its own states where they are plain values,
// else from what the shader name says (as our own programs decide).
function blendOf(states, name) {
  const enabled = states.get(RenderState.alphaBlendEnable),
    source = states.get(RenderState.srcBlend),
    target = states.get(RenderState.destBlend);
  const byName = /additive|nebula|meshshield/.test(name) ? 'additive' : /alpha|tree\.fx|grass/.test(name) ? 'alpha' : 'opaque';
  if (enabled === undefined || source === undefined || target === undefined)
    return { kind: byName, source: source ?? (byName === 'additive' ? 2 : 5), target: target ?? (byName === 'additive' ? 2 : 6) };
  if (!enabled) return { kind: 'opaque', source: 2, target: 1 };
  const kind = target === 2 ? 'additive' : source === 5 && target === 6 ? 'alpha' : 'custom';
  return { kind, source, target };
}

// The vertex types whose texture coordinates the game hands its shaders 4096 times larger (every shader of the
// original game drawn with them divides them by 4096 again).
const PACKED_TEXCOORD_TYPES = new Set(['ald3dvertrskinnu2', 'ald3dvertrskinnu2c']);
const PACKED_TEXCOORD_SCALE = 4096;
function texcoordScaleOf(effect) {
  const vertexType = parameterByName(effect, '_ALAMO_VERTEX_TYPE');
  const name = vertexType && vertexType.object >= 0 ? String(objectString(effect, vertexType.object) || '') : '';
  return PACKED_TEXCOORD_TYPES.has(name.trim().toLowerCase()) ? PACKED_TEXCOORD_SCALE : 1;
}

function compilePass(effect, pass, shader) {
  let vertexTokens = null,
    pixelTokens = null;
  const states = new Map();
  for (const state of pass.states) {
    const info = stateInfo(state.operation);
    if (info.kind === 'vertexShader') vertexTokens = shaderTokens(effect, state);
    else if (info.kind === 'pixelShader') pixelTokens = shaderTokens(effect, state);
    else if (info.kind === 'render') {
      const value = literalOf(state);
      if (value !== undefined) states.set(info.number, value);
    }
  }
  const vertexProgram = vertexTokens && vertexTokens.length > 1 ? decodeShader(vertexTokens) : null,
    pixelProgram = pixelTokens && pixelTokens.length > 1 ? decodeShader(pixelTokens) : null;
  if ((vertexProgram && vertexProgram.stage !== 'vertex') || (pixelProgram && pixelProgram.stage !== 'pixel')) return null;
  // (a stage without a shader is D3D9's fixed function)
  const fixed = vertexProgram && pixelProgram ? null : readFixedState(effect, pass);
  const vertex = vertexProgram ? stagePlan(effect, vertexProgram, 'vertex') : fixedPlan(effect, fixed, 'vertex'),
    pixel = pixelProgram ? stagePlan(effect, pixelProgram, 'pixel') : fixedPlan(effect, fixed, 'pixel');
  if (pixel.palette) throw new Error('a pixel shader reading the bone palette');
  vertex.texcoordScale = texcoordScaleOf(effect);
  const name = shader.toLowerCase();
  const compiled = {
    id: nextEffectId++,
    shader,
    effect,
    blend: blendOf(states, name),
    depthWrite: states.has(RenderState.zWriteEnable) ? !!states.get(RenderState.zWriteEnable) : null,
    // (particles and the marks under units are not shaded by the scene's shadows and bolt lights)
    lit: !/skydome|nebula|^prim|^blob/.test(name),
    skinned: !!vertex.palette,
    vertex,
    pixel,
    renderStates: states,
    extraPasses: [],
    alphaTest: states.get(RenderState.alphaTestEnable) ? (states.get(RenderState.alphaFunc) ?? 8) : 0,
    alphaRef: states.get(RenderState.alphaRef) ?? 0,
    glsl: null,
    wgsl: new Map(), // vertex colour -> { plain, instanced }: the WGSL source as uniforms its materials share
    wgslTranslation: null,
    slots: null
  };
  compiled.glsl = buildGlsl(compiled);
  return compiled;
}

// The effect drawn alpha blended by its own alpha where the caller sets the blending (the ground's layer passes: the
// game blends them, the effect does not say so).
const alphaBlended = new WeakMap();
export function alphaBlendedEffect(compiled) {
  let blended = alphaBlended.get(compiled);
  if (!blended) {
    blended = { ...compiled, id: nextEffectId++, blend: { kind: 'alpha', source: 5, target: 6 }, glsl: null, wgsl: new Map(), wgslTranslation: null };
    blended.glsl = buildGlsl(blended);
    alphaBlended.set(compiled, blended);
  }
  return blended;
}

// The effect drawn on particles: its vertex shader is handed quads laid out from the values of each particle
// (PARTICLE_GLSL and PARTICLE_WGSL) instead of a mesh's vertices. Null for one that reads bones, which particles have not.
const particleEffects = new WeakMap();
export function particleEffect(compiled) {
  if (compiled.vertex.palette) return null;
  let drawn = particleEffects.get(compiled);
  if (!drawn) {
    drawn = { ...compiled, id: nextEffectId++, particles: true, extraPasses: [], glsl: null, wgsl: new Map(), wgslTranslation: null };
    drawn.glsl = buildGlsl(drawn);
    particleEffects.set(compiled, drawn);
  }
  return drawn;
}

// What one shader reads: its constant registers by where their values come from, its samplers, its bone palette, its
// constant program (run on the CPU, or in the shader itself when it reads values of the object drawn).
function stagePlan(effect, program, stage) {
  const table = program.comments.get(fourcc('CTAB'));
  const constants = table ? readConstantTable(table).constants : [];
  const plan = {
    program,
    fixed: null,
    stage,
    expressions: [],
    cpu: [],
    perDraw: new Map(),
    samplers: new Map(),
    palette: null,
    constantProgram: null,
    constantProgramInputs: [],
    constantProgramInShader: false,
    inputBase: 0,
    samplersUsed: null
  };
  for (const constant of constants) {
    const parameter = parameterByName(effect, constant.name);
    const semantic = (parameter?.semantic || '').toUpperCase();
    if (constant.set === RegisterSet.sampler) {
      for (let k = 0; k < Math.max(1, constant.count); k++)
        plan.samplers.set(constant.index + k, samplerBinding(effect, parameter, constant));
      continue;
    }
    if (constant.set !== RegisterSet.float4) continue;
    if (semantic === PALETTE) {
      plan.palette = { first: constant.index, count: constant.count, rowsPerBone: Math.max(1, Math.round(constant.count / BONES)) };
      continue;
    }
    if (perDrawSemantic(semantic)) {
      for (let k = 0; k < constant.count; k++) plan.perDraw.set(constant.index + k, { semantic, constant, offset: k });
      continue;
    }
    plan.cpu.push({ constant, parameter, semantic });
  }
  const pres = program.comments.get(fourcc('PRES'));
  if (pres && pres.length) {
    plan.constantProgram = readConstantProgram(pres);
    if (plan.constantProgram)
      for (const constant of plan.constantProgram.inputs.constants) {
        if (constant.set !== RegisterSet.float4) continue;
        const parameter = parameterByName(effect, constant.name);
        const semantic = (parameter?.semantic || '').toUpperCase();
        if (semantic === PALETTE) throw new Error('a constant program reading the bone palette');
        if (perDrawSemantic(semantic)) plan.constantProgramInShader = true;
        plan.constantProgramInputs.push({ constant, parameter, semantic });
      }
  }
  return plan;
}

function samplerBinding(effect, sampler, constant) {
  let texture = null;
  for (const state of sampler?.samplerStates || [])
    if (stateInfo(state.operation).kind === 'texture' && state.source === StateSource.parameter) texture = parameterByName(effect, state.reference);
  return {
    name: constant.name,
    texture: texture?.name || '',
    semantic: (texture?.semantic || '').toUpperCase(),
    cube: sampler?.type === ParameterType.samplerCube || texture?.type === ParameterType.textureCube
  };
}

// A fixed-function stage: its registers (vertex: the three lights as direction, diffuse and specular, the ambient,
// the five material values; pixel: the texture factor), then the inputs of the expressions the pass sets its
// material, ambient, texture transforms or texture factor with (run in the shader: they may read the object's light scale).
const FIXED_LIGHTS = 0, FIXED_AMBIENT = 9, FIXED_MATERIAL = 10, FIXED_VERTEX_REGISTERS = 15;
const FIXED_FACTOR = 0, FIXED_PIXEL_REGISTERS = 1;
const RENDER_AMBIENT = 139, RENDER_TEXTURE_FACTOR = 60;

function fixedPlan(effect, fixed, stage) {
  const plan = {
    program: null,
    fixed,
    stage,
    expressions: [],
    cpu: [],
    perDraw: new Map(),
    samplers: new Map(),
    palette: null,
    constantProgram: null,
    constantProgramInputs: [],
    constantProgramInShader: false,
    inputBase: 0,
    samplersUsed: new Map(),
    registerCount: 1
  };
  const belongs = stage === 'vertex' ? x => x.kind === 'material' || x.kind === 'textureTransform' || (x.kind === 'render' && x.number === RENDER_AMBIENT) : x => x.kind === 'render' && x.number === RENDER_TEXTURE_FACTOR;
  let base = stage === 'vertex' ? FIXED_VERTEX_REGISTERS : FIXED_PIXEL_REGISTERS;
  for (const expression of fixed.expressions.filter(belongs)) {
    const program = readConstantProgram(expression.words);
    if (!program || !program.code.length) continue;
    const inputs = program.inputs.constants
      .filter(constant => constant.set === RegisterSet.float4)
      .map(constant => {
        const parameter = parameterByName(effect, constant.name);
        const semantic = (parameter?.semantic || '').toUpperCase();
        if (semantic === PALETTE) throw new Error('a state reading the bone palette');
        return { constant, parameter, semantic };
      });
    plan.expressions.push({ ...expression, program, inputs, inputBase: base });
    base += Math.ceil(program.inputComponents / 4);
  }
  plan.registerCount = Math.max(1, base);
  if (plan.registerCount > MAX_REGISTERS) throw new Error('too many constant registers');
  if (stage === 'pixel')
    for (let n = 0; n < stageCount(fixed); n++) {
      const st = fixed.stages[n];
      if (!readsTexture(st)) continue;
      plan.samplers.set(n, { name: 'stage' + n, texture: st.texture, semantic: st.textureSemantic, cube: st.cube });
      plan.samplersUsed.set(n, st.cube ? 'cube' : '2d');
    }
  return plan;
}

// --- per-frame values the game supplies

// The game values of one light source (our model lighting, or the planets'), worked out when its lights change.
const frameStates = new WeakMap();
function frameOf(lighting) {
  let frame = frameStates.get(lighting);
  if (!frame) {
    frame = { signature: NaN, sphAll: new Float32Array(48), sphFill: new Float32Array(48), lights: null, ambient: [0, 0, 0], cloud: null, fog: null, fowSide: 0 };
    frameStates.set(lighting, frame);
  }
  return frame;
}

// A spherical-harmonic light as the 4x4 irradiance matrices of Ramamoorthi and Hanrahan (one per colour channel):
// E(n) = (n, 1) M (n, 1), from directional lights and an ambient term, in world space.
function sphMatrices(lights, ambient, out) {
  const L = [new Float64Array(9), new Float64Array(9), new Float64Array(9)];
  for (const light of lights) {
    const [x, y, z] = light.direction;
    const basis = [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
    for (let c = 0; c < 3; c++) for (let k = 0; k < 9; k++) L[c][k] += light.color[c] * basis[k];
  }
  const c1 = 0.429043, c2 = 0.511664, c3 = 0.743125, c4 = 0.886227, c5 = 0.247708;
  for (let c = 0; c < 3; c++) {
    const l = L[c];
    const l00 = l[0] + ambient[c] / c4, l1m1 = l[1], l10 = l[2], l11 = l[3], l2m2 = l[4], l2m1 = l[5], l20 = l[6], l21 = l[7], l22 = l[8];
    out.set(
      [c1 * l22, c1 * l2m2, c1 * l21, c2 * l11, c1 * l2m2, -c1 * l22, c1 * l2m1, c2 * l1m1, c1 * l21, c1 * l2m1, c3 * l20, c2 * l10, c2 * l11, c2 * l1m1, c2 * l10, c4 * l00 - c5 * l20],
      c * 16
    );
  }
}

// The scene's lights as the game's effects take them. Our model lighting holds the colours doubled (what our own
// shaders expect; `mapColourScale` 0.5 brings them back), the planets' the map's values (scale 1). Land draws with
// colours of its own look, so it hands the map's values over apart (`mapLights`).
function refreshFrame(lighting) {
  const frameState = frameOf(lighting);
  const values = [lighting.sunDir, lighting.sunColor, lighting.sunSpecular, lighting.fillDir, lighting.fillColor, lighting.fillDir2, lighting.fillColor2, lighting.ambient];
  let signature = 0;
  for (const v of values) signature = signature * 31 + (v.value.x ?? v.value.r) * 7 + (v.value.y ?? v.value.g) * 13 + (v.value.z ?? v.value.b) * 17;
  signature += lighting.fogRange.value.x * 3 + lighting.fogRange.value.y * 5 + lighting.fowSide.value + (lighting.mapColourScale ?? 0.5);
  const map = lighting.mapLights?.value;
  if (map) for (const light of map.lights) signature = signature * 31 + light.color[0] * 7 + light.color[1] * 13 + light.color[2] * 17 + light.direction[0] * 19 + light.direction[2] * 23;
  const lamps = lighting.lamps?.value;
  if (lamps) for (const bright of lamps) signature = signature * 31 + bright;
  if (signature === frameState.signature) return false;
  frameState.signature = signature;
  const direction = v => {
    const length = Math.hypot(v.x, v.y, v.z) || 1;
    return [v.x / length, v.y / length, v.z / length];
  };
  const scale = lighting.mapColourScale ?? 0.5;
  const half = c => [c.r * scale, c.g * scale, c.b * scale];
  frameState.lights = [
    { direction: direction(lighting.sunDir.value), color: half(lighting.sunColor.value), specular: [lighting.sunSpecular.value.r, lighting.sunSpecular.value.g, lighting.sunSpecular.value.b] },
    { direction: direction(lighting.fillDir.value), color: half(lighting.fillColor.value), specular: [0, 0, 0] },
    { direction: direction(lighting.fillDir2.value), color: half(lighting.fillColor2.value), specular: [0, 0, 0] }
  ];
  frameState.ambient = half(lighting.ambient.value);
  if (map) {
    // the map's lights as they are (land keeps its own look in the colours above)
    frameState.lights = map.lights.map(light => ({ direction: direction({ x: light.direction[0], y: light.direction[1], z: light.direction[2] }), color: [...light.color], specular: [...light.specular] }));
    frameState.ambient = [...map.ambient];
  }
  sphMatrices(frameState.lights, frameState.ambient, frameState.sphAll);
  sphMatrices(frameState.lights.slice(1), frameState.ambient, frameState.sphFill);
  frameState.fog = lighting.fogRange.value.y > 0 ? [lighting.fogRange.value.x, lighting.fogRange.value.y] : null;
  frameState.fowSide = lighting.fowSide.value;
  frameState.lamps = lamps ? Array.from({ length: LAMP_GROUPS }, (_, group) => lamps[group] ?? 1) : null;
  return true;
}

// The cloud shadows drift and the wind swells every frame: they are read apart from the lights (only effects that read
// them refresh for them).
function refreshWeather(lighting) {
  const frameState = frameOf(lighting);
  const at = lighting.cloudAt?.value;
  const wind = lighting.wind?.value,
    speed = wind ? Math.hypot(wind.x, wind.y) : 0;
  frameState.wind = speed > 0 ? [wind.x / speed, wind.y / speed, 0, speed] : [0, 0, 0, 0];
  frameState.weatherWind = lighting.weatherWind?.value || null;
  frameState.wetness = lighting.wetness?.value ?? null;
  frameState.cloud = at && at.z > 0 && lighting.cloudMap?.value ? at : null;
}

// The value of a constant the game sets each frame, row-major, or null for a semantic it does not set this way.
function frameValue(frameState, semantic, clock) {
  const light = /^DIR_LIGHT_(VEC|DIFFUSE|SPECULAR)_([0-2])$/.exec(semantic);
  if (light) {
    const l = frameState.lights[+light[2]];
    if (light[1] === 'VEC') return [...l.direction, 0];
    return [...(light[1] === 'DIFFUSE' ? l.color : l.specular), 1];
  }
  switch (semantic) {
    case 'GLOBAL_AMBIENT': return [...frameState.ambient, 1];
    case 'SPH_LIGHT_ALL': return frameState.sphAll;
    case 'SPH_LIGHT_FILL': return frameState.sphFill;
    case 'TIME': return [clock];
    case 'MAP_LAMPS': return frameState.lamps;
    case 'MAP_WETNESS': return frameState.wetness === null ? null : [frameState.wetness];
    case 'WIND_BEND_VECTOR': {
      const wind = frameState.weatherWind;
      return wind && [wind.x, wind.y, wind.blown, wind.strength];
    }
    case 'FOG_VALS': {
      if (!frameState.fog) return [0, 1, 0, 0];
      const [start, end] = frameState.fog;
      return [1 / (start - end), -end / (start - end), 0, 0];
    }
    case 'RESOLUTION_CONSTANTS': {
      const width = globalThis.innerWidth || 1920,
        height = globalThis.innerHeight || 1080;
      return [width, height, 0.5 / width, 0.5 / height];
    }
    case 'WIND_GRASS_PARAMS': return frameState.wind;
    case 'FOW_TEX_U': return frameState.fowSide > 0 ? [1 / frameState.fowSide, 0, 0, 0] : null;
    case 'CLOUD_TEX_U': return frameState.cloud ? [1 / frameState.cloud.z, 0, 0, frameState.cloud.x / frameState.cloud.z] : null;
    case 'CLOUD_TEX_V': return frameState.cloud ? [0, 1 / frameState.cloud.z, 0, frameState.cloud.y / frameState.cloud.z] : null;
    case 'FOW_TEX_V': return frameState.fowSide > 0 ? [0, 1 / frameState.fowSide, 0, 0] : null;
    default: return null;
  }
}

// A material's value for a parameter of no semantic: its own (the model's), else the effect's default.
function materialValue(parameter, constant, params, teamColor) {
  const name = parameter?.name || constant.name;
  if (name === 'Colorization' && teamColor) return [teamColor.r, teamColor.g, teamColor.b, 1];
  const own = params[name];
  if (Array.isArray(own)) return own;
  if (typeof own === 'number') return [own];
  if (parameter) return parameterFloats(parameter);
  return constant.defaults ? Array.from(constant.defaults) : [];
}

const shapeOf = (parameter, constant) => parameter || { rows: constant.rows, columns: constant.columns, elements: constant.elements };

// Material values that change every frame (the water's sliding texture axes): with this key set in a material's
// params, its tables are filled again each frame.
export const CHANGING_VALUES = Symbol('changing values');

// Textures the game sets on the pixel stages itself after the pass begins (a particle's own texture on stage 0): with
// this key set in a material's params to a list by stage, they take the place of the effect's own textures.
export const STAGE_TEXTURES = Symbol('stage textures');

// The CPU side of one material: its register tables, refreshed when the scene's lights change. A constant program
// that runs in the shader gets its CPU inputs at the plan's inputBase in the same table.
export function constantTables(compiled, params, teamColor, lighting, clock) {
  const tables = { vertex: new Float32Array(MAX_REGISTERS * 4), pixel: new Float32Array(MAX_REGISTERS * 4), signature: NaN, fillTone: 1 };
  const stages = [compiled.vertex, compiled.pixel].map(plan => ({
    plan,
    table: tables[plan.stage],
    inputs: plan.constantProgram ? new Float32Array(Math.max(4, plan.constantProgram.inputComponents)) : null,
    usesTime: [...plan.cpu, ...plan.constantProgramInputs, ...plan.expressions.flatMap(expression => expression.inputs)].some(entry =>
      /^(TIME|CLOUD_TEX_[UV]|WIND_BEND_VECTOR|MAP_WETNESS)$/.test(entry.semantic)
    )
  }));
  const fill = (entries, table) => {
    for (const { constant, parameter, semantic } of entries) {
      if (perDrawSemantic(semantic)) continue;
      const value = (semantic && frameValue(frameOf(lighting), semantic, clock.value)) || materialValue(parameter, constant, params, teamColor);
      // (a hull toned by a mod takes less of the softer lights too: game/hulltones.js)
      const toned = tables.fillTone !== 1 && /^SPH_LIGHT/.test(semantic) ? value.map(part => part * tables.fillTone) : value;
      packConstant(shapeOf(parameter, constant), toned, constant, table);
    }
  };
  tables.refresh = () => {
    refreshWeather(lighting);
    const changed = refreshFrame(lighting);
    const frameState = frameOf(lighting);
    if (!changed && tables.signature === frameState.signature && !params[CHANGING_VALUES] && !stages.some(s => s.usesTime)) return;
    tables.signature = frameState.signature;
    for (const stage of stages) {
      const plan = stage.plan;
      if (plan.fixed) {
        fillFixed(plan, stage.table, fill, frameState);
        continue;
      }
      fill(plan.cpu, stage.table);
      if (!plan.constantProgram) continue;
      fill(plan.constantProgramInputs, stage.inputs);
      if (plan.constantProgramInShader) stage.table.set(stage.inputs.subarray(0, Math.min(stage.inputs.length, stage.table.length - plan.inputBase * 4)), plan.inputBase * 4);
      else runConstantProgram(plan.constantProgram, stage.inputs, stage.table);
    }
  };
  return tables;
}

// A fixed-function stage's registers: the scene's lights (towards the light, at the map's colours), the ambient, the
// pass's plain material values and texture factor, and its expressions' inputs.
function fillFixed(plan, table, fill, frameState) {
  const put = (register, values) => {
    for (let k = 0; k < 4; k++) table[register * 4 + k] = values[k] ?? 0;
  };
  if (plan.stage === 'vertex') {
    frameState.lights.forEach((light, i) => {
      put(FIXED_LIGHTS + i * 3, [...light.direction, 0]);
      put(FIXED_LIGHTS + i * 3 + 1, [...light.color, 1]);
      put(FIXED_LIGHTS + i * 3 + 2, [...light.specular, 1]);
    });
    put(FIXED_AMBIENT, [...frameState.ambient, 1]);
    for (let n = 0; n < 5; n++) put(FIXED_MATERIAL + n, plan.fixed.material[n]);
  } else put(FIXED_FACTOR, plan.fixed.textureFactor);
  for (const expression of plan.expressions) {
    const inputs = (expression.cpuInputs ||= new Float32Array(Math.max(4, expression.program.inputComponents)));
    fill(expression.inputs, inputs);
    table.set(inputs.subarray(0, Math.min(inputs.length, table.length - expression.inputBase * 4)), expression.inputBase * 4);
  }
}

// --- per-draw constants, worked out in the shader

const MATRIX_GLSL = {
  WORLD: 'sw_world',
  VIEW: 'viewMatrix',
  PROJECTION: 'projectionMatrix',
  WORLDVIEW: '(viewMatrix * sw_world)',
  WORLDVIEWPROJECTION: '(projectionMatrix * viewMatrix * sw_world)',
  VIEWPROJECTION: '(projectionMatrix * viewMatrix)',
  WORLDINVERSE: 'inverse(sw_world)',
  VIEWINVERSE: 'inverse(viewMatrix)',
  WORLDVIEWINVERSE: 'inverse(viewMatrix * sw_world)',
  WORLDINVERSETRANSPOSE: 'transpose(inverse(sw_world))'
};
const MATRIX_WGSL = {
  WORLD: 'sw_world',
  VIEW: 'P.view',
  PROJECTION: 'P.proj',
  WORLDVIEW: '(P.view * sw_world)',
  WORLDVIEWPROJECTION: '(P.proj * P.view * sw_world)',
  VIEWPROJECTION: '(P.proj * P.view)',
  WORLDINVERSE: 'sw_inverse(sw_world)',
  VIEWINVERSE: 'sw_inverse(P.view)',
  WORLDVIEWINVERSE: 'sw_inverse(P.view * sw_world)',
  WORLDINVERSETRANSPOSE: 'transpose(sw_inverse(sw_world))'
};
const LIGHT_DIRECTIONS = ['sunDir', 'fillDir', 'fillDir2'];

// What a per-draw register holds, as an expression where the object's world matrix (sw_world), the camera and the
// light scale are at hand (a vertex shader). `matrixName` declares a matrix once and gives its name.
function perDrawExpression({ semantic, constant, offset }, wgsl, matrixName) {
  const vec4 = wgsl ? 'vec4f' : 'vec4';
  const camera = wgsl ? 'P.cameraPosition' : 'cameraPosition';
  const inverseWorld = wgsl ? 'sw_inverse(sw_world)' : 'inverse(sw_world)';
  if (MATRICES.has(semantic)) {
    const m = matrixName(semantic);
    // a register per column of the shader's (row-vector) matrix, which is a row of ours; or per row (row_major)
    return constant.class === ParameterShape.matrixRows ? `${m}[${offset}]` : `${vec4}(${m}[0][${offset}], ${m}[1][${offset}], ${m}[2][${offset}], ${m}[3][${offset}])`;
  }
  if (offset > 0) return `${vec4}(0.0)`;
  if (semantic === 'EYE_POSITION') return `${vec4}(${camera}, 1.0)`;
  if (semantic === 'EYE_OBJ_POSITION') return `(${inverseWorld} * ${vec4}(${camera}, 1.0))`;
  if (semantic === 'LIGHT_SCALE') return 'sw_lightScale';
  const index = +semantic.slice(-1);
  // (the material's own lights: a planet's are the planets')
  const direction = wgsl ? `B.lightDir[${index}].xyz` : LIGHT_DIRECTIONS[index];
  return `${vec4}(normalize((${inverseWorld} * ${vec4}(${direction}, 0.0)).xyz), 0.0)`;
}

const matrixDeclarer = (lines, wgsl, prefix = 'sw_m_') => {
  const matrices = new Map();
  return semantic => {
    if (!matrices.has(semantic)) {
      const name = prefix + semantic.toLowerCase();
      matrices.set(semantic, name);
      lines.push(wgsl ? `let ${name} = ${MATRIX_WGSL[semantic]};` : `mat4 ${name} = ${MATRIX_GLSL[semantic]};`);
    }
    return matrices.get(semantic);
  };
};

// Every per-draw value one shader needs (its registers and its in-shader constant program's inputs), by register,
// keyed so the vertex shader can hand the pixel shader those it cannot work out itself.
function perDrawNeeds(plan) {
  const needs = new Map();
  for (const [register, entry] of plan.perDraw) needs.set('r' + register, entry);
  if (plan.constantProgramInShader)
    for (const { constant, semantic } of plan.constantProgramInputs)
      if (perDrawSemantic(semantic)) for (let k = 0; k < constant.count; k++) needs.set('i' + (constant.index + k), { semantic, constant, offset: k });
  plan.expressions.forEach((expression, e) => {
    for (const { constant, semantic } of expression.inputs)
      if (perDrawSemantic(semantic)) for (let k = 0; k < constant.count; k++) needs.set(`e${e}i${constant.index + k}`, { semantic, constant, offset: k });
  });
  return needs;
}

// The pixel shader's per-draw values that come from the vertex shader, one varying each: [key, entry] in order.
const handedOn = compiled => [...perDrawNeeds(compiled.pixel)].filter(([, entry]) => !PIXEL_OWN.has(entry.semantic));

// Declarations of the per-draw values a shader reads ("vec4 sw_k12 = ...;") and the name of each, by need key.
function perDrawValues(compiled, plan, wgsl) {
  const lines = [],
    names = new Map();
  const matrixName = matrixDeclarer(lines, wgsl);
  const passed = new Map(handedOn(compiled).map(([key], k) => [key, k]));
  for (const [key, entry] of perDrawNeeds(plan)) {
    const name = 'sw_k' + key;
    let expression;
    if (plan.stage === 'pixel' && passed.has(key)) expression = (wgsl ? 'v.' : 'sw_in_') + 'pd' + passed.get(key);
    else expression = perDrawExpression(entry, wgsl, matrixName);
    names.set(key, name);
    lines.push(wgsl ? `let ${name} = ${expression};` : `vec4 ${name} = ${expression};`);
  }
  return { lines, names };
}

// In the vertex shader: the values handed on to the pixel shader, written to their varyings.
function handOnLines(compiled, wgsl) {
  const lines = [];
  const matrixName = matrixDeclarer(lines, wgsl, 'sw_h_');
  handedOn(compiled).forEach(([, entry], k) => {
    lines.push(`${wgsl ? 'o.' : 'sw_in_'}pd${k} = ${perDrawExpression(entry, wgsl, matrixName)};`);
  });
  return lines;
}

// --- constant programs run in the shader (they read values of the object drawn)

const CONSTANT_PROGRAM_GLSL = {
  mov: a => a, neg: a => `(-${a})`, rcp: a => `sw_rcp(${a})`, frc: a => `fract(${a})`, exp: a => `exp2(${a})`,
  log: a => `sw_log(${a})`, rsq: a => `sw_rsq(${a})`, sin: a => `sin(${a})`, cos: a => `cos(${a})`, asin: a => `asin(${a})`,
  acos: a => `acos(${a})`, atan: a => `atan(${a})`, min: (a, b) => `min(${a}, ${b})`, max: (a, b) => `max(${a}, ${b})`,
  lt: (a, b) => `(${a} < ${b} ? 1.0 : 0.0)`, ge: (a, b) => `(${a} >= ${b} ? 1.0 : 0.0)`, add: (a, b) => `(${a} + ${b})`,
  mul: (a, b) => `(${a} * ${b})`, atan2: (a, b) => `atan(${a}, ${b})`, div: (a, b) => `(${a} / ${b})`,
  cmp: (a, b, c) => `(${a} >= 0.0 ? ${b} : ${c})`, movc: (a, b, c) => `(${a} != 0.0 ? ${b} : ${c})`
};
const CONSTANT_PROGRAM_WGSL = {
  ...CONSTANT_PROGRAM_GLSL,
  lt: (a, b) => `select(0.0, 1.0, ${a} < ${b})`, ge: (a, b) => `select(0.0, 1.0, ${a} >= ${b})`,
  atan2: (a, b) => `atan2(${a}, ${b})`, cmp: (a, b, c) => `select(${c}, ${b}, ${a} >= 0.0)`,
  movc: (a, b, c) => `select(${c}, ${b}, ${a} != 0.0)`
};

// A constant program as shader code: its outputs in "<prefix>q<register>" vec4s. `inputRegister(n)` is the vec4 the
// program's input register n holds.
function constantProgramCode(program, wgsl, language, inputRegister, prefix = 'sw_') {
  const ops = wgsl ? CONSTANT_PROGRAM_WGSL : CONSTANT_PROGRAM_GLSL;
  const scalar = wgsl ? 'f32' : 'float';
  const declare = (name, value) => (wgsl ? `var ${name}: f32 = ${value};` : `${scalar} ${name} = ${value};`);
  const lines = [];
  const temp = prefix + 'cpt',
    out = prefix + 'cpo';
  for (let k = 0; k < program.tempComponents; k++) lines.push(declare(temp + k, '0.0'));
  for (let k = 0; k < program.outputComponents; k++) lines.push(declare(out + k, '0.0'));
  const operand = (o, component) => {
    if (o.relative) throw new Error('a constant program with relative addressing in the shader');
    const at = o.offset + component;
    switch (o.table) {
      case 'literal': return language.literal(program.literals[at] ?? 0);
      case 'input': return `(${inputRegister(at >> 2)}).${'xyzw'[at & 3]}`;
      case 'temp': return temp + at;
      default: return out + at;
    }
  };
  // Outputs can be sparse. Computing opacity in a high register must leave the
  // material colours and lighting in the preceding registers intact.
  const writtenRegisters = new Set();
  const target = (destination, component) => {
    const offset = destination.offset + component;
    if (destination.table === 'temp') return temp + offset;
    writtenRegisters.add(offset >> 2);
    return out + offset;
  };
  for (const instruction of program.code) {
    const { inputs, scalar: firstScalar, components, name, output } = instruction;
    if (output.relative) throw new Error('a constant program with relative addressing in the shader');
    if (name === 'nop') continue;
    if (name === 'dot') {
      const terms = [];
      for (let k = 0; k < Math.min(components, 16); k++) terms.push(`${operand(inputs[0], firstScalar ? 0 : k)} * ${operand(inputs[1], k)}`);
      lines.push(`${target(output, 0)} = ${terms.join(' + ')};`);
      continue;
    }
    // (all components read before any is written, as the CPU program does per component in order)
    for (let k = 0; k < components; k++) {
      const args = inputs.map((input, j) => operand(input, j === 0 && firstScalar ? 0 : k));
      lines.push(`${target(output, k)} = ${ops[name](...args)};`);
    }
  }
  const outputs = new Map();
  for (const register of writtenRegisters) {
    const name = prefix + 'q' + register;
    const parts = [0, 1, 2, 3].map(c => (register * 4 + c < program.outputComponents ? out + (register * 4 + c) : '0.0'));
    lines.push(wgsl ? `let ${name} = vec4f(${parts.join(', ')});` : `vec4 ${name} = vec4(${parts.join(', ')});`);
    outputs.set(register, name);
  }
  return { lines, outputs };
}

// --- the programs

const D3D9_VARYINGS = ['d0', 'd1', 't0', 't1', 't2', 't3', 't4', 't5', 't6', 't7', 'fog'];

function vertexInputGlsl(usage, index, texcoordScale = 1) {
  switch (usage) {
    case 0: return 'vec4(position, 1.0)';
    case 1: return 'sw_blendWeight';
    case 2: return 'sw_blendIndex';
    case 3: return 'sw_normal';
    case 5: return index !== 0 ? 'vec4(0.0, 0.0, 0.0, 1.0)' : texcoordScale === 1 ? 'vec4(uv, 0.0, 1.0)' : `vec4(uv * ${texcoordScale.toFixed(1)}, 0.0, 1.0)`;
    case 6: return 'vec4(tangent, 1.0)';
    case 7: return 'vec4(binormal, 1.0)';
    case 10: return 'sw_vertexColor';
    default: throw new Error('vertex input of usage ' + usage);
  }
}
function vertexInputWgsl(usage, index, texcoordScale = 1) {
  switch (usage) {
    case 0: return 'vec4f(i.position, 1.0)';
    case 1: return 'sw_blendWeight';
    case 2: return 'sw_blendIndex';
    case 3: return 'sw_normal';
    case 5: return index !== 0 ? 'vec4f(0.0, 0.0, 0.0, 1.0)' : texcoordScale === 1 ? 'vec4f(i.uv, 0.0, 1.0)' : `vec4f(i.uv * ${texcoordScale.toFixed(1)}, 0.0, 1.0)`;
    case 6: return 'vec4f(i.tangent, 1.0)';
    case 7: return 'vec4f(i.binormal, 1.0)';
    case 10: return 'sw_vertexColor';
    default: throw new Error('vertex input of usage ' + usage);
  }
}

// The texture slot each sampler of either shader is bound to (at most MAX_TEXTURES in all).
function textureSlots(compiled) {
  const slots = new Map();
  for (const plan of [compiled.vertex, compiled.pixel])
    for (const index of plan.samplersUsed.keys()) {
      const key = plan.stage + index;
      if (!slots.has(key)) slots.set(key, slots.size);
    }
  if (slots.size > MAX_TEXTURES) throw new Error('more than ' + MAX_TEXTURES + ' textures');
  return slots;
}

// The scene images the game renders for its water and ice: the reflection (the scene seen in the water) and the
// refraction (the scene under it). The game reads them at screen positions with the top row first; our WebGL
// targets hold the bottom row first, and our reflection is the mirror camera's own picture, left and right the
// other way round.
const SCENE_TARGETS = new Set(['REFLECTION', 'REFRACTION']);
const TARGET_ROWS_TURNED = { glsl: true, wgsl: false };
function targetCoordinates(coordinates, mode, semantic, wgsl) {
  if (!SCENE_TARGETS.has(semantic)) return coordinates;
  const across = semantic === 'REFLECTION' ? '1.0' : '0.0',
    down = TARGET_ROWS_TURNED[wgsl ? 'wgsl' : 'glsl'] ? '1.0' : '0.0';
  return `sw_target(${coordinates}, ${wgsl ? 'vec3f' : 'vec3'}(${across}, ${down}, ${mode === 'project' ? '1.0' : '0.0'}))`;
}

function sampleGlsl(slot, coordinates, mode, extra, kind) {
  const texture = 'sw_tex' + slot;
  if (kind === 'cube') return `sw_cube(${texture}, (${coordinates}).xyz, ${mode === 'lod' || mode === 'bias' ? extra : '0.0'})`;
  const uv = `(${coordinates}).xy`;
  switch (mode) {
    case 'bias': return `texture(${texture}, ${uv}, ${extra})`;
    case 'lod': return `textureLod(${texture}, ${uv}, ${extra})`;
    case 'grad': return `textureGrad(${texture}, ${uv}, (${extra[0]}).xy, (${extra[1]}).xy)`;
    case 'project': return `texture(${texture}, (${coordinates}).xy / (${coordinates}).w)`;
    default: return `texture(${texture}, ${uv})`;
  }
}
function sampleWgsl(slot, coordinates, mode, extra, kind, stage) {
  const texture = 'sw_tex' + slot,
    sampler = 'sw_smp' + slot;
  if (kind === 'cube') return `sw_cube(${texture}, ${sampler}, (${coordinates}).xyz, ${mode === 'lod' || mode === 'bias' ? extra : '0.0'})`;
  const uv = `(${coordinates}).xy`;
  if (stage === 'vertex' && mode !== 'lod') throw new Error('a vertex shader sampling without a level');
  switch (mode) {
    case 'bias': return `textureSampleBias(${texture}, ${sampler}, ${uv}, ${extra})`;
    case 'lod': return `textureSampleLevel(${texture}, ${sampler}, ${uv}, ${extra})`;
    case 'grad': return `textureSampleGrad(${texture}, ${sampler}, ${uv}, (${extra[0]}).xy, (${extra[1]}).xy)`;
    case 'project': return `textureSample(${texture}, ${sampler}, (${coordinates}).xy / (${coordinates}).w)`;
    default: return `textureSample(${texture}, ${sampler}, ${uv})`;
  }
}

// The light all round in a register of a vertex shader, further down (game/grounddepths.js): the softer lights go and the
// shade there takes the place of the light all round, which is in the last place of each colour's matrix.
// SPH_LIGHT_ALL has the sun in it as well, so there only the light all round changes.
const DEEPER = {
  SPH_LIGHT_FILL: (held, at, vec4, shade) =>
    at % 4 === 3
      ? `(${held} * (1.0 - sw_deep) + ${vec4}(0.0, 0.0, 0.0, ${shade}.${'rgb'[at >> 2]} * sw_deep))`
      : `(${held} * (1.0 - sw_deep))`,
  SPH_LIGHT_ALL: (held, at, vec4, shade, around) =>
    at % 4 === 3 ? `(${held} + ${vec4}(0.0, 0.0, 0.0, (${shade}.${'rgb'[at >> 2]} - ${around}.${'rgb'[at >> 2]}) * sw_deep))` : held,
  GLOBAL_AMBIENT: (held, at, vec4, shade) => `mix(${held}, ${vec4}(${shade}.rgb, 1.0), sw_deep)`
};
function deeperLight(plan, register, held, wgsl) {
  const entry = plan.cpu.find(
    ({ semantic, constant }) => DEEPER[semantic] && register >= constant.index && register < constant.index + constant.count
  );
  return entry
    ? DEEPER[entry.semantic](
        held,
        register - entry.constant.index,
        wgsl ? 'vec4f' : 'vec4',
        wgsl ? 'P.deepShade' : 'deepShade',
        wgsl ? 'P.ambient' : 'ambient'
      )
    : null;
}

// The register a shader reads, where it is not in its own constant array: a per-draw value, an output of its
// in-shader constant program, or a row of the bone palette.
function registerSource(plan, perDraw, programOutputs, wgsl) {
  return n => {
    if (perDraw.names.has('r' + n)) return perDraw.names.get('r' + n);
    if (programOutputs && programOutputs.has(n)) return programOutputs.get(n);
    if (plan.palette && n >= plan.palette.first && n < plan.palette.first + plan.palette.count) return `sw_palette(${n - plan.palette.first})`;
    return null;
  };
}

function translationOptions(plan, language, source, slotOf, varyingsRead) {
  const wgsl = language === 'wgsl';
  return {
    language,
    constant: source,
    changed: plan.stage === 'vertex' ? (n, held) => deeperLight(plan, n, held, wgsl) : null,
    constantArray: wgsl ? (plan.stage === 'vertex' ? 'B.vc' : 'B.pc') : plan.stage === 'vertex' ? 'sw_vc' : 'sw_pc',
    relativeConstant: plan.stage === 'vertex' ? 'sw_vcr' : 'sw_pcr',
    vertexInput: (usage, index) => (wgsl ? vertexInputWgsl : vertexInputGlsl)(usage, index, plan.texcoordScale || 1),
    varying: name => {
      varyingsRead.add(name);
      return (wgsl ? 'v.' : 'sw_in_') + name;
    },
    frontFacing: wgsl ? 'front' : 'gl_FrontFacing',
    fragmentPosition: wgsl ? 'vec4f(v.pos.xy - 0.5, 0.0, 0.0)' : 'vec4(gl_FragCoord.xy - 0.5, 0.0, 0.0)',
    samplerKind: n => (plan.samplers.get(n)?.cube ? 'cube' : '2d'),
    sample: (sampler, coordinates, mode, extra, kind) => {
      const slot = slotOf(plan.stage + sampler);
      coordinates = targetCoordinates(coordinates, mode, plan.samplers.get(sampler)?.semantic, wgsl);
      const sampled = wgsl ? sampleWgsl(slot, coordinates, mode, extra, kind, plan.stage) : sampleGlsl(slot, coordinates, mode, extra, kind);
      // (the fog of war texture: the game's is a colour, white where seen; ours holds how much is seen in red)
      return plan.samplers.get(sampler)?.semantic === 'FOW_TEXTURE' ? `sw_fow(${sampled})` : sampled;
    }
  };
}

// How many constant registers a shader's array holds. A relative read in a shader with a bone palette is a palette
// row (worked out in the shader), so its array ends after the palette and the registers it reads.
const registerCount = (translation, plan) => {
  if (!translation.relativeConstants) return Math.max(1, translation.highestConstant + 1);
  if (plan.palette) return Math.max(1, translation.highestConstant + 1, plan.palette.first + plan.palette.count);
  return MAX_REGISTERS;
};

// Both shaders in one language. The first time also learns which samplers they use (for the texture slots) and
// where an in-shader constant program's CPU inputs go.
function translated(compiled, language) {
  const wgsl = language === 'wgsl';
  if (!compiled.slots) {
    for (const plan of [compiled.vertex, compiled.pixel]) {
      const perDraw = perDrawValues(compiled, plan, false);
      if (plan.fixed) continue;
      const outputs = plan.constantProgramInShader ? constantProgramCode(plan.constantProgram, false, LANGUAGES.glsl, () => 'vec4(0.0)').outputs : null;
      const first = translateShader(plan.program, translationOptions(plan, 'glsl', registerSource(plan, perDraw, outputs, false), () => 0, new Set()));
      plan.samplersUsed = first.samplers;
      if (plan.constantProgramInShader) {
        if (first.relativeConstants && !plan.palette) throw new Error('a constant program in the shader beside relative constants');
        plan.inputBase = registerCount(first, plan);
        if (plan.inputBase + plan.constantProgram.inputComponents / 4 > MAX_REGISTERS) throw new Error('too many constant registers');
      }
    }
    compiled.slots = textureSlots(compiled);
  }
  const result = {};
  for (const plan of [compiled.pixel, compiled.vertex]) {
    const perDraw = perDrawValues(compiled, plan, wgsl);
    const array = wgsl ? (plan.stage === 'vertex' ? 'B.vc' : 'B.pc') : plan.stage === 'vertex' ? 'sw_vc' : 'sw_pc';
    let program = null;
    if (plan.constantProgramInShader)
      program = constantProgramCode(plan.constantProgram, wgsl, LANGUAGES[language], n => perDraw.names.get('i' + n) || `${array}[${plan.inputBase + n}]`);
    const varyingsRead = new Set();
    if (plan.fixed) {
      result[plan.stage] = fixedStage(compiled, plan, language, perDraw, array, varyingsRead);
      continue;
    }
    const translation = translateShader(
      plan.program,
      translationOptions(plan, language, registerSource(plan, perDraw, program?.outputs, wgsl), key => compiled.slots.get(key), varyingsRead)
    );
    result[plan.stage] = { perDraw, program, translation, varyingsRead };
  }
  if (result.pixel.translation.writesDepth) throw new Error('a pixel shader writing depth');
  // (the pixel shader's in-shader inputs go after the registers it reads; so do the vertex shader's)
  for (const plan of [compiled.vertex, compiled.pixel])
    if (plan.fixed) result[plan.stage].count = plan.registerCount;
    else if (plan.constantProgramInShader) result[plan.stage].count = plan.inputBase + Math.ceil(plan.constantProgram.inputComponents / 4);
    else result[plan.stage].count = registerCount(result[plan.stage].translation, plan);
  return result;
}

// A fixed-function stage as the translation of a shader would be: its lines (the pass's expressions first) and what
// it uses.
function fixedStage(compiled, plan, language, perDraw, array, varyingsRead) {
  const wgsl = language === 'wgsl';
  const register = n => `${array}[${n}]`;
  const lines = [];
  const outputs = new Map(),
    textureTransforms = new Map();
  plan.expressions.forEach((expression, e) => {
    const code = constantProgramCode(expression.program, wgsl, LANGUAGES[language], n => perDraw.names.get(`e${e}i${n}`) || register(expression.inputBase + n), `sw_e${e}_`);
    lines.push(...code.lines);
    if (expression.kind === 'textureTransform') {
      const registers = [0, 1, 2, 3].map(n => code.outputs.get(n) || (wgsl ? 'vec4f(0.0)' : 'vec4(0.0)'));
      textureTransforms.set(expression.number, registers);
    } else if (code.outputs.has(0)) outputs.set(expression.kind === 'material' ? 'm' + expression.number : 'r' + expression.number, code.outputs.get(0));
  });
  const varying = name => {
    varyingsRead.add(name);
    return (wgsl ? 'v.' : 'sw_in_') + name;
  };
  if (plan.stage === 'vertex') {
    const parts = { direction: 0, diffuse: 1, specular: 2 };
    const values = {
      light: (i, part) => register(FIXED_LIGHTS + i * 3 + parts[part]),
      ambient: outputs.get('r' + RENDER_AMBIENT) || register(FIXED_AMBIENT),
      material: n => outputs.get('m' + n) || register(FIXED_MATERIAL + n),
      textureTransform: n => textureTransforms.get(n) || null
    };
    lines.push(...fixedVertexLines(plan.fixed, values, wgsl, 'sw_hasVertexColor'));
  } else {
    const fixedVertex = !!compiled.vertex.fixed;
    lines.push(
      ...fixedPixelLines(
        plan.fixed,
        {
          factor: outputs.get('r' + RENDER_TEXTURE_FACTOR) || register(FIXED_FACTOR),
          coordinate: n => varying('t' + (fixedVertex ? n : plan.fixed.stages[n].texCoordIndex & 7)),
          diffuse: varying('d0'),
          specular: varying('d1'),
          sample: (n, coordinates) => {
            const kind = plan.samplersUsed.get(n);
            const slot = compiled.slots.get('pixel' + n);
            coordinates = targetCoordinates(coordinates, 'normal', plan.samplers.get(n)?.semantic, wgsl);
            const sampled = wgsl ? sampleWgsl(slot, coordinates, 'normal', '', kind, 'pixel') : sampleGlsl(slot, coordinates, 'normal', '', kind);
            return plan.samplers.get(n)?.semantic === 'FOW_TEXTURE' ? `sw_fow(${sampled})` : sampled;
          }
        },
        wgsl
      )
    );
  }
  const translation = {
    lines,
    temps: new Set(),
    textureRegisters: new Set(),
    usesAddress: false,
    usesLoop: false,
    loopCounters: [],
    usesPad: false,
    relativeConstants: false,
    highestConstant: plan.registerCount - 1,
    samplers: plan.samplersUsed,
    writesDepth: false
  };
  return { perDraw, program: null, translation, varyingsRead, count: plan.registerCount };
}

function locals(translation, wgsl) {
  const lines = [];
  const v = wgsl ? (name, type, init) => `var ${name}: ${type} = ${init};` : (name, type, init) => `${type} ${name} = ${init};`;
  const vec4 = wgsl ? 'vec4f' : 'vec4';
  for (const n of [...translation.temps].sort((a, b) => a - b)) lines.push(v('r' + n, vec4, `${vec4}(0.0)`));
  for (const n of translation.textureRegisters) lines.push(v('t' + n, vec4, `${vec4}(0.0)`));
  if (translation.usesAddress) lines.push(v('a0', wgsl ? 'vec4i' : 'ivec4', wgsl ? 'vec4i(0)' : 'ivec4(0)'));
  if (translation.usesLoop) lines.push(v('aL', wgsl ? 'i32' : 'int', '0'));
  for (const counter of translation.loopCounters) lines.push(v('sw_step_' + counter, wgsl ? 'i32' : 'int', '0'));
  if (translation.usesPad) lines.push(v('sw_pad0', wgsl ? 'f32' : 'float', '0.0'), v('sw_pad1', wgsl ? 'f32' : 'float', '0.0'));
  return lines;
}

// What a lit surface gets from our renderer on top of its shader: the shadow map and the laser bolt light (our own
// additions, as on our programs), applied to the colour the shader left.
function sceneLightLines(wgsl) {
  if (wgsl)
    return [
      'let sw_face = normalize(cross(dpdx(v.worldPos), dpdy(v.worldPos)));',
      'let sw_n = select(-sw_face, sw_face, dot(sw_face, P.cameraPosition - v.worldPos) >= 0.0);',
      'let sw_lit = sunlit(v.worldPos, sw_n);',
      'if (P.shadowTint.x >= 0.0) { sw_color = vec4f(sw_color.rgb * mix(P.shadowTint, vec3f(1.0), sw_lit), sw_color.a); } else { sw_color = vec4f(sw_color.rgb * mix(0.62, 1.0, sw_lit), sw_color.a); }',
      'let sw_sceneLight = P.ambient + P.sunColor * max(dot(sw_n, P.sunDir), 0.0) * sw_lit;',
      'let sw_shotLight = limitShotLight(boltLight(v.worldPos, sw_n), sw_sceneLight);',
      'sw_color = vec4f(sw_color.rgb + sw_shotLight * max(sw_color.rgb, vec3f(0.05)), sw_color.a);'
    ];
  return [
    'vec3 sw_face = normalize(cross(dFdx(sw_in_worldPos), dFdy(sw_in_worldPos)));',
    'vec3 sw_n = dot(sw_face, cameraPosition - sw_in_worldPos) >= 0.0 ? sw_face : -sw_face;',
    'float sw_lit = sunlit(sw_in_worldPos, sw_n);',
    'sw_color.rgb *= shadowTint.x >= 0.0 ? mix(shadowTint, vec3(1.0), sw_lit) : vec3(mix(0.62, 1.0, sw_lit));',
    'vec3 sw_sceneLight = ambient + sunColor * max(dot(sw_n, sunDir), 0.0) * sw_lit;',
    'sw_color.rgb += limitShotLight(boltLight(sw_in_worldPos, sw_n), sw_sceneLight) * max(sw_color.rgb, vec3(0.05));'
  ];
}

// The colour the pixel shader leaves, then what our renderer adds to every model (selection tint, fades, haze).
function finishPixel(compiled, wgsl) {
  const lines = [];
  const vec4 = wgsl ? 'vec4f' : 'vec4',
    U = wgsl ? 'D.' : '',
    worldPos = wgsl ? 'v.worldPos' : 'sw_in_worldPos',
    fragCoord = wgsl ? 'v.pos.xy' : 'gl_FragCoord.xy';
  const output = compiled.pixel.fixed ? 'current' : compiled.pixel.program.major === 1 ? 'r0' : 'oC0';
  // (the plane a ship is cut at as it comes through a portal: game/portalview.js)
  lines.push(wgsl ? 'if (cutAway(D.tint, v.worldPos)) { discard; }' : 'if (cutAway(tint, sw_in_worldPos)) discard;');
  lines.push(`${wgsl ? 'var' : 'vec4'} sw_color = clamp(${output}, ${vec4}(0.0), ${vec4}(1.0));`);
  if (compiled.alphaTest && compiled.alphaTest !== 8) {
    const operators = ['', 'false', '<', '==', '<=', '>', '!=', '>=', 'true'];
    const test = compiled.alphaTest === 1 ? 'false' : `round(sw_color.a * 255.0) ${operators[compiled.alphaTest]} ${compiled.alphaRef}.0`;
    lines.push(`if (!(${test})) { discard; }`);
  }
  lines.push(
    `if (${U}ghost > 0.5 && ${wgsl ? 'glMod' : 'mod'}(floor(${fragCoord}.x) + floor(${fragCoord}.y), 2.0) < 1.0) { discard; }`,
    `if (${U}dissolve > 0.0 && bayer4(${fragCoord}) < ${U}dissolve) { discard; }`
  );
  const tint = wgsl ? 'D.tint' : 'tint',
    instanceTint = wgsl ? 'v.tint' : 'sw_in_tint';
  const fade = `objectTint(${tint}).a * objectTint(${instanceTint}).a * ${U}opacity`;
  const { kind, source } = compiled.blend;
  if (kind === 'additive') {
    const strength = source === 5 ? ' * sw_color.a' : '';
    const rgb = `sw_color.rgb${strength} * ${fade} * ${U}glow * haze(${worldPos}) * layersClear(${worldPos})`;
    lines.push(wgsl ? `return vec4f(${rgb}, 1.0);` : `gl_FragColor = vec4(${rgb}, 1.0);`);
    return lines;
  }
  if (compiled.lit) lines.push(...sceneLightLines(wgsl));
  lines.push(
    `sw_color = ${vec4}(tinted(tinted(sw_color.rgb, ${tint}), ${instanceTint}), sw_color.a);`,
    `sw_color = ${vec4}(inHaze(sw_color.rgb, ${worldPos}, haze(${worldPos})), sw_color.a);`
  );
  // (custom blends take the shader's colour as it is; alpha blends fade by their alpha, opaque ones by ours)
  const alpha = kind === 'custom' ? 'sw_color.a' : kind === 'alpha' ? `sw_color.a * ${fade}` : fade;
  lines.push(wgsl ? `return vec4f(sw_color.rgb, ${alpha});` : `gl_FragColor = vec4(sw_color.rgb, ${alpha});`);
  return lines;
}

// The sky cube as our renderer has it (six faces side by side); a rough lookup (a level above 0) is blurred over
// neighbouring directions, the atlas having no smaller levels.
const SKY_GLSL = `
vec2 sw_skyAt(vec3 r) {
  vec3 a = abs(r), F, U;
  float i;
  if (a.x >= a.y && a.x >= a.z) { i = r.x > 0.0 ? 0.0 : 1.0; F = vec3(sign(r.x), 0.0, 0.0); U = vec3(0.0, 0.0, 1.0); }
  else if (a.y >= a.z) { i = r.y > 0.0 ? 2.0 : 3.0; F = vec3(0.0, sign(r.y), 0.0); U = vec3(0.0, 0.0, 1.0); }
  else { i = r.z > 0.0 ? 4.0 : 5.0; F = vec3(0.0, 0.0, sign(r.z)); U = vec3(0.0, 1.0, 0.0); }
  float d = max(dot(r, F), 1e-4);
  vec2 f = clamp(vec2(dot(r, cross(F, U)), dot(r, U)) / d * 0.5 + 0.5, 0.004, 0.996);
  return vec2((i + f.x) / 6.0, f.y);
}
vec4 sw_cube(sampler2D atlas, vec3 r, float level) {
  vec3 n = normalize(r);
  vec4 c = textureLod(atlas, sw_skyAt(n), 0.0);
  if (level <= 0.0) return c;
  vec3 u = normalize(cross(n, abs(n.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0))), w = cross(n, u);
  float spread = min(exp2(min(level, 7.0)) / 128.0, 1.0);
  c += textureLod(atlas, sw_skyAt(n + u * spread), 0.0) + textureLod(atlas, sw_skyAt(n - u * spread), 0.0);
  c += textureLod(atlas, sw_skyAt(n + w * spread), 0.0) + textureLod(atlas, sw_skyAt(n - w * spread), 0.0);
  return c / 5.0;
}
`;
const SKY_WGSL = `
fn sw_skyAt(r: vec3f) -> vec2f {
  let a = abs(r);
  var i = 0.0; var F = vec3f(0.0); var U = vec3f(0.0, 0.0, 1.0);
  if (a.x >= a.y && a.x >= a.z) { i = select(1.0, 0.0, r.x > 0.0); F = vec3f(sign(r.x), 0.0, 0.0); }
  else if (a.y >= a.z) { i = select(3.0, 2.0, r.y > 0.0); F = vec3f(0.0, sign(r.y), 0.0); }
  else { i = select(5.0, 4.0, r.z > 0.0); F = vec3f(0.0, 0.0, sign(r.z)); U = vec3f(0.0, 1.0, 0.0); }
  let d = max(dot(r, F), 1e-4);
  let f = clamp(vec2f(dot(r, cross(F, U)), dot(r, U)) / d * 0.5 + 0.5, vec2f(0.004), vec2f(0.996));
  return vec2f((i + f.x) / 6.0, f.y);
}
fn sw_cube(atlas: texture_2d<f32>, s: sampler, r: vec3f, level: f32) -> vec4f {
  let n = normalize(r);
  var c = textureSampleLevel(atlas, s, sw_skyAt(n), 0.0);
  if (level <= 0.0) { return c; }
  let u = normalize(cross(n, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(n.z) < 0.9)));
  let w = cross(n, u);
  let spread = min(exp2(min(level, 7.0)) / 128.0, 1.0);
  c += textureSampleLevel(atlas, s, sw_skyAt(n + u * spread), 0.0) + textureSampleLevel(atlas, s, sw_skyAt(n - u * spread), 0.0);
  c += textureSampleLevel(atlas, s, sw_skyAt(n + w * spread), 0.0) + textureSampleLevel(atlas, s, sw_skyAt(n - w * spread), 0.0);
  return c / 5.0;
}
`;

const SHARED_GLSL = `
// (alpha -3: a craft over a land map, by how much light there is where it is, game/craftshade.js; a mod's shader has one light scale)
vec4 objectTint(vec4 t) { return t.a < 0.0 && t.a > -4.0 ? (t.a < -2.5 ? vec4(vec3(0.5 * (t.r + t.g)), 1.0) : vec4(t.rgb, t.a + 2.0)) : vec4(1.0); }
bool cutAway(vec4 t, vec3 at) { return t.a < -4.0 && dot(at.xy, t.xy) < t.z; }
vec4 sw_fow(vec4 seen) { return vec4(vec3(mix(0.3, 1.0, seen.r)), 1.0); }
vec4 sw_target(vec4 c, vec3 turn) { float edge = turn.z > 0.5 ? c.w : 1.0; return vec4(turn.x > 0.5 ? edge - c.x : c.x, turn.y > 0.5 ? edge - c.y : c.y, c.zw); }
`;
const PIXEL_GLSL = `
uniform vec4 tint, lightScale;
uniform float opacity, glow, ghost, dissolve;
uniform vec3 fogTint;
uniform vec2 fogRange;
${DEPTHS_GLSL}
uniform highp sampler2DShadow shadowMap;
uniform mat4 shadowMatrix;
uniform float shadowOn, shadowTexel, shadowBias;
uniform vec3 shadowTint;
uniform vec3 sunDir, sunColor, ambient;
uniform vec4 boltAt[16], boltTint[16];
uniform float boltN;
${SHOT_LIGHT_GLSL}
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
vec3 tinted(vec3 c, vec4 t) { return t.a < 0.0 ? c : mix(c, t.rgb, t.a); }
float haze(vec3 at) { return fogRange.y > 0.0 ? clamp((fogRange.y - distance(cameraPosition, at)) / max(1.0, fogRange.y - fogRange.x), 0.0, 1.0) : 1.0; }
float sunlit(vec3 wp, vec3 n) {
  if (shadowOn < 0.5) return 1.0;
  vec3 p = (shadowMatrix * vec4(wp + n * 3.0, 1.0)).xyz;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float d = p.z - shadowBias, o = shadowTexel * 1.4;
  float s = texture(shadowMap, vec3(p.xy, d)) * 2.0;
  s += texture(shadowMap, vec3(p.xy + vec2(-o, -o), d));
  s += texture(shadowMap, vec3(p.xy + vec2(o, -o), d));
  s += texture(shadowMap, vec3(p.xy + vec2(-o, o), d));
  s += texture(shadowMap, vec3(p.xy + vec2(o, o), d));
  s /= 6.0;
  vec2 e = min(p.xy, 1.0 - p.xy);
  return mix(1.0, s, smoothstep(0.0, 0.06, min(e.x, e.y)));
}
vec3 boltLight(vec3 wp, vec3 n) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    if (float(i) >= boltN) break;
    vec3 bd = boltAt[i].xyz - wp;
    float bl = length(bd), br = bl / boltAt[i].w;
    if (br < 1.0) sum += boltTint[i].rgb * boltTint[i].a * (1.0 - br) * (1.0 - br) * (0.3 + 0.7 * max(dot(n, bd / max(bl, 0.001)), 0.0));
  }
  return min(sum, vec3(1.4));
}
${SKY_GLSL}
`;

const varyingDeclarations = (read, handed) =>
  [...read].map(name => (name === 'fog' ? 'varying float sw_in_fog;' : `varying vec4 sw_in_${name};`)).join('\n') +
  '\nvarying vec3 sw_in_worldPos;\nvarying vec4 sw_in_tint;\n' +
  Array.from({ length: handed }, (_, k) => `varying vec4 sw_in_pd${k};`).join('\n');

const relativeFunction = (name, array, count, wgsl, palette) => {
  const paletteLine = palette
    ? wgsl
      ? `  if (n >= ${palette.first} && n < ${palette.first + palette.count}) { return sw_palette(n - ${palette.first}); }\n`
      : `  if (n >= ${palette.first} && n < ${palette.first + palette.count}) return sw_palette(n - ${palette.first});\n`
    : '';
  return wgsl
    ? `fn ${name}(n: i32) -> vec4f {\n${paletteLine}  if (n < 0 || n >= ${count}) { return vec4f(0.0); }\n  return ${array}[n];\n}\n`
    : `vec4 ${name}(int n) {\n${paletteLine}  if (n < 0 || n >= ${count}) return vec4(0.0);\n  return ${array}[n];\n}\n`;
};

// The bone palette as the effect reads it: per bone `rowsPerBone` registers, rows of the bone's world matrix (ours:
// the object's world matrix times the bone's).
const paletteGlsl = palette => `
#ifdef INSTSKIN
uniform highp sampler2D boneTex;
mat4 boneAt(float b) { int x = int(b) * 4, y = gl_InstanceID; return mat4(texelFetch(boneTex, ivec2(x, y), 0), texelFetch(boneTex, ivec2(x + 1, y), 0), texelFetch(boneTex, ivec2(x + 2, y), 0), texelFetch(boneTex, ivec2(x + 3, y), 0)); }
#else
uniform mat4 boneMatrices[24];
mat4 boneAt(float b) { return boneMatrices[int(clamp(b, 0.0, 23.0))]; }
#endif
mat4 sw_worldBase;
vec4 sw_palette(int n) {
  int bone = n / ${palette.rowsPerBone}, row = n - bone * ${palette.rowsPerBone};
  mat4 m = sw_worldBase * boneAt(float(bone));
  return vec4(m[0][row], m[1][row], m[2][row], m[3][row]);
}
`;
const paletteWgsl = (palette, instanced) => `
fn boneAt(b: f32, inst: u32) -> mat4x4f { let at = arenaAt(D.boneBase + inst * 96u + u32(clamp(i32(b), 0, 23)) * 4u, 4u); return mat4x4f(arena[at], arena[at + 1u], arena[at + 2u], arena[at + 3u]); }
var<private> sw_worldBase: mat4x4f;
var<private> sw_boneInstance: u32;
fn sw_palette(n: i32) -> vec4f {
  let bone = n / ${palette.rowsPerBone};
  let row = n - bone * ${palette.rowsPerBone};
  let m = sw_worldBase * boneAt(f32(bone), sw_boneInstance);
  return vec4f(m[0][row], m[1][row], m[2][row], m[3][row]);
}
`;

// A particle as the quad the game hands its particle effects: at its centre (carried along by its system's frame when
// it has a slot), facing the camera, turned by its spin or stretched along its motion on screen, with a colour and one
// texture coordinate and no normal. The same layout as in the shader of particles.js, in world space for the effect to
// project.
const PARTICLE_GLSL = `
attribute vec4 center, particleTint, cell, dir;
attribute float slot;
uniform highp sampler2D sw_frames;
vec3 sw_particlePosition() {
  float c = cos(cell.w), s = sin(cell.w);
  vec2 corner = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * center.w;
  vec3 at = center.xyz;
  if (slot >= 0.0) {
    vec4 fa = texelFetch(sw_frames, ivec2(0, int(slot + 0.5)), 0), fb = texelFetch(sw_frames, ivec2(1, int(slot + 0.5)), 0);
    float cr = cos(fa.w), sr = sin(fa.w), co = cos(fb.x), so = sin(fb.x), cq = cos(fb.y), sq = sin(fb.y);
    float lx = at.x * co + at.z * so, rz = at.z * co - at.x * so;
    float ly = at.y * cq + rz * sq, lz = rz * cq - at.y * sq;
    at = vec3(fa.x + cr * lx - sr * ly, fa.y + sr * lx + cr * ly, fa.z + lz);
  }
  if (dir.w > 0.0) {
    vec3 v = mat3(viewMatrix) * dir.xyz;
    float sp = length(v.xy);
    if (sp > 0.0) {
      vec4 mv = viewMatrix * vec4(at, 1.0);
      vec4 c0 = projectionMatrix * mv, c1 = projectionMatrix * vec4(mv.xyz + normalize(v) * 100.0, 1.0);
      vec2 d = (c1.xy / c1.w - c0.xy / c0.w) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
      float dl = length(d);
      if (dl > 0.0) {
        vec2 u = d / dl, w = vec2(u.y, -u.x);
        float a = 0.5 * (position.x + position.y), b = 0.5 * (position.y - position.x);
        corner = (-a * w - b * (b > 0.0 ? 1.0 + dir.w * sp / max(sp, 1.0) : 1.0) * u) * center.w;
      }
    }
  }
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  return at + right * corner.x + up * corner.y;
}
vec2 sw_particleUv() { return (cell.xy + vec2(position.x * 0.5 + 0.5, 0.5 - position.y * 0.5)) * cell.z; }
`;
// (in main, in front of the effect: they stand in for the mesh attributes of the same names)
const PARTICLE_INPUTS_GLSL = `
  vec3 position = sw_particlePosition(), normal = vec3(0.0), tangent = vec3(0.0), binormal = vec3(0.0);
  vec2 uv = sw_particleUv();
  vec4 color = particleTint;`;
const PARTICLE_WGSL = `
@group(1) @binding(${MAX_TEXTURES * 2 + 1}) var sw_frames: texture_2d<f32>;
struct ParticleIn {
  @location(0) corner: vec3f, @location(1) center: vec4f, @location(2) tint: vec4f, @location(3) cell: vec4f,
  @location(4) slot: f32, @location(5) dir: vec4f,
}
struct VIn { position: vec3f, normal: vec3f, uv: vec2f, tangent: vec3f, binormal: vec3f, color: vec4f }
fn sw_particle(p: ParticleIn) -> VIn {
  let c = cos(p.cell.w); let s = sin(p.cell.w);
  var corner = vec2f(p.corner.x * c - p.corner.y * s, p.corner.x * s + p.corner.y * c) * p.center.w;
  var at = p.center.xyz;
  if (p.slot >= 0.0) {
    let row = clamp(i32(p.slot + 0.5), 0, i32(textureDimensions(sw_frames).y) - 1);
    let fa = textureLoad(sw_frames, vec2i(0, row), 0); let fb = textureLoad(sw_frames, vec2i(1, row), 0);
    let cr = cos(fa.w); let sr = sin(fa.w); let co = cos(fb.x); let so = sin(fb.x); let cq = cos(fb.y); let sq = sin(fb.y);
    let lx = at.x * co + at.z * so; let rz = at.z * co - at.x * so;
    let ly = at.y * cq + rz * sq; let lz = rz * cq - at.y * sq;
    at = vec3f(fa.x + cr * lx - sr * ly, fa.y + sr * lx + cr * ly, fa.z + lz);
  }
  if (p.dir.w > 0.0) {
    let v = (P.view * vec4f(p.dir.xyz, 0.0)).xyz;
    let sp = length(v.xy);
    if (sp > 0.0) {
      let mv = P.view * vec4f(at, 1.0);
      let c0 = P.proj * mv; let c1 = P.proj * vec4f(mv.xyz + normalize(v) * 100.0, 1.0);
      let d = (c1.xy / c1.w - c0.xy / c0.w) / vec2f(P.proj[0][0], P.proj[1][1]);
      let dl = length(d);
      if (dl > 0.0) {
        let u = d / dl; let w = vec2f(u.y, -u.x);
        let a = 0.5 * (p.corner.x + p.corner.y); let b = 0.5 * (p.corner.y - p.corner.x);
        let k = select(1.0, 1.0 + p.dir.w * sp / max(sp, 1.0), b > 0.0);
        corner = (-a * w - b * k * u) * p.center.w;
      }
    }
  }
  let right = vec3f(P.view[0][0], P.view[1][0], P.view[2][0]); let up = vec3f(P.view[0][1], P.view[1][1], P.view[2][1]);
  let uv = (p.cell.xy + vec2f(p.corner.x * 0.5 + 0.5, 0.5 - p.corner.y * 0.5)) * p.cell.z;
  return VIn(at + right * corner.x + up * corner.y, vec3f(0.0), uv, vec3f(0.0), vec3f(0.0), p.tint);
}
`;

function buildGlsl(compiled) {
  const both = translated(compiled, 'glsl');
  const vs = both.vertex,
    ps = both.pixel;
  const vertexCount = vs.count,
    pixelCount = ps.count;
  const handed = handedOn(compiled).length;
  const read = new Set(D3D9_VARYINGS.filter(name => ps.varyingsRead.has(name)));
  const textures = [...compiled.slots.values()].map(slot => `uniform sampler2D sw_tex${slot};`).join('\n');
  const palette = compiled.vertex.palette;
  const writeVarying = name => {
    if (name === 'fog') return 'sw_in_fog = clamp(oFog.x, 0.0, 1.0);';
    const register = name[0] === 'd' ? 'oD' + name[1] : 'oT' + name[1];
    return name[0] === 'd' && compiled.vertex.program && compiled.vertex.program.major < 3 ? `sw_in_${name} = clamp(${register}, 0.0, 1.0);` : `sw_in_${name} = ${register};`;
  };
  const vertexShader = `
${
  compiled.particles
    ? PARTICLE_GLSL
    : `attribute vec3 tangent;
attribute vec3 binormal;
#ifdef USE_VCOLOR
attribute vec4 color;
#endif`
}
#ifdef SKINNED
attribute vec4 skinIndex;
attribute vec4 skinWeight;
#endif
#ifdef USE_INSTANCING
attribute vec4 instanceTint;
#endif
uniform vec4 sw_vc[${vertexCount}];
uniform vec4 tint, lightScale;
uniform vec3 sunDir, fillDir, fillDir2;
uniform vec3 fogTint, ambient;
${DEPTHS_GLSL}
${textures}
${varyingDeclarations(read, handed)}
${HELPERS.glsl}
${SHARED_GLSL}
${palette ? paletteGlsl(palette) : ''}
${vs.translation.relativeConstants ? relativeFunction('sw_vcr', 'sw_vc', vertexCount, false, palette) : ''}
void main() {${compiled.particles ? PARTICLE_INPUTS_GLSL : ''}
  mat4 sw_world = modelMatrix;
  vec4 sw_instanceTint = vec4(0.0);
#ifdef USE_INSTANCING
  sw_world = modelMatrix * instanceMatrix;
  sw_instanceTint = instanceTint;
#endif
#ifdef USE_VCOLOR
  vec4 sw_vertexColor = color;
  bool sw_hasVertexColor = true;
#else
  vec4 sw_vertexColor = vec4(1.0);
  bool sw_hasVertexColor = false;
#endif
#ifdef SKINNED
  vec4 sw_normal = vec4(normal, skinIndex.x), sw_blendIndex = skinIndex, sw_blendWeight = skinWeight;
#else
  vec4 sw_normal = vec4(normal, 1.0), sw_blendIndex = vec4(0.0), sw_blendWeight = vec4(1.0, 0.0, 0.0, 0.0);
#endif
  ${palette ? 'sw_worldBase = sw_world;' : ''}
  float sw_deep = shadeShare((sw_world * vec4(position, 1.0)).xyz);
  vec4 sw_lightScale = objectTint(tint) * objectTint(sw_instanceTint) * lightScale;
  ${vs.perDraw.lines.join('\n  ')}
  ${vs.program ? vs.program.lines.join('\n  ') : ''}
  vec4 oPos = vec4(0.0), oD0 = vec4(0.0), oD1 = vec4(0.0), oFog = vec4(1.0), oPts = vec4(0.0);
  vec4 oT0 = vec4(0.0), oT1 = vec4(0.0), oT2 = vec4(0.0), oT3 = vec4(0.0), oT4 = vec4(0.0), oT5 = vec4(0.0), oT6 = vec4(0.0), oT7 = vec4(0.0);
  ${locals(vs.translation, false).join('\n  ')}
  ${vs.translation.lines.join('\n  ')}
  gl_Position = oPos;
  ${[...read].map(writeVarying).join('\n  ')}
  ${handOnLines(compiled, false).join('\n  ')}
  sw_in_worldPos = (sw_world * vec4(position, 1.0)).xyz;
  sw_in_tint = sw_instanceTint;
}`;
  const fragmentShader = `
uniform vec4 sw_pc[${pixelCount}];
${textures}
${varyingDeclarations(read, handed)}
${HELPERS.glsl}
${SHARED_GLSL}
${PIXEL_GLSL}
${ps.translation.relativeConstants ? relativeFunction('sw_pcr', 'sw_pc', pixelCount, false, null) : ''}
void main() {
  vec4 sw_lightScale = objectTint(tint) * objectTint(sw_in_tint) * lightScale;
  ${ps.perDraw.lines.join('\n  ')}
  ${ps.program ? ps.program.lines.join('\n  ') : ''}
  vec4 oC0 = vec4(0.0);
  ${locals(ps.translation, false).join('\n  ')}
  ${ps.translation.lines.join('\n  ')}
  ${finishPixel(compiled, false).join('\n  ')}
}`;
  return { vertexShader, fragmentShader, vertexCount, pixelCount };
}

// WGSL: the same around our WebGPU renderer's pass and draw blocks (the model program's).

const INVERSE_WGSL = `
fn sw_inverse(m: mat4x4f) -> mat4x4f {
  let a00 = m[0][0]; let a01 = m[0][1]; let a02 = m[0][2]; let a03 = m[0][3];
  let a10 = m[1][0]; let a11 = m[1][1]; let a12 = m[1][2]; let a13 = m[1][3];
  let a20 = m[2][0]; let a21 = m[2][1]; let a22 = m[2][2]; let a23 = m[2][3];
  let a30 = m[3][0]; let a31 = m[3][1]; let a32 = m[3][2]; let a33 = m[3][3];
  let b00 = a00 * a11 - a01 * a10; let b01 = a00 * a12 - a02 * a10; let b02 = a00 * a13 - a03 * a10;
  let b03 = a01 * a12 - a02 * a11; let b04 = a01 * a13 - a03 * a11; let b05 = a02 * a13 - a03 * a12;
  let b06 = a20 * a31 - a21 * a30; let b07 = a20 * a32 - a22 * a30; let b08 = a20 * a33 - a23 * a30;
  let b09 = a21 * a32 - a22 * a31; let b10 = a21 * a33 - a23 * a31; let b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  let k = 1.0 / det;
  return mat4x4f(
    vec4f(a11 * b11 - a12 * b10 + a13 * b09, a02 * b10 - a01 * b11 - a03 * b09, a31 * b05 - a32 * b04 + a33 * b03, a22 * b04 - a21 * b05 - a23 * b03) * k,
    vec4f(a12 * b08 - a10 * b11 - a13 * b07, a00 * b11 - a02 * b08 + a03 * b07, a32 * b02 - a30 * b05 - a33 * b01, a20 * b05 - a22 * b02 + a23 * b01) * k,
    vec4f(a10 * b10 - a11 * b08 + a13 * b06, a01 * b08 - a00 * b10 - a03 * b06, a30 * b04 - a31 * b02 + a33 * b00, a21 * b02 - a20 * b04 - a23 * b00) * k,
    vec4f(a11 * b07 - a10 * b09 - a12 * b06, a00 * b09 - a01 * b07 + a02 * b06, a31 * b01 - a30 * b03 - a32 * b00, a20 * b03 - a21 * b01 + a22 * b00) * k);
}
`;
const SUPPORT_WGSL = `
fn objectTint(t: vec4f) -> vec4f { return select(vec4f(1.0), select(vec4f(t.rgb, t.a + 2.0), vec4f(vec3f(0.5 * (t.r + t.g)), 1.0), t.a < -2.5), t.a < 0.0 && t.a > -4.0); }
fn cutAway(t: vec4f, at: vec3f) -> bool { return t.a < -4.0 && dot(at.xy, t.xy) < t.z; }
fn sw_fow(seen: vec4f) -> vec4f { return vec4f(vec3f(mix(0.3, 1.0, seen.r)), 1.0); }
fn sw_target(c: vec4f, turn: vec3f) -> vec4f { let edge = select(1.0, c.w, turn.z > 0.5); return vec4f(select(c.x, edge - c.x, turn.x > 0.5), select(c.y, edge - c.y, turn.y > 0.5), c.zw); }
fn tinted(c: vec3f, t: vec4f) -> vec3f { return select(mix(c, t.rgb, t.a), c, t.a < 0.0); }
fn haze(at: vec3f) -> f32 { return select(1.0, clamp((P.fogRange.y - distance(P.cameraPosition, at)) / max(1.0, P.fogRange.y - P.fogRange.x), 0.0, 1.0), P.fogRange.y > 0.0); }
fn bayer2(a0: vec2f) -> f32 { let a = floor(a0); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
fn bayer4(a: vec2f) -> f32 { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
fn sunlit(wp: vec3f, n: vec3f) -> f32 {
  if (P.shadowOn < 0.5) { return 1.0; }
  let p = (P.shadowMatrix * vec4f(wp + n * 3.0, 1.0)).xyz;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) { return 1.0; }
  let d = p.z - P.shadowBias; let o = P.shadowTexel * 1.4;
  var s = textureSampleCompareLevel(shadowMap, shadowS, p.xy, d) * 2.0;
  s += textureSampleCompareLevel(shadowMap, shadowS, p.xy + vec2f(-o, -o), d);
  s += textureSampleCompareLevel(shadowMap, shadowS, p.xy + vec2f(o, -o), d);
  s += textureSampleCompareLevel(shadowMap, shadowS, p.xy + vec2f(-o, o), d);
  s += textureSampleCompareLevel(shadowMap, shadowS, p.xy + vec2f(o, o), d);
  s /= 6.0;
  let e = min(p.xy, 1.0 - p.xy);
  return mix(1.0, s, smoothstep(0.0, 0.06, min(e.x, e.y)));
}
${SHOT_LIGHT_WGSL}
fn boltLight(wp: vec3f, n: vec3f) -> vec3f {
  var sum = vec3f(0.0);
  for (var bi = 0; bi < 16; bi++) {
    if (f32(bi) >= P.boltN) { break; }
    let bd = P.boltAt[bi].xyz - wp;
    let bl = length(bd);
    let br = bl / P.boltAt[bi].w;
    if (br < 1.0) { sum += P.boltTint[bi].rgb * P.boltTint[bi].a * (1.0 - br) * (1.0 - br) * (0.3 + 0.7 * max(dot(n, bd / max(bl, 0.001)), 0.0)); }
  }
  return min(sum, vec3f(1.4));
}
${SKY_WGSL}
@group(3) @binding(0) var<storage, read> arena: array<vec4f>;
fn arenaAt(at: u32, n: u32) -> u32 { return min(at, arrayLength(&arena) - n); }
`;

function buildWgsl(compiled, instanced, vertexColor) {
  compiled.wgslTranslation ||= translated(compiled, 'wgsl');
  const vs = compiled.wgslTranslation.vertex,
    ps = compiled.wgslTranslation.pixel;
  const palette = compiled.vertex.palette;
  // The block's arrays hold just the registers the shaders read: the same counts as the material's sw_vc and sw_pc.
  const { vertexCount, pixelCount } = compiled.glsl;
  const handed = handedOn(compiled).length;
  const read = D3D9_VARYINGS.filter(name => ps.varyingsRead.has(name));
  let location = 0;
  const outputs = [
    ...read.map(name => `@location(${location++}) ${name}: ${name === 'fog' ? 'f32' : 'vec4f'},`),
    `@location(${location++}) worldPos: vec3f,`,
    `@location(${location++}) tint: vec4f,`,
    ...Array.from({ length: handed }, (_, k) => `@location(${location++}) pd${k}: vec4f,`)
  ];
  if (location > 16) throw new Error('more than 16 values between the shaders');
  const writeVarying = name => {
    if (name === 'fog') return 'o.fog = clamp(oFog.x, 0.0, 1.0);';
    const register = name[0] === 'd' ? 'oD' + name[1] : 'oT' + name[1];
    return name[0] === 'd' && compiled.vertex.program && compiled.vertex.program.major < 3 ? `o.${name} = clamp(${register}, vec4f(0.0), vec4f(1.0));` : `o.${name} = ${register};`;
  };
  const textures = Array.from({ length: MAX_TEXTURES }, (_, slot) => `@group(1) @binding(${slot * 2}) var sw_tex${slot}: texture_2d<f32>;\n@group(1) @binding(${slot * 2 + 1}) var sw_smp${slot}: sampler;`).join('\n');
  return `diagnostic(off, derivative_uniformity);
${PASS_WGSL}
${MODEL_DRAW_WGSL}
struct Block { vc: array<vec4f, ${vertexCount}>, pc: array<vec4f, ${pixelCount}>, lightScale: vec4f, lightDir: array<vec4f, 3> }
@group(1) @binding(${MAX_TEXTURES * 2}) var<uniform> B: Block;
${textures}
${HELPERS.wgsl}
${INVERSE_WGSL}
${SUPPORT_WGSL}
${palette ? paletteWgsl(palette, instanced) : ''}
${vs.translation.relativeConstants ? relativeFunction('sw_vcr', 'B.vc', vertexCount, true, palette) : ''}
${ps.translation.relativeConstants ? relativeFunction('sw_pcr', 'B.pc', pixelCount, true, null) : ''}
${
  compiled.particles
    ? PARTICLE_WGSL
    : `struct VIn {
  @location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f,
  @location(3) tangent: vec3f, @location(4) binormal: vec3f,
  ${vertexColor ? '@location(5) color: vec4f,' : ''}
  ${palette ? '@location(6) skinIndex: vec4f, @location(7) skinWeight: vec4f,' : ''}
  @builtin(instance_index) ii: u32,
}`
}
struct VOut {
  @builtin(position) pos: vec4f,
  ${outputs.join('\n  ')}
}
@vertex fn vs(${compiled.particles ? 'p: ParticleIn' : 'i: VIn'}) -> VOut {
  ${compiled.particles ? 'let i = sw_particle(p);' : ''}
  var o: VOut;
  var sw_world = D.model;
  var sw_instanceTint = vec4f(0.0);
  ${
    instanced
      ? `let ib = arenaAt(D.instBase + i.ii * 4u, 4u);
  sw_world = D.model * mat4x4f(arena[ib], arena[ib + 1u], arena[ib + 2u], arena[ib + 3u]);
  sw_instanceTint = arena[arenaAt(D.tintBase + i.ii, 1u)];`
      : ''
  }
  let sw_vertexColor = ${vertexColor ? 'i.color' : 'vec4f(1.0)'};
  let sw_hasVertexColor = ${vertexColor};
  let sw_normal = ${palette ? 'vec4f(i.normal, i.skinIndex.x)' : 'vec4f(i.normal, 1.0)'};
  let sw_blendIndex = ${palette ? 'i.skinIndex' : 'vec4f(0.0)'};
  let sw_blendWeight = ${palette ? 'i.skinWeight' : 'vec4f(1.0, 0.0, 0.0, 0.0)'};
  ${palette ? `sw_worldBase = sw_world;\n  sw_boneInstance = ${instanced ? 'i.ii' : '0u'};` : ''}
  let sw_deep = shadeShare((sw_world * vec4f(i.position, 1.0)).xyz);
  let sw_lightScale = objectTint(D.tint) * objectTint(sw_instanceTint) * B.lightScale;
  ${vs.perDraw.lines.join('\n  ')}
  ${vs.program ? vs.program.lines.join('\n  ') : ''}
  var oPos = vec4f(0.0); var oD0 = vec4f(0.0); var oD1 = vec4f(0.0); var oFog = vec4f(1.0); var oPts = vec4f(0.0);
  var oT0 = vec4f(0.0); var oT1 = vec4f(0.0); var oT2 = vec4f(0.0); var oT3 = vec4f(0.0); var oT4 = vec4f(0.0); var oT5 = vec4f(0.0); var oT6 = vec4f(0.0); var oT7 = vec4f(0.0);
  ${locals(vs.translation, true).join('\n  ')}
  ${vs.translation.lines.join('\n  ')}
  o.pos = glDepth(oPos);
  ${read.map(writeVarying).join('\n  ')}
  ${handOnLines(compiled, true).join('\n  ')}
  o.worldPos = (sw_world * vec4f(i.position, 1.0)).xyz;
  o.tint = sw_instanceTint;
  return o;
}
@fragment fn fs(v: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let sw_lightScale = objectTint(D.tint) * objectTint(v.tint) * B.lightScale;
  ${ps.perDraw.lines.join('\n  ')}
  ${ps.program ? ps.program.lines.join('\n  ') : ''}
  var oC0 = vec4f(0.0);
  ${locals(ps.translation, true).join('\n  ')}
  ${ps.translation.lines.join('\n  ')}
  ${finishPixel(compiled, true).join('\n  ')}
}`;
}

// The WGSL of an effect as uniforms its materials share (sent once to a renderer in a worker).
function wgslUniforms(compiled, vertexColor) {
  let entry = compiled.wgsl.get(vertexColor);
  if (!entry) {
    const plain = { value: buildWgsl(compiled, false, vertexColor) };
    // (particles have instances of their own: one way to draw them)
    entry = { plain, instanced: compiled.particles ? plain : { value: buildWgsl(compiled, true, vertexColor) } };
    compiled.wgsl.set(vertexColor, entry);
  }
  return entry;
}

// --- a material's state: its constant tables and textures as uniforms, kept current each frame

// Held weakly: a state lives as long as the uniforms of its material (every clone of a unit's material makes one), so
// the materials of finished battles and dead units are not kept, nor refreshed every frame for the rest of the session.
const liveStates = new Set();

// Brings every translated material's constants and scene textures up to date: once a frame, before drawing.
export function refreshModEffects() {
  for (const ref of liveStates) {
    const state = ref.deref();
    if (state) state.refresh();
    else liveStates.delete(ref);
  }
}

// The uniforms a material drawn with `compiled` adds to ours. sources: { white(), black(), load(name), sky(), fow(),
// clouds() } (the last three the scene's current textures); the reflection and refraction images are the material's
// own (params.reflection / params.refraction, see SCENE_TARGETS).
export function effectUniforms(compiled, params, teamColor, vertexColor, lighting, clock, sources) {
  const tables = constantTables(compiled, params, teamColor, lighting, clock);
  const wgsl = wgslUniforms(compiled, vertexColor);
  const uniforms = {
    sw_vc: { value: tables.vertex.subarray(0, compiled.glsl.vertexCount * 4) },
    sw_pc: { value: tables.pixel.subarray(0, compiled.glsl.pixelCount * 4) },
    sw_wgsl: wgsl.plain,
    sw_wgslInstanced: wgsl.instanced
  };
  const slotKeys = new Map([...compiled.slots].map(([key, slot]) => [slot, key]));
  const scene = [];
  for (let slot = 0; slot < MAX_TEXTURES; slot++) {
    const key = slotKeys.get(slot);
    const plan = key && (key.startsWith('vertex') ? compiled.vertex : compiled.pixel);
    const sampler = plan ? plan.samplers.get(+key.replace(/^\D+/, '')) : null;
    const uniform = { value: null };
    const stage = plan === compiled.pixel && sampler ? params[STAGE_TEXTURES]?.[+key.replace(/^\D+/, '')] : null;
    if (stage) uniform.value = stage;
    else if (sampler?.semantic === 'SKY_CUBE_TEXTURE') scene.push([uniform, sources.sky]);
    else if (sampler?.semantic === 'FOW_TEXTURE') scene.push([uniform, sources.fow]);
    else if (sampler?.semantic === 'CLOUD_TEXTURE') scene.push([uniform, () => sources.clouds() || sources.white()]);
    else if (SCENE_TARGETS.has(sampler?.semantic)) uniform.value = params[sampler.semantic.toLowerCase()] || sources.black();
    else if (sampler?.cube) uniform.value = sources.black();
    else if (sampler && params[sampler.texture]?.isTexture) uniform.value = params[sampler.texture];
    else if (sampler && typeof params[sampler.texture] === 'string' && params[sampler.texture]) uniform.value = sources.load(params[sampler.texture]);
    // (a shader reads black from a texture the material leaves out; without a shader the stage is drawn as if white)
    else uniform.value = sampler && plan.program ? sources.black() : sources.white();
    uniforms['sw_tex' + slot] = uniform;
  }
  const state = {
    refresh() {
      tables.refresh();
      for (const [uniform, current] of scene) uniform.value = current();
    },
    toneFill(share) {
      tables.fillTone = share;
      tables.signature = NaN;
    }
  };
  state.refresh();
  // (not enumerable, so a cloned material's uniforms don't carry it)
  Object.defineProperty(uniforms.sw_vc, 'state', { value: state });
  liveStates.add(new WeakRef(state));
  return uniforms;
}
