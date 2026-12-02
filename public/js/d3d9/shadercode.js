// Direct3D 9 compiled shader code (vertex and pixel shaders 1.1 to 3.0 token streams inside a compiled effect): decoding into instructions.

export const RegisterType = {
  temp: 0,
  input: 1,
  constant: 2,
  address: 3, // a0 in a vertex shader, t# (texture) in a pixel shader
  rasterOut: 4,
  attributeOut: 5,
  textureOut: 6, // oT# (vertex shaders 1.x and 2.x); o# in vertex shader 3.0
  constantInt: 7,
  colorOut: 8,
  depthOut: 9,
  sampler: 10,
  constant2: 11,
  constant3: 12,
  constant4: 13,
  constantBool: 14,
  loop: 15,
  tempFloat16: 16,
  misc: 17,
  label: 18,
  predicate: 19
};

export const Op = {
  nop: 0, mov: 1, add: 2, sub: 3, mad: 4, mul: 5, rcp: 6, rsq: 7, dp3: 8, dp4: 9, min: 10, max: 11, slt: 12, sge: 13,
  exp: 14, log: 15, lit: 16, dst: 17, lrp: 18, frc: 19, m4x4: 20, m4x3: 21, m3x4: 22, m3x3: 23, m3x2: 24, call: 25,
  callnz: 26, loop: 27, ret: 28, endloop: 29, label: 30, dcl: 31, pow: 32, crs: 33, sgn: 34, abs: 35, nrm: 36,
  sincos: 37, rep: 38, endrep: 39, if: 40, ifc: 41, else: 42, endif: 43, break: 44, breakc: 45, mova: 46, defb: 47,
  defi: 48, texcoord: 64, texkill: 65, tex: 66, texbem: 67, texbeml: 68, texreg2ar: 69, texreg2gb: 70,
  texm3x2pad: 71, texm3x2tex: 72, texm3x3pad: 73, texm3x3tex: 74, texm3x3spec: 76, texm3x3vspec: 77, expp: 78,
  logp: 79, cnd: 80, def: 81, texreg2rgb: 82, texdp3tex: 83, texm3x2depth: 84, texdp3: 85, texm3x3: 86,
  texdepth: 87, cmp: 88, bem: 89, dp2add: 90, dsx: 91, dsy: 92, texldd: 93, setp: 94, texldl: 95, breakp: 96,
  phase: 0xfffd
};

export const SourceModifier = {
  none: 0, negate: 1, bias: 2, biasNegate: 3, sign: 4, signNegate: 5, complement: 6, times2: 7, times2Negate: 8,
  divideZ: 9, divideW: 10, abs: 11, absNegate: 12, not: 13
};

// Operand counts for shader models 1.x, which carry no instruction length: [destinations, sources].
const OPERANDS = new Map([
  [Op.nop, [0, 0]], [Op.mov, [1, 1]], [Op.add, [1, 2]], [Op.sub, [1, 2]], [Op.mad, [1, 3]], [Op.mul, [1, 2]],
  [Op.rcp, [1, 1]], [Op.rsq, [1, 1]], [Op.dp3, [1, 2]], [Op.dp4, [1, 2]], [Op.min, [1, 2]], [Op.max, [1, 2]],
  [Op.slt, [1, 2]], [Op.sge, [1, 2]], [Op.exp, [1, 1]], [Op.log, [1, 1]], [Op.lit, [1, 1]], [Op.dst, [1, 2]],
  [Op.lrp, [1, 3]], [Op.frc, [1, 1]], [Op.m4x4, [1, 2]], [Op.m4x3, [1, 2]], [Op.m3x4, [1, 2]], [Op.m3x3, [1, 2]],
  [Op.m3x2, [1, 2]], [Op.call, [0, 1]], [Op.callnz, [0, 2]], [Op.loop, [0, 2]], [Op.ret, [0, 0]],
  [Op.endloop, [0, 0]], [Op.label, [0, 1]], [Op.dcl, [1, 0]], [Op.pow, [1, 2]], [Op.crs, [1, 2]], [Op.sgn, [1, 3]],
  [Op.abs, [1, 1]], [Op.nrm, [1, 1]], [Op.sincos, [1, 3]], [Op.rep, [0, 1]], [Op.endrep, [0, 0]], [Op.if, [0, 1]],
  [Op.ifc, [0, 2]], [Op.else, [0, 0]], [Op.endif, [0, 0]], [Op.break, [0, 0]], [Op.breakc, [0, 2]],
  [Op.mova, [1, 1]], [Op.defb, [1, 0]], [Op.defi, [1, 0]], [Op.texcoord, [1, 0]], [Op.texkill, [1, 0]],
  [Op.tex, [1, 0]], [Op.texbem, [1, 1]], [Op.texbeml, [1, 1]], [Op.texreg2ar, [1, 1]], [Op.texreg2gb, [1, 1]],
  [Op.texm3x2pad, [1, 1]], [Op.texm3x2tex, [1, 1]], [Op.texm3x3pad, [1, 1]], [Op.texm3x3tex, [1, 1]],
  [Op.texm3x3spec, [1, 2]], [Op.texm3x3vspec, [1, 1]], [Op.expp, [1, 1]], [Op.logp, [1, 1]], [Op.cnd, [1, 3]],
  [Op.def, [1, 0]], [Op.texreg2rgb, [1, 1]], [Op.texdp3tex, [1, 1]], [Op.texm3x2depth, [1, 1]], [Op.texdp3, [1, 1]],
  [Op.texm3x3, [1, 1]], [Op.texdepth, [1, 0]], [Op.cmp, [1, 3]], [Op.bem, [1, 2]], [Op.dp2add, [1, 3]],
  [Op.dsx, [1, 1]], [Op.dsy, [1, 1]], [Op.texldd, [1, 4]], [Op.setp, [1, 2]], [Op.texldl, [1, 2]],
  [Op.breakp, [0, 1]], [Op.phase, [0, 0]]
]);

