// Direct3D 9 compiled shader code written out as GLSL (WebGL 2) or WGSL (WebGPU), with the D3D9 arithmetic the effects were
// written against (0 times anything is 0, scalar results from the last swizzled component, pixel shader 1.x value ranges).
//
// translateShader returns the body of the shader's main function and what it uses; the caller (material.js) puts
// the declarations, the constant registers the game supplies, the inputs and the outputs around it.
import { Op, RegisterType, SourceModifier, profileOf } from './shadercode.js';

const XYZW = 'xyzw';
const SEMANTICS = ['POSITION', 'BLENDWEIGHT', 'BLENDINDICES', 'NORMAL', 'PSIZE', 'TEXCOORD', 'TANGENT', 'BINORMAL', 'TESSFACTOR', 'POSITIONT', 'COLOR', 'FOG', 'DEPTH', 'SAMPLE'];
export const semanticName = usage => SEMANTICS[usage] || 'UNKNOWN';

const floatBits = new DataView(new ArrayBuffer(4));
const floatOf = word => (floatBits.setUint32(0, word >>> 0, true), floatBits.getFloat32(0, true));

export const LANGUAGES = {
  glsl: {
    vec4: 'vec4',
    vec3: 'vec3',
    scalar: 'float',
    integer: 'int',
    integer4: 'ivec4',
    declare: (name, expression) => `vec4 ${name} = ${expression};`,
    literal(value) {
      if (Number.isNaN(value)) return '(0.0 / 0.0)';
      if (!Number.isFinite(value)) return value > 0 ? '(1.0 / 0.0)' : '(-1.0 / 0.0)';
      const text = String(Math.fround(value));
      return /[.e]/.test(text) ? text : text + '.0';
    },
    writeMasked: (target, mask, source) => [`${target}.${mask} = ${source}.${mask};`],
    derivativeX: 'dFdx',
    derivativeY: 'dFdy',
    discard: 'discard;',
    anyLess: (vector, size) => `any(lessThan(${vector}, ${size === 3 ? 'vec3(0.0)' : 'vec4(0.0)'}))`,
    loopHead: (counter, count) => `for (int ${counter} = 0; ${counter} < int(${count}); ++${counter}) {`,
    toInteger4: expression => `ivec4(${expression})`,
    select: (condition, whenTrue, whenFalse) => `((${condition}) ? (${whenTrue}) : (${whenFalse}))`
  },
  wgsl: {
    vec4: 'vec4f',
    vec3: 'vec3f',
    scalar: 'f32',
    integer: 'i32',
    integer4: 'vec4i',
    declare: (name, expression) => `let ${name}: vec4f = ${expression};`,
    literal(value) {
      if (Number.isNaN(value)) return 'bitcast<f32>(0x7fc00000u)';
      if (!Number.isFinite(value)) return value > 0 ? 'bitcast<f32>(0x7f800000u)' : 'bitcast<f32>(0xff800000u)';
      const text = String(Math.fround(value));
      return /[.e]/.test(text) ? text : text + '.0';
    },
    writeMasked: (target, mask, source) => [...mask].map(c => `${target}.${c} = ${source}.${c};`),
    derivativeX: 'dpdx',
    derivativeY: 'dpdy',
    discard: 'discard;',
    anyLess: (vector, size) => `any(${vector} < ${size === 3 ? 'vec3f(0.0)' : 'vec4f(0.0)'})`,
    loopHead: (counter, count) => `for (var ${counter}: i32 = 0; ${counter} < i32(${count}); ${counter}++) {`,
    toInteger4: expression => `vec4i(${expression})`,
    select: (condition, whenTrue, whenFalse) => `select(${whenFalse}, ${whenTrue}, ${condition})`
  }
};

