// Where each craft of a squadron flies on its leader.

// Finger-Four / V-formation 3D offset in leader-local coordinates (x: forward, y: right, z: up).
export function fingerFourOffset(index, spacingScale = 1.0) {
  if (index <= 0) return { x: 0, y: 0, z: 0 };
  const side = index & 1 ? 1 : -1;
  const rank = Math.ceil(index / 2);
  const back = (-rank * 75 - (index === 2 ? 25 : 0)) * spacingScale;
  const lat = side * (rank * 70 + (index >= 3 ? 30 : 0)) * spacingScale;
  const vert = (index & 1 ? 1 : -1) * (rank * 26) * spacingScale;
  return { x: back, y: lat, z: vert };
}

// Computes 3D wingman slot offset in leader-local coordinates (x: forward, y: right, z: up)
// for formation shape: 0 = Sword (line), 1 = Daggers (pairs), 2 = Shield (vertical 2D plane), 3 = Patrol (echelon).
export function formationOffset(index, count, formation = 1, spacingScale = 1.0) {
  if (index <= 0) return { x: 0, y: 0, z: 0 };
  const sc = spacingScale;
  if (formation === 0) {
    return { x: -index * 72 * sc, y: 0, z: index * 24 * sc };
  }
  if (formation === 2) {
    if (count === 5) {
      const R = 78 * sc;
      const a = (index * Math.PI * 2) / 5;
      return { x: 0, y: Math.sin(a) * R, z: (Math.cos(a) - 1) * R };
    }
    const cols = Math.max(2, Math.ceil(Math.sqrt(Math.max(1, count))));
    const col = index % cols;
    const row = Math.floor(index / cols);
    return { x: 0, y: col * 72 * sc, z: -row * 62 * sc };
  }
  if (formation === 3) {
    const side = index & 1 ? 1 : -1;
    const rank = Math.ceil(index / 2);
    return { x: -rank * 65 * sc, y: side * rank * 55 * sc, z: 0 };
  }
  const pair = Math.floor(index / 2);
  const isWing = (index & 1) === 1;
  if (pair === 0) {
    return { x: -44 * sc, y: 52 * sc, z: -10 * sc };
  }
  const side = pair & 1 ? -1 : 1;
  const baseBack = -pair * 92 * sc;
  const baseLat = side * (86 + (pair - 1) * 44) * sc;
  const baseZ = pair * 16 * sc;
  if (!isWing) return { x: baseBack, y: baseLat, z: baseZ };
  return { x: baseBack - 40 * sc, y: baseLat + side * 44 * sc, z: baseZ - 10 * sc };
}
