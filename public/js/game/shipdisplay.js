import { db } from '../gamedata.js';
import { loadModel, STEALTH } from '../model.js';

// Decorative ships and the inspector use the undamaged hull and all of
// the pieces normally supplied by the ship's live hardpoints.
export function intact(model) {
  for (const [name, mesh] of model.meshByName || []) {
    if (/BLAST|GIRDER|SHADOW|COLLISION|^SHIELD$/i.test(name) || STEALTH.test(name)) mesh.visible = false;
  }
  return model;
}

export function attachParts(model, type, color) {
  const parts = [];
  for (const name of type.list('HardPoints')) {
    const part = db.hardpoint(name);
    const file = part?.str('Model_To_Attach');
    if (!file) continue;
    const bone = model.bone(part.str('Attachment_Bone')) || model.bone(part.str('Collision_Mesh'));
    if (!bone) continue;
    parts.push(
      loadModel(file, { teamColor: color })
        .then(attachment => {
          if (!attachment?.root) return null;
          bone.add(intact(attachment).root);
          bone.updateMatrixWorld(true);
          return file;
        })
        .catch(() => null)
    );
  }
  return Promise.all(parts);
}