// The helper functions the translated code calls, per language.
export const HELPERS = {
  glsl: `
vec4 sw_mul(vec4 a, vec4 b) { return mix(a * b, vec4(0.0), bvec4(vec4(equal(a, vec4(0.0))) + vec4(equal(b, vec4(0.0))))); }
float sw_dp2(vec4 a, vec4 b) { vec4 m = sw_mul(a, b); return m.x + m.y; }
float sw_dp3(vec4 a, vec4 b) { vec4 m = sw_mul(a, b); return m.x + m.y + m.z; }
float sw_dp4(vec4 a, vec4 b) { vec4 m = sw_mul(a, b); return m.x + m.y + m.z + m.w; }
float sw_rcp(float x) { return 1.0 / x; }
float sw_rsq(float x) { return inversesqrt(abs(x)); }
float sw_log(float x) { return log2(abs(x)); }
float sw_pow(float a, float b) { return pow(abs(a), b); }
vec4 sw_cmp(vec4 a, vec4 b, vec4 c) { return mix(c, b, greaterThanEqual(a, vec4(0.0))); }
vec4 sw_cnd(vec4 a, vec4 b, vec4 c) { return mix(c, b, greaterThan(a, vec4(0.5))); }
vec4 sw_slt(vec4 a, vec4 b) { return vec4(lessThan(a, b)); }
vec4 sw_sge(vec4 a, vec4 b) { return vec4(greaterThanEqual(a, b)); }
vec4 sw_sat(vec4 a) { return clamp(a, 0.0, 1.0); }
vec4 sw_lit(vec4 s) {
  float y = max(s.x, 0.0), z = 0.0;
  if (s.x > 0.0 && s.y > 0.0) z = pow(s.y, clamp(s.w, -128.0, 128.0));
  return vec4(1.0, y, z, 1.0);
}
vec4 sw_expp(float x) { float f = floor(x); return vec4(exp2(f), x - f, exp2(x), 1.0); }
vec4 sw_logp(float x) { float a = abs(x), l = log2(a), e = floor(l); return vec4(e, a * exp2(-e), l, 1.0); }
vec4 sw_nrm(vec4 a) { return a * sw_rsq(sw_dp3(a, a)); }
`,
  wgsl: `
fn sw_mul(a: vec4f, b: vec4f) -> vec4f { return select(a * b, vec4f(0.0), (a == vec4f(0.0)) | (b == vec4f(0.0))); }
fn sw_dp2(a: vec4f, b: vec4f) -> f32 { let m = sw_mul(a, b); return m.x + m.y; }
fn sw_dp3(a: vec4f, b: vec4f) -> f32 { let m = sw_mul(a, b); return m.x + m.y + m.z; }
fn sw_dp4(a: vec4f, b: vec4f) -> f32 { let m = sw_mul(a, b); return m.x + m.y + m.z + m.w; }
fn sw_rcp(x: f32) -> f32 { return 1.0 / x; }
fn sw_rsq(x: f32) -> f32 { return inverseSqrt(abs(x)); }
fn sw_log(x: f32) -> f32 { return log2(abs(x)); }
fn sw_pow(a: f32, b: f32) -> f32 { return pow(abs(a), b); }
fn sw_cmp(a: vec4f, b: vec4f, c: vec4f) -> vec4f { return select(c, b, a >= vec4f(0.0)); }
fn sw_cnd(a: vec4f, b: vec4f, c: vec4f) -> vec4f { return select(c, b, a > vec4f(0.5)); }
fn sw_slt(a: vec4f, b: vec4f) -> vec4f { return select(vec4f(0.0), vec4f(1.0), a < b); }
fn sw_sge(a: vec4f, b: vec4f) -> vec4f { return select(vec4f(0.0), vec4f(1.0), a >= b); }
fn sw_sat(a: vec4f) -> vec4f { return clamp(a, vec4f(0.0), vec4f(1.0)); }
fn sw_lit(s: vec4f) -> vec4f {
  let y = max(s.x, 0.0);
  var z = 0.0;
  if (s.x > 0.0 && s.y > 0.0) { z = pow(s.y, clamp(s.w, -128.0, 128.0)); }
  return vec4f(1.0, y, z, 1.0);
}
fn sw_expp(x: f32) -> vec4f { let f = floor(x); return vec4f(exp2(f), x - f, exp2(x), 1.0); }
fn sw_logp(x: f32) -> vec4f { let a = abs(x); let l = log2(a); let e = floor(l); return vec4f(e, a * exp2(-e), l, 1.0); }
fn sw_nrm(a: vec4f) -> vec4f { return a * sw_rsq(sw_dp3(a, a)); }
`
};

const SHIFT = ['', '2.0', '4.0', '8.0', '', '', '', '', '', '', '', '', '', '0.125', '0.25', '0.5'];

