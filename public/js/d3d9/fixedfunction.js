// Direct3D 9 fixed function as shader code, for passes of a mod effect that set no vertex or no pixel shader: the
// vertex pipeline (transform, the lighting equation over the scene's lights, texture coordinates) and the texture
// stage cascade. Either stage pairs with a translated shader through the same interpolated values (d0, d1, t0-t7).
import { ParameterType, StateSource, parameterByName, stateInfo } from './effect.js';

// D3DRENDERSTATETYPE
const RS = {
  alphaTestEnable: 15, alphaFunc: 25, specularEnable: 29, textureFactor: 60, lighting: 137, ambient: 139, colorVertex: 141,
  localViewer: 142, normalizeNormals: 143, diffuseSource: 145, specularSource: 146, ambientSource: 147, emissiveSource: 148
};
// D3DTEXTURESTAGESTATETYPE
const TSS = { colorOp: 1, colorArg1: 2, colorArg2: 3, alphaOp: 4, alphaArg1: 5, alphaArg2: 6, texCoordIndex: 11, transformFlags: 24, colorArg0: 26, alphaArg0: 27, resultArg: 28 };
// D3DTEXTUREOP
const OP = {
  disable: 1, selectArg1: 2, selectArg2: 3, modulate: 4, modulate2x: 5, modulate4x: 6, add: 7, addSigned: 8, addSigned2x: 9,
  subtract: 10, addSmooth: 11, blendDiffuseAlpha: 12, blendTextureAlpha: 13, blendFactorAlpha: 14, blendTextureAlphaPm: 15,
  blendCurrentAlpha: 16, preModulate: 17, modulateAlphaAddColor: 18, modulateColorAddAlpha: 19, modulateInvAlphaAddColor: 20,
  modulateInvColorAddAlpha: 21, bumpEnvMap: 22, bumpEnvMapLuminance: 23, dotProduct3: 24, multiplyAdd: 25, lerp: 26
};
// D3DTA
const ARG = { diffuse: 0, current: 1, texture: 2, factor: 3, specular: 4, temp: 5, constant: 6, complement: 0x10, alphaReplicate: 0x20 };
// D3DTSS_TCI_* (the high bits of TexCoordIndex)
const CAMERA_NORMAL = 0x10000, CAMERA_POSITION = 0x20000, CAMERA_REFLECTION = 0x30000, SPHERE_MAP = 0x40000;

// D3DTRANSFORMSTATETYPE: the first stage's texture transform (the state's index is the stage)
const TEXTURE_TRANSFORM = 16;

const floatOf = word => new Float32Array(new Uint32Array([word]).buffer)[0];

// The state of the pass as D3D9 holds it after the pass is set: D3D9's defaults under the pass's plain values.
// Values the pass sets by an expression (material colours, ambient, texture factor, a stage's texture transform) are
// listed in `expressions`.
export function readFixedState(effect, pass) {
  const state = {
    lighting: true, specularEnable: false, localViewer: true, colorVertex: true,
    diffuseSource: 1, specularSource: 2, ambientSource: 0, emissiveSource: 0,
    alphaTest: false, alphaFunc: 8,
    textureFactor: [1, 1, 1, 1],
    material: { 0: [1, 1, 1, 1], 1: [1, 1, 1, 1], 2: [0, 0, 0, 0], 3: [0, 0, 0, 0], 4: [0, 0, 0, 0] },
    stages: Array.from({ length: 8 }, (_, n) => ({
      colorOp: n === 0 ? OP.modulate : OP.disable, colorArg0: 1, colorArg1: 2, colorArg2: 1,
      alphaOp: n === 0 ? OP.selectArg1 : OP.disable, alphaArg0: 1, alphaArg1: 2, alphaArg2: 1,
      resultArg: 1, texCoordIndex: n, transformFlags: 0, texture: '', textureSemantic: '', cube: false
    })),
    expressions: []
  };
  for (const s of pass.states) {
    const info = stateInfo(s.operation);
    if (s.source === StateSource.expression) {
      if (info.kind === 'material' || (info.kind === 'render' && (info.number === RS.ambient || info.number === RS.textureFactor)))
        state.expressions.push({ kind: info.kind, number: info.number, words: s.expression });
      else if (info.kind === 'transform' && info.number === TEXTURE_TRANSFORM && s.index < 8)
        state.expressions.push({ kind: 'textureTransform', number: s.index, words: s.expression });
      continue;
    }
    if (info.kind === 'texture') {
      if (s.index < 8 && s.source === StateSource.parameter) {
        const texture = parameterByName(effect, s.reference);
        Object.assign(state.stages[s.index], {
          texture: texture?.name || '',
          textureSemantic: (texture?.semantic || '').toUpperCase(),
          cube: texture?.type === ParameterType.textureCube
        });
      }
      continue;
    }
    if (s.source !== StateSource.constant || !s.value.value?.length) continue;
    const words = s.value.value;
    const isFloat = s.value.type === ParameterType.float;
    const number = isFloat ? Math.trunc(floatOf(words[0])) : words[0];
    if (info.kind === 'material') {
      state.material[info.number] = Array.from(words, w => (isFloat ? floatOf(w) : w));
      continue;
    }
    if (info.kind === 'render') {
      switch (info.number) {
        case RS.lighting: state.lighting = !!number; break;
        case RS.specularEnable: state.specularEnable = !!number; break;
        case RS.localViewer: state.localViewer = !!number; break;
        case RS.colorVertex: state.colorVertex = !!number; break;
        case RS.diffuseSource: state.diffuseSource = number; break;
        case RS.specularSource: state.specularSource = number; break;
        case RS.ambientSource: state.ambientSource = number; break;
        case RS.emissiveSource: state.emissiveSource = number; break;
        case RS.alphaTestEnable: state.alphaTest = !!number; break;
        case RS.alphaFunc: state.alphaFunc = number; break;
        case RS.textureFactor: {
          const c = words[0] >>> 0;
          state.textureFactor = [((c >>> 16) & 255) / 255, ((c >>> 8) & 255) / 255, (c & 255) / 255, (c >>> 24) / 255];
          break;
        }
      }
    } else if (info.kind === 'textureStage' && s.index < 8) {
      const stage = state.stages[s.index];
      const key = Object.keys(TSS).find(k => TSS[k] === info.number);
      if (key) stage[key] = number;
    }
  }
  return state;
}

