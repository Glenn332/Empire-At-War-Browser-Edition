// The planet selection marker takes the colour of the planet's owner as its light scale: that colours what the
// material reflects (Diffuse, or Color on an additive mesh), while its Emissive and Specular keep their own colours. So a
// part that glows by itself, like the ruler some mods put beside the planet, stays white whoever owns the planet.
const TINTED_UNIFORMS = ['diffuse', 'lightScale'];

// A copy of `material` that can be tinted without colouring other models drawn with the same material.
export function tintableMaterial(material) {
  const copy = material.clone();
  for (const name in material.uniforms) if (!TINTED_UNIFORMS.includes(name)) copy.uniforms[name] = material.uniforms[name];
  copy.userData.untintedDiffuse = copy.uniforms.diffuse?.value.clone();
  return copy;
}

export function tintMaterial(material, [red, green, blue]) {
  const { lightScale, diffuse } = material.uniforms;
  // (a material drawn with a mod's own effect takes the light scale itself)
  if (lightScale) lightScale.value.set(red, green, blue, 1);
  else if (diffuse) {
    diffuse.value.copy(material.userData.untintedDiffuse);
    diffuse.value.r *= red;
    diffuse.value.g *= green;
    diffuse.value.b *= blue;
  }
}
