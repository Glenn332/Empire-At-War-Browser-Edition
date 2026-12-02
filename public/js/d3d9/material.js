// Materials drawn with a mod's own compiled effect: one the original game does not have, or a copy of an original one
// that takes material values the original does not or needs a newer shader model (see ownShader). Its shaders are
// translated and run as they are, with the constants the game supplies them (lights, matrices, the material's
// values), rather than our look-alike of the original shader of that name.
import { fetchBinary, fetchBaseFile } from '../vfs.js';
import { decodeShader, fourcc } from './shadercode.js';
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
import { HELPERS, translateShader } from './translate.js';
import { MAX_REGISTERS, MAX_TEXTURES } from './limits.js';
import { PASS_WGSL, MODEL_DRAW_WGSL } from '../gpu/programs.js';

const LOD = { FIXEDFUNCTION: 0, DX8: 1, DX8ATI: 2, DX9: 3 };

// Constants the shader works out per draw from the object and camera (no CPU table).
const MATRICES = new Set([
  'WORLD', 'VIEW', 'PROJECTION', 'WORLDVIEW', 'WORLDVIEWPROJECTION', 'VIEWPROJECTION', 'WORLDINVERSE', 'VIEWINVERSE',
  'WORLDVIEWINVERSE', 'WORLDINVERSETRANSPOSE'
]);
const PER_DRAW_VECTORS = /^(EYE_POSITION|EYE_OBJ_POSITION|LIGHT_SCALE|DIR_LIGHT_OBJ_VEC_[0-2])$/;
const PIXEL_PER_DRAW = new Set(['EYE_POSITION', 'LIGHT_SCALE', 'VIEW', 'VIEWINVERSE']);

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

// A promise of the compiled effect for `shader` (as a material names it, "MeshBumpColorize.fx") at shader detail
// `detail`, or of null when the game's own shader (or our look-alike of it) draws it.
// ?nomodshaders: every material drawn by our own programs, as before mods' shaders were translated
const translationOff = typeof location !== 'undefined' && /[?&]nomodshaders(&|=|$)/.test(location.search);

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
// The compiled effect if it is already loaded: undefined while it loads, null for none.
export function modEffectNow(shader, detail) {
  if (translationOff) return null;
  const entry = effects.get(shader.toLowerCase() + '|' + detail);
  return entry && entry.ready ? entry.value : undefined;
}

