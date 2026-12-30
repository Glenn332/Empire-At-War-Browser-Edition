// The dedicated server that players can download. Each site offers the one made with its own build (tools/build-server.mjs),
// so what tells players about it asks first whether there is one.
import { SITE } from './deploy.js';
import { inApp } from './platform.js';

const FEED = 'server/latest.json',
  GUIDE = 'dedicated-server.html';

/** The server this site offers, { build, url, size }, or null. */
export async function offeredServer() {
  try {
    const answer = await fetch(FEED, { cache: 'no-store' });
    if (!answer.ok) return null;
    const { build, file, size } = await answer.json();
    return build && file ? { build, size, url: new URL(file, new URL(FEED, location.href)).href } : null;
  } catch {
    return null;
  }
}

/** The page that explains it, or null where there is no server to get. The app sends its player to the site it is from. */
export async function serverGuide() {
  if (inApp()) return `${SITE}/${GUIDE}`;
  return (await offeredServer()) ? new URL(GUIDE, location.href).href : null;
}

export const serverSize = ({ size }) => `${(size / 1048576).toFixed(1)} MB`;
