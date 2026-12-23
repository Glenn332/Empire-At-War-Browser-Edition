// Whether this build is a mod folder of another Browser Edition. The host serves it as it is from <host>/mods/<name>/ and
// opens it as a page of its own. The two share one origin, so the browser's storage too. sw.js reads its scope the same way.

// The host's folder for a build served from `base` (https://x/ for https://x/mods/starfighter/), or null outside a mod
// folder. It comes from the build's own address, origin and all, so the way back can only lead to the same site.
export function hostOf(base) {
  const u = new URL(base),
    path = /^https?:$/.test(u.protocol) && /^(\/(?:.*\/)?)mods\/[^/]+\/$/.exec(u.pathname)?.[1];
  return path ? u.origin + path : null;
}

const HOST = hostOf(new URL('../../', import.meta.url));

// The host's folder, or '' when this build is a site of its own. What only a server answers is asked from there.
export const HOST_FOLDER = HOST || '';

// The host's menu, or null when this build is a site of its own.
export const hostMenu = () => (HOST === null ? null : HOST + 'play.html');

// Added to the name of a store the host's page also writes, where the two builds must not take each other's.
export const OWN_STORE = HOST === null ? '' : '-starfighter';