// The stages that run: up to the first whose colour operation is DISABLE.
export function stageCount(state) {
  let n = 0;
  while (n < 8 && state.stages[n].colorOp !== OP.disable) n++;
  return n;
}

export function readsTexture(stage) {
  const is = arg => (arg & 0xf) === ARG.texture;
  const texturing = [OP.blendTextureAlpha, OP.blendTextureAlphaPm, OP.bumpEnvMap, OP.bumpEnvMapLuminance];
  if (texturing.includes(stage.colorOp) || texturing.includes(stage.alphaOp)) return true;
  const colorThree = stage.colorOp === OP.multiplyAdd || stage.colorOp === OP.lerp,
    alphaThree = stage.alphaOp === OP.multiplyAdd || stage.alphaOp === OP.lerp;
  return (
    is(stage.colorArg1) || is(stage.colorArg2) || (colorThree && is(stage.colorArg0)) ||
    (stage.alphaOp !== OP.disable && (is(stage.alphaArg1) || is(stage.alphaArg2) || (alphaThree && is(stage.alphaArg0))))
  );
}

// Coordinates turned by a texture transform: each register of the matrix gives one of the new coordinates.
const transformed = (coordinates, registers, vec4) => `${vec4}(${registers.map(register => `dot(${coordinates}, ${register})`).join(', ')})`;

