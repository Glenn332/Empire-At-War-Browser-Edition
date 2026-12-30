// Whether the Node that runs here is new enough for a build, which says what it needs as in ">=24".
const major = needed => parseInt(String(needed ?? '').replace(/\D+/, '')) || 0;

export const isNodeEnough = needed => parseInt(process.versions.node) >= major(needed);
export const nodeAdvice = (what, needed) =>
  `${what} needs Node ${major(needed)} or newer, and this is Node ${process.versions.node}. Get it from https://nodejs.org`;
