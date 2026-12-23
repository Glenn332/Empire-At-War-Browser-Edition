import { hostMenu } from './game/sfhost.js';

const KEY = 'swr.game';

export const EDITIONS = [
  { id: 'foc', name: 'Forces of Corruption' },
  { id: 'eaw', name: 'Empire at War' }
];

// A worker has no localStorage: the page hands its edition over (spaceprobe.js) and the worker sets it here.
let given = null;
export function useEdition(id) {
  given = id === 'eaw' ? 'eaw' : id ? 'foc' : null;
}

export function edition() {
  if (hostMenu()) return 'foc'; // (in a mod folder this build is Starfighter Command alone, which needs the expansion)
  if (given) return given;
  try {
    return localStorage.getItem(KEY) === 'eaw' ? 'eaw' : 'foc';
  } catch {
    return 'foc';
  }
}

export function setEdition(id) {
  try {
    if (id === 'eaw') localStorage.setItem(KEY, 'eaw');
    else localStorage.removeItem(KEY);
  } catch {}
}

export const expansion = () => edition() !== 'eaw';