// The vertex pipeline. values: { light(i, part) for part 'direction' (towards the light, world space) | 'diffuse' |
// 'specular', ambient, material(n) (0 diffuse, 1 ambient, 2 specular, 3 emissive, 4 power: vec4 expressions),
// textureTransform(n): stage n's as four vec4 expressions or null }.
// Writes oPos, oD0, oD1 and oT<n> (n under the stage count) as the translated vertex shaders do.
// `hasColor` is a bool expression: whether the vertex has a colour.
export function fixedVertexLines(state, values, wgsl, hasColor) {
  const vec4 = wgsl ? 'vec4f' : 'vec4',
    vec3 = wgsl ? 'vec3f' : 'vec3';
  const declare = (name, type, value) => (wgsl ? `let ${name}: ${type} = ${value};` : `${type} ${name} = ${value};`);
  const variable = (name, type, value) => (wgsl ? `var ${name}: ${type} = ${value};` : `${type} ${name} = ${value};`);
  const position = wgsl ? 'i.position' : 'position',
    normal = wgsl ? 'i.normal' : 'normal',
    uv = wgsl ? 'i.uv' : 'uv',
    camera = wgsl ? 'P.cameraPosition' : 'cameraPosition',
    clip = wgsl ? 'P.proj * P.view' : 'projectionMatrix * viewMatrix',
    normalMatrix = wgsl ? 'transpose(sw_inverse(sw_world))' : 'transpose(inverse(sw_world))';
  const lines = [
    declare('sw_ffWorld', vec4, `sw_world * ${vec4}(${position}, 1.0)`),
    `oPos = ${clip} * sw_ffWorld;`,
    declare('sw_ffNormal', vec3, `normalize((${normalMatrix} * ${vec4}(${normal}, 0.0)).xyz)`)
  ];
  // (sw_vertexColor is white for a vertex without a colour)
  const vertexDiffuse = 'sw_vertexColor';
  const colorOr = material => (wgsl ? `select(${material}, sw_vertexColor, ${hasColor})` : `(${hasColor} ? sw_vertexColor : ${material})`);
  if (state.lighting) {
    // (ColorVertex: a material colour from the vertex's diffuse colour where it has one; we have no specular colour)
    const source = (src, material) => (!state.colorVertex || src !== 1 ? material : colorOr(material));
    lines.push(
      declare('sw_ffDiffuseM', vec4, source(state.diffuseSource, values.material(0))),
      declare('sw_ffAmbientM', vec4, source(state.ambientSource, values.material(1))),
      declare('sw_ffSpecularM', vec4, source(state.specularSource, values.material(2))),
      declare('sw_ffEmissiveM', vec4, source(state.emissiveSource, values.material(3))),
      declare('sw_ffEye', vec3, `normalize(${camera} - sw_ffWorld.xyz)`),
      variable('sw_ffDiffuse', vec3, `${vec3}(0.0)`),
      variable('sw_ffSpecular', vec3, `${vec3}(0.0)`)
    );
    for (let i = 0; i < 3; i++) {
      const l = `(${values.light(i, 'direction')}).xyz`;
      lines.push(
        `{ ${wgsl ? 'let' : 'float'} sw_ndotl = dot(sw_ffNormal, ${l});`,
        `  if (sw_ndotl > 0.0) {`,
        `    sw_ffDiffuse += (${values.light(i, 'diffuse')}).rgb * sw_ndotl;`,
        state.specularEnable
          ? `    sw_ffSpecular += (${values.light(i, 'specular')}).rgb * pow(max(dot(sw_ffNormal, normalize(${l} + sw_ffEye)), 0.0), (${values.material(4)}).x);`
          : '',
        '  }',
        '}'
      );
    }
    lines.push(
      `oD0 = clamp(${vec4}(sw_ffEmissiveM.rgb + sw_ffAmbientM.rgb * (${values.ambient}).rgb + sw_ffDiffuseM.rgb * sw_ffDiffuse, sw_ffDiffuseM.a), ${vec4}(0.0), ${vec4}(1.0));`,
      `oD1 = clamp(${vec4}(sw_ffSpecularM.rgb * sw_ffSpecular, sw_ffSpecularM.a), ${vec4}(0.0), ${vec4}(1.0));`
    );
  } else lines.push(`oD0 = clamp(${vertexDiffuse}, ${vec4}(0.0), ${vec4}(1.0));`, `oD1 = ${vec4}(0.0);`);
  // (a shader pixel stage reads the coordinates as the first stage's are made, at least)
  const stages = Math.max(1, stageCount(state));
  for (let n = 0; n < stages; n++) {
    const stage = state.stages[n];
    const set = stage.texCoordIndex & 7,
      generation = stage.texCoordIndex & 0xffff0000;
    let c;
    if (generation === CAMERA_NORMAL) c = `${vec4}(sw_ffNormal, 1.0)`;
    else if (generation === CAMERA_POSITION) c = `${vec4}(sw_ffWorld.xyz, 1.0)`;
    else if (generation === CAMERA_REFLECTION || generation === SPHERE_MAP)
      c = `${vec4}(reflect(normalize(sw_ffWorld.xyz - ${camera}), sw_ffNormal), 1.0)`;
    else c = set === 0 ? `${vec4}(${uv}, 1.0, 0.0)` : `${vec4}(0.0, 0.0, 0.0, 1.0)`;
    const transform = stage.transformFlags ? values.textureTransform(n) : null;
    lines.push(`oT${n} = ${transform ? transformed(c, transform, vec4) : c};`);
  }
  return lines;
}

