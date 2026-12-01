// A compiled Direct3D 9 effect (.fxo, "fx_2_0"): parameters with their defaults and annotations, techniques with their
// passes and states, and the objects (strings, compiled shader code) they name. Also the constant tables shaders carry and
// the constant programs (small programs run on the CPU that compute shader constants from parameters).
import { fourcc } from './shadercode.js';

export const ParameterShape = { scalar: 0, vector: 1, matrixRows: 2, matrixColumns: 3, object: 4, struct: 5 };
export const ParameterType = {
  void: 0, bool: 1, int: 2, float: 3, string: 4, texture: 5, texture1D: 6, texture2D: 7, texture3D: 8,
  textureCube: 9, sampler: 10, sampler1D: 11, sampler2D: 12, sampler3D: 13, samplerCube: 14, pixelShader: 15,
  vertexShader: 16
};
export const StateSource = { constant: 0, parameter: 1, arraySelector: 2, expression: 3 };

// What a state's operation number sets: [first operation, kind, ...the D3D state numbers in order].
const STATE_RANGES = [
  [0x00, 'render', 7, 8, 9, 14, 15, 16, 19, 20, 22, 23, 24, 25, 26, 27, 28, 29, 34, 35, 36, 37, 38, 48, 52, 53, 54, 55, 56,
    57, 58, 59, 60, 128, 129, 130, 131, 132, 133, 134, 135, 198, 199, 200, 201, 202, 203, 204, 205, 136, 137, 139, 140, 141,
    142, 143, 145, 146, 147, 148, 151, 152, 154, 155, 166, 156, 157, 158, 159, 160, 161, 162, 163, 165, 167, 168, 170, 171,
    172, 173, 174, 175, 176, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 206,
    207, 208, 209],
  [0x67, 'textureStage', 1, 26, 2, 3, 4, 27, 5, 6, 28, 7, 8, 9, 10, 11, 22, 23, 24, 32],
  [0x79, 'nPatchMode', 0],
  [0x7a, 'fvf', 0],
  [0x7b, 'transform', 3, 2, 256, 16],
  [0x7f, 'material', 0, 1, 2, 3, 4],
  [0x84, 'light', 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  [0x91, 'lightEnable', 0],
  [0x92, 'vertexShader', 0],
  [0x93, 'pixelShader', 0],
  [0x94, 'shaderConstant', 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [0xa4, 'texture', 0],
  [0xa5, 'samplerState', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
  [0xb2, 'setSampler', 0]
];
export function stateInfo(operation) {
  for (const [first, kind, ...numbers] of STATE_RANGES)
    if (operation >= first && operation < first + numbers.length) return { kind, number: numbers[operation - first] };
  return { kind: 'unknown', number: 0 };
}
export const RenderState = { zWriteEnable: 14, alphaTestEnable: 15, srcBlend: 19, destBlend: 20, cullMode: 22, alphaRef: 24, alphaFunc: 25, alphaBlendEnable: 27, fogEnable: 28 };

const MAX_COUNT = 1 << 16;
const limit = (count, what) => {
  if (count > MAX_COUNT) throw new Error('effect: too many ' + what);
  return count;
};
const textDecoder = new TextDecoder();
const zeroEnded = bytes => {
  const end = bytes.indexOf(0);
  return textDecoder.decode(end >= 0 ? bytes.subarray(0, end) : bytes);
};

// bytes: an ArrayBuffer or Uint8Array of the whole file. Throws when it is not a well-formed effect.
export function readEffect(bytes) {
  const file = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (file.byteLength < 8) throw new Error('effect too short');
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (view.getUint32(0, true) !== 0xfeff0901) throw new Error('not an fx_2_0 effect');
  const data = file.subarray(8),
    dataView = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const word = at => {
    if (at < 0 || at + 4 > data.byteLength) throw new Error('effect offset out of range');
    return dataView.getUint32(at, true);
  };
  const slice = (at, size) => {
    if (at < 0 || size < 0 || at + size > data.byteLength) throw new Error('effect offset out of range');
    return data.subarray(at, at + size);
  };
  const nameAt = at => zeroEnded(slice(at + 4, word(at)));
  const effect = { parameters: [], techniques: [], objects: [] };
  let cursor = view.getUint32(4, true);
  const next = () => {
    const value = word(cursor);
    cursor += 4;
    return value;
  };

  const newParameter = () => ({
    name: '', semantic: '', type: 0, class: 0, rows: 0, columns: 0, elements: 0, members: [], value: null,
    object: -1, samplerStates: [], annotations: []
  });
  // A type: type, class, name, semantic, element count, then rows/columns or a member count; struct members follow.
  const readType = (parameter, typeCursor, parent) => {
    let at = typeCursor;
    const take = () => {
      const value = word(at);
      at += 4;
      return value;
    };
    if (!parent) {
      parameter.type = take();
      parameter.class = take();
      parameter.name = nameAt(take());
      parameter.semantic = nameAt(take());
      parameter.elements = limit(take(), 'elements');
      if (parameter.class <= ParameterShape.matrixColumns) {
        parameter.columns = take();
        parameter.rows = take();
        if (parameter.rows > 4 || parameter.columns > 4) throw new Error('effect: parameter larger than 4x4');
      } else if (parameter.class === ParameterShape.struct) {
        parameter.members = Array.from({ length: limit(take(), 'members') }, newParameter);
      } else if (parameter.class !== ParameterShape.object) throw new Error('effect: parameter class ' + parameter.class);
    } else {
      Object.assign(parameter, { type: parent.type, class: parent.class, name: parent.name, semantic: parent.semantic, rows: parent.rows, columns: parent.columns });
      parameter.members = parent.class === ParameterShape.struct ? parent.members.map(newParameter) : [];
    }
    if (parameter.elements) {
      const after = at,
        elements = Array.from({ length: parameter.elements }, newParameter);
      for (const element of elements) at = readType(element, after, parameter);
      parameter.members = elements;
    } else for (const member of parameter.members) at = readType(member, at, null);
    return at;
  };
  const readValue = (parameter, valueCursor) => {
    let at = valueCursor;
    if (parameter.elements || parameter.class === ParameterShape.struct) {
      for (const member of parameter.members) at = readValue(member, at);
      return at;
    }
    if (parameter.class !== ParameterShape.object) {
      const count = parameter.rows * parameter.columns;
      parameter.value = new Uint32Array(count);
      for (let i = 0; i < count; i++) parameter.value[i] = word(at + i * 4);
      return at + count * 4;
    }
    if (parameter.type >= ParameterType.sampler && parameter.type <= ParameterType.samplerCube) {
      const count = limit(word(at), 'sampler states');
      at += 4;
      for (let i = 0; i < count; i++) {
        const state = { operation: word(at), index: word(at + 4), value: newParameter(), source: StateSource.constant, reference: '', expression: null };
        parse(state.value, word(at + 8), word(at + 12));
        parameter.samplerStates.push(state);
        at += 16;
      }
      return at;
    }
    parameter.object = word(at);
    return at + 4;
  };
  const parse = (parameter, typeOffset, valueOffset) => {
    readType(parameter, typeOffset, null);
    readValue(parameter, valueOffset);
  };
  const readAnnotations = (list, count) => {
    for (let i = 0; i < count; i++) {
      const annotation = newParameter();
      parse(annotation, next(), next());
      list.push(annotation);
    }
  };
  const readState = () => {
    const state = { operation: next(), index: next(), value: newParameter(), source: StateSource.constant, reference: '', expression: null };
    parse(state.value, next(), next());
    return state;
  };

  const parameterCount = limit(next(), 'parameters'),
    techniqueCount = limit(next(), 'techniques');
  next();
  effect.objects = Array.from({ length: limit(next(), 'objects') }, () => null);
  for (let i = 0; i < parameterCount; i++) {
    const parameter = newParameter();
    const type = next(),
      value = next();
    next(); // flags
    const annotationCount = limit(next(), 'annotations');
    parse(parameter, type, value);
    readAnnotations(parameter.annotations, annotationCount);
    effect.parameters.push(parameter);
  }
  for (let i = 0; i < techniqueCount; i++) {
    const technique = { name: nameAt(next()), annotations: [], passes: [] };
    const annotationCount = limit(next(), 'annotations'),
      passCount = limit(next(), 'passes');
    readAnnotations(technique.annotations, annotationCount);
    for (let j = 0; j < passCount; j++) {
      const pass = { name: nameAt(next()), annotations: [], states: [] };
      const passAnnotations = limit(next(), 'annotations'),
        stateCount = limit(next(), 'states');
      readAnnotations(pass.annotations, passAnnotations);
      for (let k = 0; k < stateCount; k++) pass.states.push(readState());
      technique.passes.push(pass);
    }
    effect.techniques.push(technique);
  }
  const stringCount = limit(next(), 'strings'),
    resourceCount = limit(next(), 'resources');
  for (let i = 0; i < stringCount; i++) {
    const id = next(),
      size = next();
    if (id >= effect.objects.length) throw new Error('effect: object out of range');
    effect.objects[id] = slice(cursor, size);
    cursor += (size + 3) & ~3;
  }
  for (let i = 0; i < resourceCount; i++) {
    const techniqueIndex = next(),
      index = next(),
      element = next(),
      stateIndex = next(),
      usage = next(),
      size = next();
    const bytesOfResource = slice(cursor, size);
    cursor += (size + 3) & ~3;
    let state;
    if (techniqueIndex === 0xffffffff) {
      let parameter = effect.parameters[index];
      if (!parameter) throw new Error('effect: resource parameter out of range');
      if (parameter.elements && element !== 0xffffffff) parameter = parameter.members[element];
      state = parameter?.samplerStates[stateIndex];
    } else state = effect.techniques[techniqueIndex]?.passes[index]?.states[stateIndex];
    if (!state) throw new Error('effect: resource state out of range');
    const words = b => new Uint32Array(Uint8Array.from(b).buffer, 0, b.byteLength >> 2);
    if (usage === 0) {
      if (state.value.type === ParameterType.vertexShader || state.value.type === ParameterType.pixelShader) {
        if (state.value.object >= 0 && state.value.object < effect.objects.length) effect.objects[state.value.object] = bytesOfResource;
        state.source = StateSource.constant;
      } else {
        state.source = StateSource.expression;
        state.expression = words(bytesOfResource);
      }
    } else if (usage === 1) {
      state.source = StateSource.parameter;
      state.reference = zeroEnded(bytesOfResource);
    } else if (usage === 2) {
      state.source = StateSource.arraySelector;
      const length = bytesOfResource.byteLength >= 4 ? new DataView(bytesOfResource.buffer, bytesOfResource.byteOffset).getUint32(0, true) : 0;
      state.reference = zeroEnded(bytesOfResource.subarray(4, 4 + length));
      state.expression = words(bytesOfResource.subarray(4 + ((length + 3) & ~3)));
    } else throw new Error('effect: resource usage ' + usage);
  }
  return effect;
}

export const parameterByName = (effect, name) => effect.parameters.find(parameter => parameter.name === name) || null;
export const annotationOf = (owner, name) => owner.annotations.find(annotation => annotation.name === name) || null;
export const objectString = (effect, object) => (effect.objects[object] ? zeroEnded(effect.objects[object]) : '');
export function objectTokens(effect, object) {
  const bytes = effect.objects[object];
  if (!bytes || bytes.byteLength < 8) return null;
  return new Uint32Array(Uint8Array.from(bytes).buffer, 0, bytes.byteLength >> 2);
}

// A parameter's value as floats, row-major (rows * columns, elements one after another).
export function parameterFloats(parameter) {
  if (parameter.elements || parameter.class === ParameterShape.struct) return parameter.members.flatMap(parameterFloats);
  if (!parameter.value) return [];
  const floats = new Float32Array(parameter.value.buffer, parameter.value.byteOffset, parameter.value.length);
  return Array.from(parameter.value, (word, i) =>
    parameter.type === ParameterType.float ? floats[i] : parameter.type === ParameterType.bool ? (word ? 1 : 0) : word | 0
  );
}

// --- constant tables (CTAB comments)

export const RegisterSet = { bool: 0, int4: 1, float4: 2, sampler: 3 };

export function readConstantTable(words) {
  const bytes = new Uint8Array(words.buffer, words.byteOffset, words.byteLength),
    view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = at => {
    if (at + 4 > bytes.byteLength) throw new Error('constant table truncated');
    return view.getUint32(at, true);
  };
  const u16 = at => {
    if (at + 2 > bytes.byteLength) throw new Error('constant table truncated');
    return view.getUint16(at, true);
  };
  const text = at => zeroEnded(bytes.subarray(Math.min(at, bytes.byteLength)));
  if (u32(0) < 28) throw new Error('constant table header');
  const count = u32(12),
    info = u32(16);
  if (count > 4096) throw new Error('constant table count');
  const constants = [];
  for (let i = 0; i < count; i++) {
    const at = info + i * 20;
    const typeInfo = u32(at + 12),
      defaults = u32(at + 16);
    const constant = {
      name: text(u32(at)),
      set: u16(at + 4),
      index: u16(at + 6),
      count: u16(at + 8),
      class: u16(typeInfo),
      type: u16(typeInfo + 2),
      rows: u16(typeInfo + 4),
      columns: u16(typeInfo + 6),
      elements: u16(typeInfo + 8),
      defaults: null
    };
    if (defaults) {
      constant.defaults = new Float32Array(constant.count * 4);
      for (let k = 0; k < constant.count * 4; k++) constant.defaults[k] = view.getFloat32(defaults + k * 4, true);
    }
    constants.push(constant);
  }
  return { constants };
}

// Writes values (row-major floats, elements one after another) into a float4 register table where a constant table
// places them: a register per matrix row or column, array elements one after another.
export function packConstant(shape, values, constant, table) {
  if (constant.set === RegisterSet.sampler) return;
  const rows = Math.max(shape.rows, 1),
    columns = Math.max(shape.columns, 1),
    perElement = rows * columns,
    byColumn = constant.class === ParameterShape.matrixColumns,
    isMatrix = constant.class === ParameterShape.matrixRows || byColumn,
    registersPerElement = constant.class === ParameterShape.matrixRows ? rows : byColumn ? columns : 1,
    elements = Math.max(shape.elements, 1);
  for (let element = 0; element < elements; element++)
    for (let r = 0; r < registersPerElement; r++) {
      const register = constant.index + element * registersPerElement + r;
      if (register >= constant.index + constant.count) return;
      for (let k = 0; k < 4; k++) {
        let value = 0;
        if (isMatrix) {
          const row = byColumn ? k : r,
            column = byColumn ? r : k;
          if (row < rows && column < columns) value = values[element * perElement + row * columns + column] ?? 0;
        } else if (k < perElement) value = values[element * perElement + k] ?? 0;
        if (register * 4 + k < table.length) table[register * 4 + k] = value;
      }
    }
}

// --- constant programs

const CONSTANT_PROGRAM_OPS = new Map([
  [0x000, ['nop', 0]], [0x100, ['mov', 1]], [0x101, ['neg', 1]], [0x103, ['rcp', 1]], [0x104, ['frc', 1]],
  [0x105, ['exp', 1]], [0x106, ['log', 1]], [0x107, ['rsq', 1]], [0x108, ['sin', 1]], [0x109, ['cos', 1]],
  [0x10a, ['asin', 1]], [0x10b, ['acos', 1]], [0x10c, ['atan', 1]], [0x200, ['min', 2]], [0x201, ['max', 2]],
  [0x202, ['lt', 2]], [0x203, ['ge', 2]], [0x204, ['add', 2]], [0x205, ['mul', 2]], [0x206, ['atan2', 2]],
  [0x208, ['div', 2]], [0x300, ['cmp', 3]], [0x301, ['movc', 3]], [0x500, ['dot', 2]]
]);
const TABLES = { 1: 'literal', 2: 'input', 4: 'output', 5: 'outputBool', 6: 'outputInt', 7: 'temp' };
const apply = (name, a, b, c) => {
  switch (name) {
    case 'mov': return a;
    case 'neg': return -a;
    case 'rcp': return a === 0 ? Infinity : 1 / a;
    case 'frc': return a - Math.floor(a);
    case 'exp': return 2 ** a;
    case 'log': return a === 0 ? -Infinity : Math.log2(Math.abs(a));
    case 'rsq': return a === 0 ? Infinity : 1 / Math.sqrt(Math.abs(a));
    case 'sin': return Math.sin(a);
    case 'cos': return Math.cos(a);
    case 'asin': return Math.asin(a);
    case 'acos': return Math.acos(a);
    case 'atan': return Math.atan(a);
    case 'min': return Math.min(a, b);
    case 'max': return Math.max(a, b);
    case 'lt': return a < b ? 1 : 0;
    case 'ge': return a >= b ? 1 : 0;
    case 'add': return a + b;
    case 'mul': return a * b;
    case 'atan2': return Math.atan2(a, b);
    case 'div': return a / b;
    case 'cmp': return a >= 0 ? b : c;
    case 'movc': return a !== 0 ? b : c;
    default: return 0;
  }
};

// words: the PRES comment (or a state's expression) starting at its version token. An empty stream gives null.
export function readConstantProgram(words) {
  if (!words || !words.length) return null;
  if (words[0] >>> 16 !== 0x4658) throw new Error('not a constant program');
  const constantProgram = { literals: [], inputs: { constants: [] }, code: [], inputComponents: 0, outputComponents: 0, tempComponents: 0 };
  let code = null;
  for (let i = 1; i < words.length; ) {
    const token = words[i];
    if (token === 0x0000ffff) break;
    if ((token & 0xffff) !== 0xfffe) throw new Error('constant program token');
    const length = (token >>> 16) & 0x7fff;
    if (!length || i + 1 + length > words.length) throw new Error('constant program comment truncated');
    const tag = words[i + 1] >>> 0,
      data = words.subarray(i + 2, i + 1 + length);
    if (tag === fourcc('CTAB') >>> 0) constantProgram.inputs = readConstantTable(data);
    else if (tag === fourcc('CLIT') >>> 0) {
      const count = data[0];
      const doubles = new Float64Array(data.slice(1, 1 + count * 2).buffer);
      constantProgram.literals = Array.from(doubles);
    } else if (tag === fourcc('FXLC') >>> 0) code = data;
    i += 1 + length;
  }
  if (!code) return constantProgram;
  let at = 0;
  const next = () => {
    if (at >= code.length) throw new Error('constant program truncated');
    return code[at++];
  };
  const operand = () => {
    const result = { table: 'temp', offset: 0, relative: false, indexTable: 'temp', indexOffset: 0 };
    const indexed = next();
    if (indexed) {
      if (indexed !== 1) throw new Error('constant program operand index');
      result.relative = true;
      result.indexTable = TABLES[next()];
      result.indexOffset = next();
    }
    result.table = TABLES[next()];
    result.offset = next();
    if (!result.table || !result.indexTable) throw new Error('constant program register table');
    return result;
  };
  const count = next();
  if (count > 65536) throw new Error('constant program instruction count');
  for (let i = 0; i < count; i++) {
    const word = next();
    const op = (word >>> 20) & 0x7ff;
    const info = CONSTANT_PROGRAM_OPS.get(op);
    const inputCount = next();
    if (!info || inputCount !== info[1]) throw new Error('constant program operation ' + op.toString(16));
    const instruction = { name: info[0], scalar: !!(word >>> 31), components: word & 0xffff, inputs: [], output: null };
    for (let k = 0; k < inputCount; k++) instruction.inputs.push(operand());
    instruction.output = operand();
    if (instruction.output.table === 'literal' || instruction.output.table === 'input') throw new Error('constant program writes a read-only table');
    instruction.inputs.forEach((input, k) => {
      const span = instruction.scalar && k === 0 ? 1 : instruction.components;
      if (input.table === 'input') constantProgram.inputComponents = Math.max(constantProgram.inputComponents, input.offset + span);
      if (input.table === 'temp') constantProgram.tempComponents = Math.max(constantProgram.tempComponents, input.offset + span);
    });
    const written = instruction.name === 'dot' ? 1 : instruction.components;
    if (instruction.output.table === 'temp') constantProgram.tempComponents = Math.max(constantProgram.tempComponents, instruction.output.offset + written);
    else constantProgram.outputComponents = Math.max(constantProgram.outputComponents, instruction.output.offset + written);
    constantProgram.code.push(instruction);
  }
  for (const constant of constantProgram.inputs.constants)
    if (constant.set === RegisterSet.float4) constantProgram.inputComponents = Math.max(constantProgram.inputComponents, (constant.index + constant.count) * 4);
  return constantProgram;
}

// Runs the code: inputs (registers * 4 floats as the constant program's constant table places them) into outputs.
export function runConstantProgram(constantProgram, inputs, outputs) {
  const temps = new Float64Array(constantProgram.tempComponents + 4);
  const tableValue = (table, offset) => {
    if (offset < 0) return 0;
    if (table === 'literal') return constantProgram.literals[offset] ?? 0;
    if (table === 'input') return inputs[offset] ?? 0;
    if (table === 'temp') return temps[offset] ?? 0;
    return outputs[offset] ?? 0;
  };
  const address = (operand, component) => {
    let at = operand.offset + component;
    if (operand.relative)
      at += Math.floor(tableValue(operand.indexTable, operand.indexOffset) + 0.5) * (operand.table === 'literal' ? 1 : 4);
    return at;
  };
  const read = (operand, component) => tableValue(operand.table, address(operand, component));
  const write = (operand, component, value) => {
    const at = address(operand, component);
    if (at < 0) return;
    if (operand.table === 'temp') {
      if (at < temps.length) temps[at] = value;
    } else if (at < outputs.length) outputs[at] = value;
  };
  for (const instruction of constantProgram.code) {
    const { inputs: operands, scalar, components, name } = instruction;
    if (name === 'dot') {
      let sum = 0;
      for (let k = 0; k < Math.min(components, 16); k++) sum += read(operands[0], scalar ? 0 : k) * read(operands[1], k);
      write(instruction.output, 0, sum);
      continue;
    }
    for (let k = 0; k < components; k++) {
      const a = operands[0] ? read(operands[0], scalar ? 0 : k) : 0,
        b = operands[1] ? read(operands[1], k) : 0,
        c = operands[2] ? read(operands[2], k) : 0;
      write(instruction.output, k, apply(name, a, b, c));
    }
  }
}
