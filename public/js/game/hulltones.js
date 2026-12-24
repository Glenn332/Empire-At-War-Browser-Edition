// Darker or lighter hulls for craft, from <Hull_Tones> in <Battle_Effects>: some models are lit to plain white up close.
// Craft with the same model share their materials, which outlive the battle, so each is changed once and put back at the
// end. Only values of the materials change, not how they are drawn.
import { rowFor } from './effectrows.js';

// A model and the effect of its mod can come after the craft itself; it is looked at again this many times.
const MOST_LOOKS = 600;

export class HullTones {
  constructor(rows) {
    this.rows = rows;
    this.byType = new Map();
    this.looks = new WeakMap();
    this.done = new WeakSet();
    this.changed = new Map(); // the values of a material and what puts them back
  }

  toneOf(type) {
    let tone = this.byType.get(type);
    if (tone === undefined) this.byType.set(type, (tone = rowFor(this.rows, type.str('Space_Model_Name').toUpperCase()) || null));
    return tone;
  }

  unit(unit) {
    if (this.done.has(unit)) return;
    const tone = unit.isFighter && this.toneOf(unit.type),
      looks = (this.looks.get(unit) || 0) + 1;
    if (!tone || looks > MOST_LOOKS) {
      this.done.add(unit);
      return;
    }
    this.looks.set(unit, looks);
    unit.obj?.traverse(({ material }) => {
      for (const one of Array.isArray(material) ? material : [material]) if (one?.uniforms && !one.userData.additive && this.change(one, tone)) this.done.add(unit);
    });
  }

  // True for a material that has the effect of its mod, after which nothing more is to come.
  change({ uniforms, userData }, { tone, fill, glow }) {
    const isOfMod = !!userData.modEffect && !!uniforms.lightScale;
    if (this.changed.has(uniforms) || (!isOfMod && !(uniforms.diffuse?.value?.isColor && uniforms.emissive?.value?.isColor))) return isOfMod;
    if (isOfMod) {
      const light = uniforms.lightScale.value,
        before = light.clone(),
        state = uniforms.sw_vc?.state;
      light.set(before.x * tone, before.y * tone, before.z * tone, before.w);
      // that is for the sun alone: the softer lights, which are all a hull has with the sun ahead, go apart
      state?.toneFill(fill);
      this.changed.set(uniforms, () => {
        light.copy(before);
        state?.toneFill(1);
      });
      return true;
    }
    const colors = [[uniforms.diffuse.value, tone], [uniforms.emissive.value, glow]];
    if (uniforms.specular?.value?.isColor) colors.push([uniforms.specular.value, tone]);
    const before = colors.map(([color]) => color.clone());
    for (const [color, share] of colors) color.multiplyScalar(share);
    this.changed.set(uniforms, () => colors.forEach(([color], index) => color.copy(before[index])));
    return false;
  }

  dispose() {
    for (const putBack of this.changed.values()) putBack();
    this.changed.clear();
  }
}
