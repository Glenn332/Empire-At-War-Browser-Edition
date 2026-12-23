import { parseXML } from '../xml.js';
import { fetchText } from '../vfs.js';

export const TACTICAL_CAMERA_DEFAULTS = Object.freeze({ near: 70, far: 7000, fadeBegin: 7000, fadeEnd: 7000 });

// Cinematic angles are horizontal. The tactical zoom correction does not apply to shots.
export function applyCinematicLens(camera, lens = TACTICAL_CAMERA_DEFAULTS, horizontal = 55) {
  const vertical = 360 / Math.PI * Math.atan(Math.tan(horizontal * Math.PI / 360) / camera.aspect);
  if (camera.near === lens.near && camera.far === lens.far && camera.fov === vertical) return;
  camera.near = lens.near;
  camera.far = lens.far;
  camera.fov = vertical;
  camera.updateProjectionMatrix();
}

function boundRadius(unit) {
  const box = unit.inst?.box;
  if (!box || box.isEmpty()) return 0;
  const { min, max } = box;
  const x = max.x - min.x, y = max.y - min.y, z = max.z - min.z;
  return Math.sqrt(x * x + y * y + z * z) * (unit.holder?.scale.x ?? unit.scale ?? 1) * 0.5;
}

// Far fading uses view depth, with the ground model radius subtracted. Near
// fading uses distance from the eye in all three dimensions, even off axis.
export function cinematicOpacity(unit, camera, lens) {
  if (!lens || (unit.type._excludeDistanceFade ??= unit.type.bool('Exclude_From_Distance_Fade'))) return 1;
  const view = camera.matrixWorldInverse.elements;
  const position = unit.holder?.position || unit;
  const depth = -(view[2] * position.x + view[6] * position.y + view[10] * position.z + view[14]);
  const land = !!unit.holder;
  const radius = boundRadius(unit);
  const farDepth = land ? depth - radius : depth;
  let opacity = 1;
  if (lens.fadeEnd !== -1 && lens.fadeEnd > lens.fadeBegin && farDepth > lens.fadeBegin)
    opacity = Math.max(0, (lens.fadeEnd - farDepth) / (lens.fadeEnd - lens.fadeBegin));
  const outer = land ? radius : radius * 0.5;
  if (outer > 0 && depth < camera.near + outer && depth > -camera.near - outer) {
    const distance = camera.position.distanceTo(position) - camera.near;
    const weight = Math.max(0, Math.min(1, (distance - (land ? outer * 0.5 : 0)) / (radius * 0.5)));
    const smooth = weight * weight * (3 - 2 * weight);
    opacity *= land ? smooth : 0.1 + 0.9 * smooth;
  }
  return opacity;
}

const fields = { Near_Clip: 'near', Far_Clip: 'far', Object_Fade_Begin: 'fadeBegin', Object_Fade_End: 'fadeEnd' };

export function parseTacticalCameraData(source) {
  const result = { ...TACTICAL_CAMERA_DEFAULTS };
  const visit = node => {
    if (node.tag === 'TacticalCamera' && node.attrs.Name === 'Unlocked') {
      for (const [tag, field] of Object.entries(fields)) {
        const value = parseFloat(node.val(tag));
        if (Number.isFinite(value)) result[field] = value;
      }
    }
    for (const child of node.children) visit(child);
  };
  visit(parseXML(source || ''));
  return Object.freeze(result);
}

export function parseTacticalCamera(source, name, defaults = {}) {
  const tags = {
    pitchDefault: 'Pitch_Default',
    pitchMin: 'Pitch_Min',
    pitchMax: 'Pitch_Max',
    pitchZoomedIn: 'Pitch_When_Zoomed_In',
    pitchZoomBegin: 'Pitch_Zoom_Begin_Fraction',
    yawDefault: 'Yaw_Default',
    fovDefault: 'Fov_Default',
    fovMin: 'Fov_Min',
    fovMax: 'Fov_Max',
    fovPerUnit: 'Fov_Per_Mouse_Unit',
    distDefault: 'Distance_Default',
    distMin: 'Distance_Min',
    distMax: 'Distance_Max',
    distPerUnit: 'Distance_Per_Mouse_Unit',
    nearClip: 'Near_Clip',
    farClip: 'Far_Clip',
    fadeBegin: 'Object_Fade_Begin',
    fadeEnd: 'Object_Fade_End'
  };
  const result = { ...defaults };
  const visit = node => {
    if (node.tag === 'TacticalCamera' && node.attrs.Name === name)
      for (const [field, tag] of Object.entries(tags)) {
        const value = parseFloat(node.val(tag));
        if (Number.isFinite(value)) result[field] = value;
      }
    for (const child of node.children) visit(child);
  };
  visit(parseXML(source || ''));
  return result;
}
const cameraFiles = new Map();
export function loadTacticalCamera(name, defaults) {
  if (!cameraFiles.has(name))
    cameraFiles.set(
      name,
      fetchText('Data/XML/TacticalCameras.xml')
        .catch(() => '')
        .then(source => parseTacticalCamera(source, name, defaults))
    );
  return cameraFiles.get(name);
}

let pending;
export function loadTacticalCameraData() {
  return (pending ??= fetchText('Data/XML/TacticalCameras.xml').then(parseTacticalCameraData));
}