// options:
//   language       'glsl' | 'wgsl'
//   constant(n)    an expression for float constant register n the caller supplies itself, or null (then c[n])
//   changed(n, c)  one that is read in place of c[n], or null (then c[n] as it is)
//   constantArray  the name of the float register array (default 'sw_c')
//   relativeConstant  the name of a function (index) -> vec4 for relative reads (default 'sw_cr')
//   vertexInput(usage, usageIndex)  a vec4 expression for a vertex shader input
//   varying(name)  the expression for an interpolated value: 'd0', 'd1', 't0'..'t7', 'fog'
//   sample(sampler, coordinates, mode, extra)  a vec4 expression sampling sampler n; mode: 'normal' | 'bias' |
//                  'lod' | 'grad' | 'project', coordinates a vec4 expression
//   samplerKind(n) '2d' | 'cube' | 'volume' for pixel shader 1.x samplers (shader model 2+ declares its own)
//   frontFacing    an expression that is true on front faces (vFace)
//   fragmentPosition  a vec4 expression of the window position (vPos)
export function translateShader(program, options) {
  const language = LANGUAGES[options.language];
  const { vec4, scalar } = language;
  const vertex = program.stage === 'vertex',
    pixel1 = !vertex && program.major === 1,
    pixel14 = pixel1 && program.minor >= 4,
    profile = profileOf(program);
  const constantArray = options.constantArray || 'sw_c',
    relativeConstant = options.relativeConstant || 'sw_cr';
  const fail = message => {
    throw new Error(profile + ': ' + message);
  };
  const literals = new Map(),
    integerLiterals = new Map(),
    boolLiterals = new Map(),
    vertexInputs = new Map(),
    samplerKinds = new Map(),
    linked = new Map();
  const result = {
    profile,
    stage: program.stage,
    lines: [],
    temps: new Set(),
    textureRegisters: new Set(),
    samplers: new Map(), // sampler index -> kind
    constantsRead: new Set(),
    highestConstant: -1,
    relativeConstants: false,
    usesAddress: false,
    usesLoop: false,
    usesPad: false,
    writesDepth: false,
    outputs: new Set(), // oPos oD0 oD1 oT0..7 oFog oPts / oC0
    loopCounters: [],
    vertexInputs
  };

  for (const instruction of program.instructions) {
    const destination = instruction.destination;
    if (instruction.op === Op.def) literals.set(destination.register.index, Array.from(instruction.literal, floatOf));
    else if (instruction.op === Op.defi) integerLiterals.set(destination.register.index, Array.from(instruction.literal, word => word | 0));
    else if (instruction.op === Op.defb) boolLiterals.set(destination.register.index, instruction.literal[0] !== 0);
    else if (instruction.op === Op.dcl) {
      const register = destination.register;
      if (register.type === RegisterType.sampler)
        samplerKinds.set(register.index, instruction.textureType === 3 ? 'cube' : instruction.textureType === 4 ? 'volume' : '2d');
      else if (vertex && register.type === RegisterType.input) vertexInputs.set(register.index, [instruction.usage, instruction.usageIndex]);
      else if (program.major >= 3 && (register.type === RegisterType.textureOut || register.type === RegisterType.input))
        linked.set(register.index, [instruction.usage, instruction.usageIndex]);
    }
  }

  const vector = values => `${vec4}(${values.map(language.literal).join(', ')})`;
  const constant = n => {
    const supplied = options.constant ? options.constant(n) : null;
    let expression;
    if (literals.has(n)) expression = vector(literals.get(n));
    else if (supplied) expression = supplied;
    else {
      result.constantsRead.add(n);
      result.highestConstant = Math.max(result.highestConstant, n);
      expression = `${constantArray}[${n}]`;
      expression = options.changed?.(n, expression) || expression;
    }
    return pixel1 ? `clamp(${expression}, ${vec4}(-1.0), ${vec4}(1.0))` : expression;
  };
  const relativeIndex = relative => {
    if (relative.register.type === RegisterType.loop) return 'aL';
    result.usesAddress = true;
    return `a0.${XYZW[relative.component]}`;
  };
  const slot = (register, output) => {
    const declaration = linked.get(register);
    if (!declaration) fail((output ? 'o' : 'v') + register + ' has no declaration');
    const [usage, index] = declaration,
      name = semanticName(usage);
    if (name === 'TEXCOORD' && index < 8) return output ? 'oT' + index : options.varying('t' + index);
    if (name === 'COLOR' && index < 2) return output ? 'oD' + index : options.varying('d' + index);
    if (name === 'POSITION' && output && index === 0) return 'oPos';
    if (name === 'FOG' && index === 0) return output ? 'oFog' : `${vec4}(${options.varying('fog')})`;
    if (name === 'PSIZE' && output) return 'oPts';
    return fail('semantic ' + name + index + ' has no place on the interface');
  };
  const value = (register, relative, step = 0) => {
    const n = register.index + step;
    switch (register.type) {
      case RegisterType.temp:
        result.temps.add(n);
        return 'r' + n;
      case RegisterType.input:
        if (vertex) {
          const input = vertexInputs.get(n);
          if (!input) fail('v' + n + ' is read but not declared');
          return options.vertexInput(input[0], input[1]);
        }
        if (pixel1) return `clamp(${options.varying('d' + n)}, ${vec4}(0.0), ${vec4}(1.0))`;
        if (program.major >= 3) return slot(n, false);
        return options.varying('d' + n);
      case RegisterType.constant:
        if (relative) {
          result.relativeConstants = true;
          return `${relativeConstant}(${relativeIndex(relative)} + ${n})`;
        }
        return constant(n);
      case RegisterType.address:
        if (vertex) {
          result.usesAddress = true;
          return `${vec4}(a0)`;
        }
        if (pixel1 && !pixel14) {
          result.textureRegisters.add(n);
          return 't' + n;
        }
        return options.varying('t' + n);
      case RegisterType.constantInt:
        if (!integerLiterals.has(n)) fail('integer constant i' + n + ' is not defined in the shader');
        return `${vec4}(${integerLiterals.get(n).map(v => language.literal(v)).join(', ')})`;
      case RegisterType.constantBool:
        if (!boolLiterals.has(n)) fail('bool constant b' + n + ' is not defined in the shader');
        return `${vec4}(${boolLiterals.get(n) ? '1.0' : '0.0'})`;
      case RegisterType.loop:
        result.usesLoop = true;
        return `${vec4}(${scalar}(aL))`;
      case RegisterType.misc:
        if (n === 0) return options.fragmentPosition;
        return `${vec4}(${language.select(options.frontFacing, '1.0', '-1.0')})`;
      default:
        return fail('cannot read register type ' + register.type);
    }
  };
  const source = (operand, step = 0) => {
    let x = value(operand.register, operand.relative, step);
    if (operand.swizzle !== 0xe4) {
      x = `(${x}).`;
      for (let c = 0; c < 4; c++) x += XYZW[(operand.swizzle >> (2 * c)) & 3];
    }
    switch (operand.modifier) {
      case SourceModifier.none:
      case SourceModifier.divideZ:
      case SourceModifier.divideW:
        return x;
      case SourceModifier.negate: return `(-${x})`;
      case SourceModifier.bias: return `(${x} - ${vec4}(0.5))`;
      case SourceModifier.biasNegate: return `(${vec4}(0.5) - ${x})`;
      case SourceModifier.sign: return `(2.0 * ${x} - ${vec4}(1.0))`;
      case SourceModifier.signNegate: return `(${vec4}(1.0) - 2.0 * ${x})`;
      case SourceModifier.complement: return `(${vec4}(1.0) - ${x})`;
      case SourceModifier.times2: return `(2.0 * ${x})`;
      case SourceModifier.times2Negate: return `(-2.0 * ${x})`;
      case SourceModifier.abs: return `abs(${x})`;
      case SourceModifier.absNegate: return `(-abs(${x}))`;
      case SourceModifier.not: return `(${vec4}(1.0) - ${x})`;
      default: return x;
    }
  };
  const scalarOf = operand => `(${source(operand)}).w`;
  const splat = expression => `${vec4}(${expression})`;
  const coordinates = operand => {
    const c = source(operand);
    if (operand.modifier === SourceModifier.divideZ) return `${vec4}((${c}).xy / (${c}).z, (${c}).zw)`;
    if (operand.modifier === SourceModifier.divideW) return `${vec4}((${c}).xy / (${c}).w, (${c}).zw)`;
    return c;
  };
  const kindOf = sampler => samplerKinds.get(sampler) || (options.samplerKind ? options.samplerKind(sampler) : '2d');
  const sample = (sampler, coords, mode = 'normal', extra = '') => {
    if (sampler > 15) fail('sampler out of range');
    const kind = kindOf(sampler);
    if (kind === 'volume') fail('volume textures are not supported');
    result.samplers.set(sampler, kind);
    return options.sample(sampler, coords, mode, extra, kind);
  };
  const texcoord = n => options.varying('t' + n);

  const destinationName = destination => {
    const n = destination.register.index;
    switch (destination.register.type) {
      case RegisterType.temp:
        result.temps.add(n);
        return 'r' + n;
      case RegisterType.address:
        if (vertex) {
          result.usesAddress = true;
          return 'a0';
        }
        result.textureRegisters.add(n);
        return 't' + n;
      case RegisterType.rasterOut:
        return n === 0 ? 'oPos' : n === 1 ? 'oFog' : 'oPts';
      case RegisterType.attributeOut:
        return 'oD' + n;
      case RegisterType.textureOut:
        return program.major >= 3 ? slot(n, true) : 'oT' + n;
      case RegisterType.colorOut:
        if (n !== 0) fail('oC' + n + ' (multiple render targets)');
        return 'oC0';
      case RegisterType.depthOut:
        result.writesDepth = true;
        return 'oDepth';
      default:
        return fail('cannot write register type ' + destination.register.type);
    }
  };
  let nextName = 0;
  const assign = (destination, expression) => {
    const name = 'sw_v' + nextName++;
    let e = expression;
    if (destination.shift) e = `(${e}) * ${SHIFT[destination.shift & 0xf]}`;
    if (destination.saturate) e = `sw_sat(${e})`;
    const target = destinationName(destination);
    if (target.startsWith('o')) result.outputs.add(target);
    const mask = [...XYZW].filter((_, c) => destination.mask & (1 << c)).join('');
    const write = [];
    if (target === 'a0') {
      const rounding = program.major < 2 ? 'floor' : 'round';
      write.push(...language.writeMasked('a0', mask, language.toInteger4(`${rounding}(${name})`)));
    } else if (target === 'oDepth') write.push(`oDepth = ${name}.x;`);
    else if (destination.mask === 0xf) write.push(`${target} = ${name};`);
    else write.push(...language.writeMasked(target, mask, name));
    return { compute: [language.declare(name, e)], write };
  };
  const statement = text => ({ compute: [], write: [text] });
  const compare = (controls, a, b) => {
    const operators = ['', '>', '==', '>=', '<', '!=', '<='];
    if (controls < 1 || controls > 6) fail('comparison');
    return `(${a}).x ${operators[controls]} (${b}).x`;
  };
  let padCount = 0;
  const loopStack = [];

  const emit = instruction => {
    const s = instruction.sources,
      d = instruction.destination;
    const need = count => {
      if (s.length < count || !d) fail('cannot translate instruction ' + instruction.op);
    };
    switch (instruction.op) {
      case Op.nop:
      case Op.phase:
      case Op.dcl:
      case Op.def:
      case Op.defi:
      case Op.defb:
        return { compute: [], write: [] };
      case Op.mov:
      case Op.mova:
        need(1);
        return assign(d, source(s[0]));
      case Op.add: need(2); return assign(d, `${source(s[0])} + ${source(s[1])}`);
      case Op.sub: need(2); return assign(d, `${source(s[0])} - ${source(s[1])}`);
      case Op.mul: need(2); return assign(d, `sw_mul(${source(s[0])}, ${source(s[1])})`);
      case Op.mad: need(3); return assign(d, `sw_mul(${source(s[0])}, ${source(s[1])}) + ${source(s[2])}`);
      case Op.lrp: need(3); return assign(d, `sw_mul(${source(s[0])}, ${source(s[1])} - ${source(s[2])}) + ${source(s[2])}`);
      case Op.dp3: need(2); return assign(d, splat(`sw_dp3(${source(s[0])}, ${source(s[1])})`));
      case Op.dp4: need(2); return assign(d, splat(`sw_dp4(${source(s[0])}, ${source(s[1])})`));
      case Op.dp2add: need(3); return assign(d, splat(`sw_dp2(${source(s[0])}, ${source(s[1])}) + (${source(s[2])}).x`));
      case Op.min: need(2); return assign(d, `min(${source(s[0])}, ${source(s[1])})`);
      case Op.max: need(2); return assign(d, `max(${source(s[0])}, ${source(s[1])})`);
      case Op.slt: need(2); return assign(d, `sw_slt(${source(s[0])}, ${source(s[1])})`);
      case Op.sge: need(2); return assign(d, `sw_sge(${source(s[0])}, ${source(s[1])})`);
      case Op.rcp: need(1); return assign(d, splat(`sw_rcp(${scalarOf(s[0])})`));
      case Op.rsq: need(1); return assign(d, splat(`sw_rsq(${scalarOf(s[0])})`));
      case Op.exp: need(1); return assign(d, splat(`exp2(${scalarOf(s[0])})`));
      case Op.log: need(1); return assign(d, splat(`sw_log(${scalarOf(s[0])})`));
      case Op.expp:
        need(1);
        return assign(d, program.major >= 2 ? splat(`exp2(${scalarOf(s[0])})`) : `sw_expp(${scalarOf(s[0])})`);
      case Op.logp:
        need(1);
        return assign(d, program.major >= 2 ? splat(`sw_log(${scalarOf(s[0])})`) : `sw_logp(${scalarOf(s[0])})`);
      case Op.pow: need(2); return assign(d, splat(`sw_pow(${scalarOf(s[0])}, ${scalarOf(s[1])})`));
      case Op.lit: need(1); return assign(d, `sw_lit(${source(s[0])})`);
      case Op.dst:
        need(2);
        return assign(d, `${vec4}(1.0, (${source(s[0])}).y * (${source(s[1])}).y, (${source(s[0])}).z, (${source(s[1])}).w)`);
      case Op.frc: need(1); return assign(d, `fract(${source(s[0])})`);
      case Op.abs: need(1); return assign(d, `abs(${source(s[0])})`);
      case Op.sgn: need(1); return assign(d, `sign(${source(s[0])})`);
      case Op.nrm: need(1); return assign(d, `sw_nrm(${source(s[0])})`);
      case Op.crs: need(2); return assign(d, `${vec4}(cross((${source(s[0])}).xyz, (${source(s[1])}).xyz), 0.0)`);
      case Op.sincos: {
        need(1);
        const angle = `(${source(s[0])}).${program.major >= 3 ? 'x' : 'w'}`;
        return assign(d, `${vec4}(cos(${angle}), sin(${angle}), 0.0, 0.0)`);
      }
      case Op.cmp: need(3); return assign(d, `sw_cmp(${source(s[0])}, ${source(s[1])}, ${source(s[2])})`);
      case Op.cnd:
        need(3);
        if (pixel14 || !pixel1) return assign(d, `sw_cnd(${source(s[0])}, ${source(s[1])}, ${source(s[2])})`);
        return assign(d, `sw_cnd(${vec4}((${source(s[0])}).w), ${source(s[1])}, ${source(s[2])})`);
      case Op.m4x4:
      case Op.m4x3:
      case Op.m3x4:
      case Op.m3x3:
      case Op.m3x2: {
        need(2);
        const rows = instruction.op === Op.m4x4 || instruction.op === Op.m3x4 ? 4 : instruction.op === Op.m3x2 ? 2 : 3;
        const dot = instruction.op === Op.m4x4 || instruction.op === Op.m4x3 ? 'sw_dp4' : 'sw_dp3';
        const a = source(s[0]);
        const parts = [0, 1, 2, 3].map(k => (k < rows ? `${dot}(${a}, ${source(s[1], k)})` : '0.0'));
        return assign(d, `${vec4}(${parts.join(', ')})`);
      }

      case Op.tex: {
        if (!d) fail('tex without a destination');
        if (pixel1 && !pixel14) {
          const n = d.register.index;
          return assign(d, sample(n, texcoord(n)));
        }
        if (pixel14) {
          need(1);
          return assign(d, sample(d.register.index, coordinates(s[0])));
        }
        need(2);
        const c = source(s[0]);
        if (instruction.controls & 1) return assign(d, sample(s[1].register.index, c, 'project'));
        if (instruction.controls & 2) return assign(d, sample(s[1].register.index, c, 'bias', `(${c}).w`));
        return assign(d, sample(s[1].register.index, c));
      }
      case Op.texcoord: {
        if (!d) fail('texcoord without a destination');
        if (pixel14) {
          need(1);
          return assign(d, `${vec4}((${coordinates(s[0])}).xyz, 1.0)`);
        }
        return assign(d, `${vec4}(clamp((${texcoord(d.register.index)}).xyz, ${language.vec3}(0.0), ${language.vec3}(1.0)), 1.0)`);
      }
      case Op.texkill: {
        if (!d) fail('texkill without a destination');
        const register = pixel1 && !pixel14 ? texcoord(d.register.index) : value(d.register, null);
        return statement(`if (${language.anyLess(`(${register}).${pixel1 ? 'xyz' : 'xyzw'}`, pixel1 ? 3 : 4)}) { ${language.discard} }`);
      }
      case Op.texreg2ar: need(1); return assign(d, sample(d.register.index, `(${source(s[0])}).wxyz`));
      case Op.texreg2gb: need(1); return assign(d, sample(d.register.index, `(${source(s[0])}).yzxw`));
      case Op.texreg2rgb: need(1); return assign(d, sample(d.register.index, source(s[0])));
      case Op.texdp3:
        need(1);
        return assign(d, splat(`dot((${texcoord(d.register.index)}).xyz, (${source(s[0])}).xyz)`));
      case Op.texdp3tex: {
        need(1);
        const n = d.register.index;
        return assign(d, sample(n, `${vec4}(dot((${texcoord(n)}).xyz, (${source(s[0])}).xyz), 0.0, 0.0, 0.0)`));
      }
      case Op.texm3x2pad:
      case Op.texm3x3pad: {
        need(1);
        result.usesPad = true;
        return statement(`sw_pad${padCount++ % 2} = dot((${texcoord(d.register.index)}).xyz, (${source(s[0])}).xyz);`);
      }
      case Op.texm3x2tex: {
        need(1);
        padCount = 0;
        const n = d.register.index;
        return assign(d, sample(n, `${vec4}(sw_pad0, dot((${texcoord(n)}).xyz, (${source(s[0])}).xyz), 0.0, 0.0)`));
      }
      case Op.texm3x3tex:
      case Op.texm3x3: {
        need(1);
        padCount = 0;
        const n = d.register.index;
        const normal = `${language.vec3}(sw_pad0, sw_pad1, dot((${texcoord(n)}).xyz, (${source(s[0])}).xyz))`;
        if (instruction.op === Op.texm3x3) return assign(d, `${vec4}(${normal}, 1.0)`);
        return assign(d, sample(n, `${vec4}(${normal}, 0.0)`));
      }
      case Op.texldl:
        need(2);
        return assign(d, sample(s[1].register.index, source(s[0]), 'lod', `(${source(s[0])}).w`));
      case Op.texldd:
        need(4);
        return assign(d, sample(s[1].register.index, source(s[0]), 'grad', [source(s[2]), source(s[3])]));
      case Op.dsx: need(1); return assign(d, `${language.derivativeX}(${source(s[0])})`);
      case Op.dsy: need(1); return assign(d, `${language.derivativeY}(${source(s[0])})`);

      case Op.if: return statement(`if ((${source(s[0])}).x != 0.0) {`);
      case Op.ifc: return statement(`if (${compare(instruction.controls, source(s[0]), source(s[1]))}) {`);
      case Op.else: return statement('} else {');
      case Op.endif: return statement('}');
      case Op.rep: return statement(language.loopHead('sw_rep' + nextName++, `(${source(s[0])}).x`));
      case Op.endrep: return statement('}');
      case Op.loop: {
        result.usesLoop = true;
        const counter = 'sw_loop' + nextName++,
          control = source(s[1]);
        loopStack.push(counter);
        result.loopCounters.push(counter);
        return statement(
          `aL = ${language.integer}((${control}).y); sw_step_${counter} = ${language.integer}((${control}).z); ` +
            language.loopHead(counter, `(${control}).x`)
        );
      }
      case Op.endloop: {
        const counter = loopStack.pop();
        if (!counter) fail('endloop without loop');
        return statement(`aL += sw_step_${counter}; }`);
      }
      case Op.break: return statement('break;');
      case Op.breakc: return statement(`if (${compare(instruction.controls, source(s[0]), source(s[1]))}) { break; }`);
      default:
        return fail('cannot translate instruction ' + instruction.op);
    }
  };

  const lines = [];
  const instructions = program.instructions;
  for (let i = 0; i < instructions.length; i++) {
    const block = emit(instructions[i]);
    // a co-issued pair (pixel shader 1.x "+") reads its sources before either instruction writes
    while (i + 1 < instructions.length && instructions[i + 1].coissue) {
      const next = emit(instructions[++i]);
      block.compute.push(...next.compute);
      block.write.push(...next.write);
    }
    lines.push(...block.compute, ...block.write);
  }
  if (pixel1) result.temps.add(0);
  result.lines = lines;
  return result;
}