async function compileEffect(shader, detail) {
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
  const original = await fetchBaseFile(path).catch(() => null);
  if (original && (sameBytes(bytes, original) || !ownShader(bytes, original, detail))) return null;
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

// The effect in `bytes` translated for drawing at shader detail `detail`, or null when its technique there is not one
// it can run (fixed function, several passes). Throws for what it cannot translate.
export function compileEffectBytes(bytes, shader, detail) {
  const effect = readEffect(bytes);
  const technique = pickTechnique(effect, detail);
  if (!technique || technique.passes.length !== 1) return null;
  return compilePass(effect, technique.passes[0], shader);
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
  // (fixed-function passes stay with our own drawing)
  if (!vertexTokens || !pixelTokens || vertexTokens.length < 2 || pixelTokens.length < 2) return null;
  const vertexProgram = decodeShader(vertexTokens),
    pixelProgram = decodeShader(pixelTokens);
  if (vertexProgram.stage !== 'vertex' || pixelProgram.stage !== 'pixel') return null;
  const vertex = stagePlan(effect, vertexProgram, 'vertex'),
    pixel = stagePlan(effect, pixelProgram, 'pixel');
  const name = shader.toLowerCase();
  const compiled = {
    id: nextEffectId++,
    shader,
    effect,
    blend: /additive|nebula|meshshield/.test(name) ? 'additive' : /alpha|tree\.fx|grass/.test(name) ? 'alpha' : 'opaque',
    vertex,
    pixel,
    alphaTest: states.get(RenderState.alphaTestEnable) ? (states.get(RenderState.alphaFunc) ?? 8) : 0,
    alphaRef: states.get(RenderState.alphaRef) ?? 0,
    sourceBlendAlpha: states.get(RenderState.srcBlend) === 5,
    glsl: null,
    wgsl: new Map(), // vertex colour -> { plain, instanced }: the WGSL source as uniforms its materials share
    wgslTranslation: null,
    slots: null
  };
  compiled.glsl = buildGlsl(compiled);
  return compiled;
}

// What one shader reads: its constant registers by where their values come from, its samplers, its constant program.
function stagePlan(effect, program, stage) {
  const table = program.comments.get(fourcc('CTAB'));
  const constants = table ? readConstantTable(table).constants : [];
  const plan = { program, stage, cpu: [], perDraw: new Map(), samplers: new Map(), constantProgram: null, constantProgramInputs: [], samplersUsed: null };
  for (const constant of constants) {
    const parameter = parameterByName(effect, constant.name);
    const semantic = (parameter?.semantic || '').toUpperCase();
    if (constant.set === RegisterSet.sampler) {
      for (let k = 0; k < Math.max(1, constant.count); k++)
        plan.samplers.set(constant.index + k, samplerBinding(effect, parameter, constant));
      continue;
    }
    if (constant.set !== RegisterSet.float4) continue;
    if (MATRICES.has(semantic) || PER_DRAW_VECTORS.test(semantic)) {
      if (stage === 'pixel' && !PIXEL_PER_DRAW.has(semantic)) throw new Error(constant.name + ' (' + semantic + ') in a pixel shader');
      for (let k = 0; k < constant.count; k++) plan.perDraw.set(constant.index + k, { semantic, constant, offset: k });
      continue;
    }
    if (semantic === 'SKINMATRIXARRAY') throw new Error('skinned effects are drawn as before');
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
        if (MATRICES.has(semantic) || PER_DRAW_VECTORS.test(semantic) || semantic === 'SKINMATRIXARRAY')
          throw new Error('a constant program reading ' + semantic);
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

// --- per-frame values the game supplies

const frameState = { signature: NaN, sphAll: new Float32Array(48), sphFill: new Float32Array(48), lights: null, ambient: [0, 0, 0] };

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

// The scene's lights as the game's effects take them. Our lighting holds the colours doubled (what our own shaders
// expect); the effects get the map's values.
function refreshFrame(lighting) {
  const values = [lighting.sunDir, lighting.sunColor, lighting.sunSpecular, lighting.fillDir, lighting.fillColor, lighting.fillDir2, lighting.fillColor2, lighting.ambient];
  let signature = 0;
  for (const v of values) signature = signature * 31 + (v.value.x ?? v.value.r) * 7 + (v.value.y ?? v.value.g) * 13 + (v.value.z ?? v.value.b) * 17;
  signature += lighting.fogRange.value.x * 3 + lighting.fogRange.value.y * 5 + lighting.fowSide.value;
  if (signature === frameState.signature) return false;
  frameState.signature = signature;
  const direction = v => {
    const length = Math.hypot(v.x, v.y, v.z) || 1;
    return [v.x / length, v.y / length, v.z / length];
  };
  const half = c => [c.r / 2, c.g / 2, c.b / 2];
  frameState.lights = [
    { direction: direction(lighting.sunDir.value), color: half(lighting.sunColor.value), specular: [lighting.sunSpecular.value.r, lighting.sunSpecular.value.g, lighting.sunSpecular.value.b] },
    { direction: direction(lighting.fillDir.value), color: half(lighting.fillColor.value), specular: [0, 0, 0] },
    { direction: direction(lighting.fillDir2.value), color: half(lighting.fillColor2.value), specular: [0, 0, 0] }
  ];
  frameState.ambient = half(lighting.ambient.value);
  sphMatrices(frameState.lights, frameState.ambient, frameState.sphAll);
  sphMatrices(frameState.lights.slice(1), frameState.ambient, frameState.sphFill);
  frameState.fog = lighting.fogRange.value.y > 0 ? [lighting.fogRange.value.x, lighting.fogRange.value.y] : null;
  frameState.fowSide = lighting.fowSide.value;
  return true;
}

// The value of a constant the game sets each frame, row-major, or null for a semantic it does not set this way.
function frameValue(semantic, clock) {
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
    case 'FOW_TEX_U': return frameState.fowSide > 0 ? [1 / frameState.fowSide, 0, 0, 0] : null;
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

// The CPU side of one material: its register tables, refreshed when the scene's lights change.
export function constantTables(compiled, params, teamColor, lighting, clock) {
  const tables = { vertex: new Float32Array(MAX_REGISTERS * 4), pixel: new Float32Array(MAX_REGISTERS * 4), signature: NaN };
  const stages = [compiled.vertex, compiled.pixel].map(plan => ({
    plan,
    table: tables[plan.stage],
    inputs: plan.constantProgram ? new Float32Array(Math.max(4, plan.constantProgram.inputComponents)) : null,
    usesTime: [...plan.cpu, ...plan.constantProgramInputs].some(entry => entry.semantic === 'TIME')
  }));
  const fill = (entries, table) => {
    for (const { constant, parameter, semantic } of entries) {
      const value = (semantic && frameValue(semantic, clock.value)) || materialValue(parameter, constant, params, teamColor);
      packConstant(shapeOf(parameter, constant), value, constant, table);
    }
  };
  tables.refresh = () => {
    const changed = refreshFrame(lighting);
    if (!changed && tables.signature === frameState.signature && !stages.some(s => s.usesTime)) return;
    tables.signature = frameState.signature;
    for (const stage of stages) {
      fill(stage.plan.cpu, stage.table);
      if (stage.plan.constantProgram) {
        fill(stage.plan.constantProgramInputs, stage.inputs);
        runConstantProgram(stage.plan.constantProgram, stage.inputs, stage.table);
      }
    }
  };
  return tables;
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

// Declarations of the per-draw registers a shader reads: "vec4 sw_k12 = ...;" lines, and the expression map.
function perDrawRegisters(plan, wgsl) {
  const lines = [],
    names = new Map(),
    matrices = new Map();
  const vec4 = wgsl ? 'vec4f' : 'vec4';
  const matrixName = semantic => {
    if (!matrices.has(semantic)) {
      const name = 'sw_m_' + semantic.toLowerCase();
      matrices.set(semantic, name);
      lines.push(wgsl ? `let ${name} = ${MATRIX_WGSL[semantic]};` : `mat4 ${name} = ${MATRIX_GLSL[semantic]};`);
    }
    return matrices.get(semantic);
  };
  const camera = wgsl ? 'P.cameraPosition' : 'cameraPosition';
  const inverseWorld = wgsl ? 'sw_inverse(sw_world)' : 'inverse(sw_world)';
  for (const [register, { semantic, constant, offset }] of plan.perDraw) {
    let expression;
    if (MATRICES.has(semantic)) {
      const m = matrixName(semantic);
      // a register per column of the shader's (row-vector) matrix, which is a row of ours; or per row (row_major)
      expression =
        constant.class === ParameterShape.matrixRows ? `${m}[${offset}]` : `${vec4}(${m}[0][${offset}], ${m}[1][${offset}], ${m}[2][${offset}], ${m}[3][${offset}])`;
    } else if (semantic === 'EYE_POSITION') expression = `${vec4}(${camera}, 1.0)`;
    else if (semantic === 'EYE_OBJ_POSITION') expression = `(${inverseWorld} * ${vec4}(${camera}, 1.0))`;
    else if (semantic === 'LIGHT_SCALE') expression = 'sw_lightScale';
    else {
      const light = LIGHT_DIRECTIONS[+semantic.slice(-1)];
      const direction = wgsl ? `P.${light}` : light;
      expression = `${vec4}(normalize((${inverseWorld} * ${vec4}(${direction}, 0.0)).xyz), 0.0)`;
    }
    if (offset > 0 && !MATRICES.has(semantic)) expression = `${vec4}(0.0)`;
    const name = 'sw_k' + register;
    names.set(register, name);
    lines.push(wgsl ? `let ${name} = ${expression};` : `vec4 ${name} = ${expression};`);
  }
  return { lines, names };
}

// --- the programs

const VARYINGS = ['d0', 'd1', 't0', 't1', 't2', 't3', 't4', 't5', 't6', 't7'];

function vertexInputGlsl(usage, index) {
  switch (usage) {
    case 0: return 'vec4(position, 1.0)';
    case 3: return 'vec4(normal, 1.0)';
    case 5: return index === 0 ? 'vec4(uv, 0.0, 1.0)' : 'vec4(0.0, 0.0, 0.0, 1.0)';
    case 6: return 'vec4(tangent, 1.0)';
    case 7: return 'vec4(binormal, 1.0)';
    case 10: return 'sw_vertexColor';
    default: throw new Error('vertex input of usage ' + usage);
  }
}
function vertexInputWgsl(usage, index) {
  switch (usage) {
    case 0: return 'vec4f(i.position, 1.0)';
    case 3: return 'vec4f(i.normal, 1.0)';
    case 5: return index === 0 ? 'vec4f(i.uv, 0.0, 1.0)' : 'vec4f(0.0, 0.0, 0.0, 1.0)';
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

const SKY_DIRECTION = `
  vec3 a = abs(r), F, U;
  float i;
  if (a.x >= a.y && a.x >= a.z) { i = r.x > 0.0 ? 0.0 : 1.0; F = vec3(sign(r.x), 0.0, 0.0); U = vec3(0.0, 0.0, 1.0); }
  else if (a.y >= a.z) { i = r.y > 0.0 ? 2.0 : 3.0; F = vec3(0.0, sign(r.y), 0.0); U = vec3(0.0, 0.0, 1.0); }
  else { i = r.z > 0.0 ? 4.0 : 5.0; F = vec3(0.0, 0.0, sign(r.z)); U = vec3(0.0, 1.0, 0.0); }
  float d = max(dot(r, F), 1e-4);
  vec2 f = clamp(vec2(dot(r, cross(F, U)), dot(r, U)) / d * 0.5 + 0.5, 0.004, 0.996);
  vec2 at = vec2((i + f.x) / 6.0, f.y);`;

function sampleGlsl(slot, coordinates, mode, extra, kind) {
  const texture = 'sw_tex' + slot;
  if (kind === 'cube') return `sw_cube(${texture}, (${coordinates}).xyz)`;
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
  if (kind === 'cube') return `sw_cube(${texture}, ${sampler}, (${coordinates}).xyz)`;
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

function translationOptions(plan, language, perDraw, slotOf) {
  const wgsl = language === 'wgsl';
  return {
    language,
    constant: n => perDraw.names.get(n) || null,
    constantArray: wgsl ? (plan.stage === 'vertex' ? 'B.vc' : 'B.pc') : plan.stage === 'vertex' ? 'sw_vc' : 'sw_pc',
    relativeConstant: plan.stage === 'vertex' ? 'sw_vcr' : 'sw_pcr',
    vertexInput: wgsl ? vertexInputWgsl : vertexInputGlsl,
    varying: name => (wgsl ? 'v.' : 'sw_in_') + name,
    frontFacing: wgsl ? 'front' : 'gl_FrontFacing',
    fragmentPosition: wgsl ? 'vec4f(v.pos.xy - 0.5, 0.0, 0.0)' : 'vec4(gl_FragCoord.xy - 0.5, 0.0, 0.0)',
    sample: (sampler, coordinates, mode, extra, kind) => {
      const slot = slotOf(plan.stage + sampler);
      return wgsl ? sampleWgsl(slot, coordinates, mode, extra, kind, plan.stage) : sampleGlsl(slot, coordinates, mode, extra, kind);
    }
  };
}

// Both shaders in one language. The first time also learns which samplers they use, for the texture slots.
function translated(compiled, language) {
  if (!compiled.slots) {
    for (const plan of [compiled.vertex, compiled.pixel])
      plan.samplersUsed = translateShader(plan.program, translationOptions(plan, language, perDrawRegisters(plan, false), () => 0)).samplers;
    compiled.slots = textureSlots(compiled);
  }
  const result = {};
  for (const plan of [compiled.vertex, compiled.pixel]) {
    const perDraw = perDrawRegisters(plan, language === 'wgsl');
    result[plan.stage] = { perDraw, translation: translateShader(plan.program, translationOptions(plan, language, perDraw, key => compiled.slots.get(key))) };
  }
  if (result.pixel.translation.writesDepth) throw new Error('a pixel shader writing depth');
  return result;
}

const registerCount = translation => Math.max(1, translation.relativeConstants ? MAX_REGISTERS : translation.highestConstant + 1);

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

// The colour the pixel shader leaves, then what our renderer adds to every model (selection tint, fades, haze).
function finishPixel(compiled, wgsl) {
  const lines = [];
  const vec4 = wgsl ? 'vec4f' : 'vec4',
    U = wgsl ? 'D.' : '',
    fogTint = wgsl ? 'P.fogTint' : 'fogTint',
    worldPos = wgsl ? 'v.worldPos' : 'sw_in_worldPos',
    fragCoord = wgsl ? 'v.pos.xy' : 'gl_FragCoord.xy';
  const output = compiled.pixel.program.major === 1 ? 'r0' : 'oC0';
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
  if (compiled.blend === 'additive') {
    const strength = compiled.sourceBlendAlpha ? ' * sw_color.a' : '';
    const rgb = `sw_color.rgb${strength} * objectTint(${tint}).a * objectTint(${instanceTint}).a * ${U}opacity * ${U}glow * haze(${worldPos})`;
    lines.push(wgsl ? `return vec4f(${rgb}, 1.0);` : `gl_FragColor = vec4(${rgb}, 1.0);`);
  } else {
    lines.push(
      `sw_color = ${vec4}(tinted(tinted(sw_color.rgb, ${tint}), ${instanceTint}), sw_color.a);`,
      `sw_color = ${vec4}(mix(${fogTint}, sw_color.rgb, haze(${worldPos})), sw_color.a);`
    );
    const alpha =
      compiled.blend === 'alpha' ? `sw_color.a * ${U}opacity` : `${U}opacity * objectTint(${tint}).a * objectTint(${instanceTint}).a`;
    lines.push(wgsl ? `return vec4f(sw_color.rgb, ${alpha});` : `gl_FragColor = vec4(sw_color.rgb, ${alpha});`);
  }
  return lines;
}

const SHARED_GLSL = `
vec4 objectTint(vec4 t) { return t.a < 0.0 ? vec4(t.rgb, t.a + 2.0) : vec4(1.0); }
`;
const PIXEL_GLSL = `
uniform vec4 tint;
uniform float opacity, glow, ghost, dissolve;
uniform vec3 fogTint;
uniform vec2 fogRange;
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
vec3 tinted(vec3 c, vec4 t) { return t.a < 0.0 ? c : mix(c, t.rgb, t.a); }
float haze(vec3 at) { return fogRange.y > 0.0 ? clamp((fogRange.y - distance(cameraPosition, at)) / max(1.0, fogRange.y - fogRange.x), 0.0, 1.0) : 1.0; }
vec4 sw_cube(sampler2D atlas, vec3 r) {${SKY_DIRECTION}
  return textureLod(atlas, at, 0.0);
}
`;

const varyingDeclarations = () =>
  VARYINGS.map(name => `varying vec4 sw_in_${name};`).join('\n') + '\nvarying float sw_in_fog;\nvarying vec3 sw_in_worldPos;\nvarying vec4 sw_in_tint;\n';

const relativeFunction = (name, array, count, wgsl) =>
  wgsl
    ? `fn ${name}(n: i32) -> vec4f { if (n < 0 || n >= ${MAX_REGISTERS}) { return vec4f(0.0); } return ${array}[n]; }\n`
    : `vec4 ${name}(int n) { if (n < 0 || n >= ${count}) return vec4(0.0); return ${array}[n]; }\n`;

function buildGlsl(compiled) {
  const both = translated(compiled, 'glsl');
  const vs = both.vertex,
    ps = both.pixel;
  const vertexCount = registerCount(vs.translation),
    pixelCount = registerCount(ps.translation);
  const textures = [...compiled.slots.values()].map(slot => `uniform sampler2D sw_tex${slot};`).join('\n');
  const vertexShader = `
attribute vec3 tangent;
attribute vec3 binormal;
#ifdef USE_VCOLOR
attribute vec4 color;
#endif
#ifdef USE_INSTANCING
attribute vec4 instanceTint;
#endif
uniform vec4 sw_vc[${vertexCount}];
uniform vec4 tint;
uniform vec3 sunDir, fillDir, fillDir2;
${textures}
${varyingDeclarations()}
${HELPERS.glsl}
${SHARED_GLSL}
${vs.translation.relativeConstants ? relativeFunction('sw_vcr', 'sw_vc', vertexCount, false) : ''}
void main() {
  mat4 sw_world = modelMatrix;
  vec4 sw_instanceTint = vec4(0.0);
#ifdef USE_INSTANCING
  sw_world = modelMatrix * instanceMatrix;
  sw_instanceTint = instanceTint;
#endif
#ifdef USE_VCOLOR
  vec4 sw_vertexColor = color;
#else
  vec4 sw_vertexColor = vec4(1.0);
#endif
  vec4 sw_lightScale = objectTint(tint) * objectTint(sw_instanceTint);
  ${vs.perDraw.lines.join('\n  ')}
  vec4 oPos = vec4(0.0), oD0 = vec4(0.0), oD1 = vec4(0.0), oFog = vec4(1.0), oPts = vec4(0.0);
  vec4 oT0 = vec4(0.0), oT1 = vec4(0.0), oT2 = vec4(0.0), oT3 = vec4(0.0), oT4 = vec4(0.0), oT5 = vec4(0.0), oT6 = vec4(0.0), oT7 = vec4(0.0);
  ${locals(vs.translation, false).join('\n  ')}
  ${vs.translation.lines.join('\n  ')}
  gl_Position = oPos;
  ${compiled.vertex.program.major < 3 ? 'sw_in_d0 = clamp(oD0, 0.0, 1.0);\n  sw_in_d1 = clamp(oD1, 0.0, 1.0);' : 'sw_in_d0 = oD0;\n  sw_in_d1 = oD1;'}
  ${[0, 1, 2, 3, 4, 5, 6, 7].map(n => `sw_in_t${n} = oT${n};`).join(' ')}
  sw_in_fog = clamp(oFog.x, 0.0, 1.0);
  sw_in_worldPos = (sw_world * vec4(position, 1.0)).xyz;
  sw_in_tint = sw_instanceTint;
}`;
  const fragmentShader = `
uniform vec4 sw_pc[${pixelCount}];
${textures}
${varyingDeclarations()}
${HELPERS.glsl}
${SHARED_GLSL}
${PIXEL_GLSL}
${ps.translation.relativeConstants ? relativeFunction('sw_pcr', 'sw_pc', pixelCount, false) : ''}
void main() {
  vec4 sw_lightScale = objectTint(tint) * objectTint(sw_in_tint);
  ${ps.perDraw.lines.join('\n  ')}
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
fn objectTint(t: vec4f) -> vec4f { return select(vec4f(1.0), vec4f(t.rgb, t.a + 2.0), t.a < 0.0); }
fn tinted(c: vec3f, t: vec4f) -> vec3f { return select(mix(c, t.rgb, t.a), c, t.a < 0.0); }
fn haze(at: vec3f) -> f32 { return select(1.0, clamp((P.fogRange.y - distance(P.cameraPosition, at)) / max(1.0, P.fogRange.y - P.fogRange.x), 0.0, 1.0), P.fogRange.y > 0.0); }
fn bayer2(a0: vec2f) -> f32 { let a = floor(a0); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
fn bayer4(a: vec2f) -> f32 { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
fn sw_cube(atlas: texture_2d<f32>, s: sampler, r: vec3f) -> vec4f {
  let a = abs(r);
  var i = 0.0; var F = vec3f(0.0); var U = vec3f(0.0, 0.0, 1.0);
  if (a.x >= a.y && a.x >= a.z) { i = select(1.0, 0.0, r.x > 0.0); F = vec3f(sign(r.x), 0.0, 0.0); }
  else if (a.y >= a.z) { i = select(3.0, 2.0, r.y > 0.0); F = vec3f(0.0, sign(r.y), 0.0); }
  else { i = select(5.0, 4.0, r.z > 0.0); F = vec3f(0.0, 0.0, sign(r.z)); U = vec3f(0.0, 1.0, 0.0); }
  let d = max(dot(r, F), 1e-4);
  let f = clamp(vec2f(dot(r, cross(F, U)), dot(r, U)) / d * 0.5 + 0.5, vec2f(0.004), vec2f(0.996));
  return textureSampleLevel(atlas, s, vec2f((i + f.x) / 6.0, f.y), 0.0);
}
@group(3) @binding(0) var<storage, read> arena: array<vec4f>;
fn arenaAt(at: u32, n: u32) -> u32 { return min(at, arrayLength(&arena) - n); }
`;

function buildWgsl(compiled, instanced, vertexColor) {
  compiled.wgslTranslation ||= translated(compiled, 'wgsl');
  const vs = compiled.wgslTranslation.vertex,
    ps = compiled.wgslTranslation.pixel;
    const textures = Array.from({ length: MAX_TEXTURES }, (_, slot) => `@group(1) @binding(${slot * 2}) var sw_tex${slot}: texture_2d<f32>;\n@group(1) @binding(${slot * 2 + 1}) var sw_smp${slot}: sampler;`).join('\n');
    return `diagnostic(off, derivative_uniformity);
${PASS_WGSL}
${MODEL_DRAW_WGSL}
struct Block { vc: array<vec4f, ${MAX_REGISTERS}>, pc: array<vec4f, ${MAX_REGISTERS}> }
@group(1) @binding(${MAX_TEXTURES * 2}) var<uniform> B: Block;
${textures}
${HELPERS.wgsl}
${INVERSE_WGSL}
${SUPPORT_WGSL}
${vs.translation.relativeConstants ? relativeFunction('sw_vcr', 'B.vc', MAX_REGISTERS, true) : ''}
${ps.translation.relativeConstants ? relativeFunction('sw_pcr', 'B.pc', MAX_REGISTERS, true) : ''}
struct VIn {
  @location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f,
  @location(3) tangent: vec3f, @location(4) binormal: vec3f,
  ${vertexColor ? '@location(5) color: vec4f,' : ''}
  @builtin(instance_index) ii: u32,
}
struct VOut {
  @builtin(position) pos: vec4f,
  ${VARYINGS.map((name, k) => `@location(${k}) ${name}: vec4f,`).join(' ')}
  @location(10) fog: f32, @location(11) worldPos: vec3f, @location(12) tint: vec4f,
}
@vertex fn vs(i: VIn) -> VOut {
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
  let sw_lightScale = objectTint(D.tint) * objectTint(sw_instanceTint);
  ${vs.perDraw.lines.join('\n  ')}
  var oPos = vec4f(0.0); var oD0 = vec4f(0.0); var oD1 = vec4f(0.0); var oFog = vec4f(1.0); var oPts = vec4f(0.0);
  var oT0 = vec4f(0.0); var oT1 = vec4f(0.0); var oT2 = vec4f(0.0); var oT3 = vec4f(0.0); var oT4 = vec4f(0.0); var oT5 = vec4f(0.0); var oT6 = vec4f(0.0); var oT7 = vec4f(0.0);
  ${locals(vs.translation, true).join('\n  ')}
  ${vs.translation.lines.join('\n  ')}
  var o: VOut;
  o.pos = glDepth(oPos);
  ${compiled.vertex.program.major < 3 ? 'o.d0 = clamp(oD0, vec4f(0.0), vec4f(1.0)); o.d1 = clamp(oD1, vec4f(0.0), vec4f(1.0));' : 'o.d0 = oD0; o.d1 = oD1;'}
  ${[0, 1, 2, 3, 4, 5, 6, 7].map(n => `o.t${n} = oT${n};`).join(' ')}
  o.fog = clamp(oFog.x, 0.0, 1.0);
  o.worldPos = (sw_world * vec4f(i.position, 1.0)).xyz;
  o.tint = sw_instanceTint;
  return o;
}
@fragment fn fs(v: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let sw_lightScale = objectTint(D.tint) * objectTint(v.tint);
  ${ps.perDraw.lines.join('\n  ')}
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
    entry = { plain: { value: buildWgsl(compiled, false, vertexColor) }, instanced: { value: buildWgsl(compiled, true, vertexColor) } };
    compiled.wgsl.set(vertexColor, entry);
  }
  return entry;
}

// --- a material's state: its constant tables and textures as uniforms, kept current each frame

const liveStates = new Set();

// Brings every translated material's constants and scene textures up to date: once a frame, before drawing.
export function refreshModEffects() {
  for (const state of liveStates) state.refresh();
}

// The uniforms a material drawn with `compiled` adds to ours. sources: { white(), black(), load(name), sky(), fow() }
// (the last two the scene's current textures).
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
    if (sampler?.semantic === 'SKY_CUBE_TEXTURE') scene.push([uniform, sources.sky]);
    else if (sampler?.semantic === 'FOW_TEXTURE') scene.push([uniform, sources.fow]);
    else if (sampler?.cube) uniform.value = sources.black();
    else if (sampler && typeof params[sampler.texture] === 'string' && params[sampler.texture]) uniform.value = sources.load(params[sampler.texture]);
    else uniform.value = sources.white();
    uniforms['sw_tex' + slot] = uniform;
  }
  const state = {
    refresh() {
      tables.refresh();
      for (const [uniform, current] of scene) uniform.value = current();
    }
  };
  state.refresh();
  liveStates.add(state);
  return uniforms;
}
