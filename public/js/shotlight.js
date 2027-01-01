// The light of shots and explosions on units (Cinematic Lighting). It only fills up the room a surface has
// left below full brightness, so a pale hull in the sun keeps its panel lines while a dark side still lights up.
// Our own addition: the original game has no such lights.
const FULL_LIGHT = '1.3';
const LEAST_ROOM = '0.12';

export const SHOT_LIGHT_GLSL = `
vec3 limitShotLight(vec3 shotLight, vec3 otherLight) {
  float room = max(${FULL_LIGHT} - max(otherLight.r, max(otherLight.g, otherLight.b)), ${LEAST_ROOM});
  return shotLight * min(1.0, room / max(max(shotLight.r, max(shotLight.g, shotLight.b)), 0.001));
}`;

export const SHOT_LIGHT_WGSL = `
fn limitShotLight(shotLight: vec3f, otherLight: vec3f) -> vec3f {
  let room = max(${FULL_LIGHT} - max(otherLight.r, max(otherLight.g, otherLight.b)), ${LEAST_ROOM});
  return shotLight * min(1.0, room / max(max(shotLight.r, max(shotLight.g, shotLight.b)), 0.001));
}`;
