import { mathFingerprint } from '../detmath.js';

// What this browser's math gives (detmath.js): players whose answers differ would see their battles drift apart, so a
// host lets in only players whose math agrees with its own.
let mathPrint = null;
export const browserMath = () => (mathPrint ??= mathFingerprint());
export const MATH_DIFFERS =
  "Your browser computes the game's math differently from the host's browser, so your battles would drift apart. Updating both browsers to their latest version (or both playing in the desktop app) should fix it.";

// Why a player's hello is turned away, or null to let them in. Leave version out where only the game data is compared.
export function helloRefusal(m, data, version) {
  if ((version !== undefined && m?.version !== version) || m?.data !== data)
    return "Your game version or game data differs from the host's.";
  if (m.math !== browserMath()) return MATH_DIFFERS;
  return null;
}
