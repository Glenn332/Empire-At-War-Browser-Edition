// How a mod's craft and their lights look in the Starfighter modes (ours). A mod's models are made for a camera far
// above them: at a pilot's distance some lights are larger than the craft that carries them, and some hulls are lit to
// plain white. A source (sffactions.js) says how much smaller an effect is drawn there (effectScale), and how a craft's
// hull is toned and what color its engines burn (craftLooks: by model file, { tone, fill, glow, engine }).
import { SF_SOURCES, sfSource } from './sffactions.js';

const model = type => type?.str('Space_Model_Name') || '';
const source = () => SF_SOURCES[sfSource()];

// How large the effect on a ship or craft is drawn, of its own size.
export function effectScale(name) {
  return source()?.effectScale?.find(([re]) => re.test(name))?.[1] ?? 1;
}

export function craftLook(type) {
  if (type._sfLook === undefined) type._sfLook = source()?.craftLooks?.find(([re]) => re.test(model(type)))?.[1] || null;
  return type._sfLook;
}

// Tones a craft's hull: `tone` is the share of the light its plates return, `fill` the share of the map's softer fill
// lights (as `tone` if not given), `glow` the share of their own light.
// Materials are shared by the craft of a model, so each is marked as it is done. The craft's model, and the mod's own
// shader on it, can come after the craft itself, so a craft is looked at again until the shader is there.
const toned = new WeakSet();
const looks = new WeakMap();
const TRIES = 600;
export function toneCraft(u) {
  if (toned.has(u)) return;
  const look = u.isFighter && craftLook(u.type);
  const tries = (looks.get(u) || 0) + 1;
  if (!look || look.tone === undefined || tries > TRIES) return void toned.add(u);
  looks.set(u, tries);
  u.obj?.traverse(o => {
    for (const m of [o.material].flat()) {
      const U = m?.uniforms;
      if (!U || m.userData.additive) continue;
      if (m.userData.modEffect && U.lightScale) toned.add(u);
      else if (!U.diffuse?.value?.isColor || !U.emissive) continue;
      if (toned.has(U)) continue;
      toned.add(U);
      if (U.lightScale) {
        U.lightScale.value.set(look.tone, look.tone, look.tone, 1);
        // (its light scale is for the sun alone: the fill lights, all that reach a hull with the sun ahead of it, are toned apart)
        U.sw_vc?.state?.toneFill(look.fill ?? look.tone);
      }
      else {
        U.diffuse.value.multiplyScalar(look.tone);
        U.emissive.value.multiplyScalar(look.glow ?? 1);
        U.specular?.value?.multiplyScalar(look.tone);
      }
    }
  });
}