// The texture stage cascade: its colour in `current`. sample(n, coordinates) gives stage n's texture lookup;
// factor is the texture factor (a vec4 expression); `coordinate(n)` is the interpolated coordinate stage n reads.
export function fixedPixelLines(state, { sample, factor, coordinate, diffuse, specular }, wgsl) {
  const vec4 = wgsl ? 'vec4f' : 'vec4',
    vec3 = wgsl ? 'vec3f' : 'vec3';
  const variable = (name, value) => (wgsl ? `var ${name}: vec4f = ${value};` : `vec4 ${name} = ${value};`);
  const lines = [
    variable('sw_ffDiffuse', diffuse),
    variable('sw_ffSpecular', specular),
    variable('current', 'sw_ffDiffuse'),
    variable('sw_ffTemp', `${vec4}(0.0)`),
    variable('sw_ffTex', `${vec4}(0.0)`)
  ];
  const stages = stageCount(state);
  for (let n = 0; n < stages; n++) {
    const stage = state.stages[n];
    if (stage.colorOp === OP.bumpEnvMap || stage.colorOp === OP.bumpEnvMapLuminance) throw new Error('fixed function bump mapping');
    if (readsTexture(stage)) lines.push(`sw_ffTex = ${sample(n, coordinate(n))};`);
    const arg = a => {
      let x;
      switch (a & 0xf) {
        case ARG.diffuse: x = 'sw_ffDiffuse'; break;
        case ARG.current: x = 'current'; break;
        case ARG.texture: x = 'sw_ffTex'; break;
        case ARG.factor: x = factor; break;
        case ARG.specular: x = 'sw_ffSpecular'; break;
        case ARG.temp: x = 'sw_ffTemp'; break;
        default: throw new Error('fixed function texture argument ' + a);
      }
      if (a & ARG.alphaReplicate) x = `${vec4}((${x}).a)`;
      if (a & ARG.complement) x = `(${vec4}(1.0) - ${x})`;
      return x;
    };
    const op = (o, a0, a1, a2) => {
      const x = arg(a1),
        y = arg(a2);
      switch (o) {
        case OP.selectArg1: return x;
        case OP.selectArg2: return y;
        case OP.modulate: return `(${x} * ${y})`;
        case OP.modulate2x: return `(2.0 * ${x} * ${y})`;
        case OP.modulate4x: return `(4.0 * ${x} * ${y})`;
        case OP.add: return `(${x} + ${y})`;
        case OP.addSigned: return `(${x} + ${y} - ${vec4}(0.5))`;
        case OP.addSigned2x: return `(2.0 * (${x} + ${y} - ${vec4}(0.5)))`;
        case OP.subtract: return `(${x} - ${y})`;
        case OP.addSmooth: return `(${x} + ${y} - ${x} * ${y})`;
        case OP.blendDiffuseAlpha: return `mix(${y}, ${x}, sw_ffDiffuse.a)`;
        case OP.blendTextureAlpha: return `mix(${y}, ${x}, sw_ffTex.a)`;
        case OP.blendFactorAlpha: return `mix(${y}, ${x}, (${factor}).a)`;
        case OP.blendTextureAlphaPm: return `(${x} + ${y} * (1.0 - sw_ffTex.a))`;
        case OP.blendCurrentAlpha: return `mix(${y}, ${x}, current.a)`;
        case OP.preModulate: return x;
        case OP.modulateAlphaAddColor: return `(${x} + (${x}).a * ${y})`;
        case OP.modulateColorAddAlpha: return `(${x} * ${y} + ${vec4}((${x}).a))`;
        case OP.modulateInvAlphaAddColor: return `((1.0 - (${x}).a) * ${y} + ${x})`;
        case OP.modulateInvColorAddAlpha: return `((${vec4}(1.0) - ${x}) * ${y} + ${vec4}((${x}).a))`;
        case OP.dotProduct3: return `${vec4}(clamp(4.0 * dot((${x}).rgb - ${vec3}(0.5), (${y}).rgb - ${vec3}(0.5)), 0.0, 1.0))`;
        case OP.multiplyAdd: return `(${arg(a0)} + ${x} * ${y})`;
        case OP.lerp: return `mix(${y}, ${x}, ${arg(a0)})`;
        default: throw new Error('fixed function texture operation ' + o);
      }
    };
    const color = op(stage.colorOp, stage.colorArg0, stage.colorArg1, stage.colorArg2);
    const alpha = stage.alphaOp === OP.disable ? 'current' : op(stage.alphaOp, stage.alphaArg0, stage.alphaArg1, stage.alphaArg2);
    const target = (stage.resultArg & 0xf) === ARG.temp ? 'sw_ffTemp' : 'current';
    lines.push(`${target} = clamp(${vec4}((${color}).rgb, (${alpha}).a), ${vec4}(0.0), ${vec4}(1.0));`);
  }
  if (state.specularEnable) lines.push(`current = ${vec4}(clamp(current.rgb + sw_ffSpecular.rgb, ${vec3}(0.0), ${vec3}(1.0)), current.a);`);
  return lines;
}