const registerOf = token => ({ type: ((token >>> 28) & 7) | ((token >>> 8) & 0x18), index: token & 0x7ff });

export const fourcc = text =>
  (text.charCodeAt(0) | (text.charCodeAt(1) << 8) | (text.charCodeAt(2) << 16) | (text.charCodeAt(3) << 24)) >>> 0;

// tokens: a Uint32Array starting at the version token. Throws when the stream is malformed.
export function decodeShader(tokens) {
  let at = 0;
  const next = () => {
    if (at >= tokens.length) throw new Error('compiled shader code truncated');
    return tokens[at++];
  };
  const version = next();
  const program = { stage: '', major: (version >>> 8) & 0xff, minor: version & 0xff, instructions: [], comments: new Map() };
  if (version >>> 16 === 0xfffe) program.stage = 'vertex';
  else if (version >>> 16 === 0xffff) program.stage = 'pixel';
  else throw new Error('not a shader');
  if (program.major < 1 || program.major > 3) throw new Error('shader model ' + program.major + '.' + program.minor);
  const shaderModel1 = program.major < 2;
  const pixel14 = program.stage === 'pixel' && program.major === 1 && program.minor >= 4;

  const relative = (token, isSource) => {
    if (!(token & 0x2000)) return null;
    if (shaderModel1 || (!isSource && !(program.stage === 'vertex' && program.major >= 3)))
      return { register: { type: RegisterType.address, index: 0 }, component: 0 };
    const index = next();
    return { register: registerOf(index), component: (index >>> 16) & 3 };
  };
  const destination = () => {
    const token = next();
    return {
      register: registerOf(token),
      mask: (token >>> 16) & 0xf,
      saturate: !!((token >>> 20) & 1),
      shift: (((token >>> 24) & 0xf) << 28) >> 28,
      relative: relative(token, false)
    };
  };
  const source = () => {
    const token = next();
    return {
      register: registerOf(token),
      swizzle: (token >>> 16) & 0xff,
      modifier: (token >>> 24) & 0xf,
      relative: relative(token, true)
    };
  };

  for (;;) {
    const token = next();
    const code = token & 0xffff;
    if (code === 0xffff) break;
    if (code === 0xfffe) {
      const length = (token >>> 16) & 0x7fff;
      if (at + length > tokens.length) throw new Error('shader comment truncated');
      if (length) program.comments.set(tokens[at], tokens.subarray(at + 1, at + length));
      at += length;
      continue;
    }
    const operands = OPERANDS.get(code);
    if (!operands) throw new Error('unknown shader instruction ' + code);
    const instruction = {
      op: code,
      controls: (token >>> 16) & 0xff,
      coissue: !!((token >>> 30) & 1),
      destination: null,
      sources: [],
      predicate: null,
      usage: 0,
      usageIndex: 0,
      textureType: 0,
      literal: null
    };
    const predicated = (token >>> 28) & 1;
    const length = (token >>> 24) & 0xf;
    const start = at;
    let sourceCount = operands[1];
    if (code === Op.tex) sourceCount = pixel14 ? 1 : shaderModel1 ? 0 : 2;
    else if (code === Op.texcoord) sourceCount = pixel14 ? 1 : 0;
    else if (code === Op.sincos && program.major >= 3) sourceCount = 1;

    if (code === Op.dcl) {
      const declaration = next();
      instruction.usage = declaration & 0x1f;
      instruction.usageIndex = (declaration >>> 16) & 0xf;
      instruction.textureType = (declaration >>> 27) & 0xf;
      instruction.destination = destination();
    } else if (code === Op.def || code === Op.defi) {
      instruction.destination = destination();
      instruction.literal = new Uint32Array([next(), next(), next(), next()]);
    } else if (code === Op.defb) {
      instruction.destination = destination();
      instruction.literal = new Uint32Array([next()]);
    } else {
      if (operands[0]) instruction.destination = destination();
      if (predicated) instruction.predicate = source();
      for (let i = 0; i < sourceCount; i++) instruction.sources.push(source());
    }
    if (!shaderModel1 && at - start !== length) throw new Error('shader instruction length mismatch');
    program.instructions.push(instruction);
  }
  return program;
}

export const profileOf = program => program.stage + ' shader ' + program.major + '.' + program.minor;
