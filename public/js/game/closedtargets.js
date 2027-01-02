// Ships and hardpoints a mode's script closes for a while: nobody can target them, but what hits them hits as always.
// Fleet.Set_Defense asks for it with Targetable and Targets. With Open_Hardpoints it opens those their files protect: they
// can be targeted and destroyed like others. A page that only draws the battle is told it in the flags of the unit's row and
// in the state of the hardpoint (spacerecord.js).
export const CLOSED_FLAG = 1024;
const WORKS = 1;
const CLOSED = 2;
const UNPROTECTED = 4;

function closeTarget(target, field, isClosed) {
  if (!!target.isClosed === isClosed) return;
  if (isClosed) target.wasTargetable = target[field];
  target.isClosed = isClosed;
  target[field] = !isClosed && target.wasTargetable;
}

export const closeShip = (ship, isClosed) => closeTarget(ship, 'targetableUnit', isClosed);

// Only these hardpoints can be targeted, or all of them again without a list.
export function openHardpoints(ship, open) {
  for (const part of ship.hardpoints) closeTarget(part, 'canBeAimedAt', !!open && !open.includes(part));
}

// Lets a hardpoint be targeted and destroyed that its file protects, or protects it again.
export function unprotectPart(part, isOpen) {
  if (!!part.byFile === isOpen) return;
  const aimable = part.isClosed ? 'wasTargetable' : 'canBeAimedAt';
  if (isOpen) {
    part.byFile = { destroyable: part.destroyable, aimable: part[aimable] };
    part.destroyable = part[aimable] = true;
    if (part.unit) part.unit.hpDriven = true;
  } else {
    part.destroyable = part.byFile.destroyable;
    part[aimable] = part.byFile.aimable;
    part.byFile = null;
  }
}

// Whether those who choose by themselves can go for this hardpoint, or stay with it.
export const canAimAt = part => part.alive && !part.isClosed;

export const closedFlag = ({ isClosed }) => (isClosed ? CLOSED_FLAG : 0);
export const stateOf = ({ alive, isClosed, byFile }) => (alive ? WORKS : 0) | (isClosed ? CLOSED : 0) | (byFile ? UNPROTECTED : 0);
export const worksIn = state => !!(state & WORKS);

export function takeHardpointState(part, state) {
  closeTarget(part, 'canBeAimedAt', !!(state & CLOSED));
  unprotectPart(part, !!(state & UNPROTECTED));
}
