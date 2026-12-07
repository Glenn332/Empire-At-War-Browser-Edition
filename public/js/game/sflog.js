// The flight code's log ([SBF], for starfighter flight).
// Logs to console and stores a bounded ring buffer on globalThis.__sbfLogs for diagnostics.

const MAX_LOGS = 500;
const LEVELS = { trace: 0, info: 1, warn: 2, error: 3, off: 4 };
const lastByKey = new Map();

function getLevel() {
  // Warnings and errors by default: the info lines (AI decisions, flight state) ran to hundreds a minute in a big battle.
  // Set globalThis.__sbfLogLevel = 'info' (or 'trace') in the console to see them.
  const lv = globalThis.__sbfLogLevel || 'warn';
  return LEVELS[lv] ?? LEVELS.info;
}

function pushEntry(level, tag, msg, data) {
  const buf = (globalThis.__sbfLogs ||= []);
  buf.push({
    t: typeof performance !== 'undefined' ? Math.round(performance.now()) : Date.now(),
    level,
    tag,
    msg,
    data
  });
  if (buf.length > MAX_LOGS) buf.shift();
}

export function sbfLog(tag, msg, data) {
  if (getLevel() > LEVELS.info) return;
  pushEntry('info', tag, msg, data);
  if (data !== undefined) console.log(`[SBF:${tag}] ${msg}`, data);
  else console.log(`[SBF:${tag}] ${msg}`);
}

export function sbfTrace(tag, msg, data) {
  if (getLevel() > LEVELS.trace) return;
  pushEntry('trace', tag, msg, data);
  if (data !== undefined) console.debug(`[SBF:${tag}] ${msg}`, data);
  else console.debug(`[SBF:${tag}] ${msg}`);
}

export function sbfWarn(tag, msg, data) {
  if (getLevel() > LEVELS.warn) return;
  pushEntry('warn', tag, msg, data);
  if (data !== undefined) console.warn(`[SBF:${tag}] ${msg}`, data);
  else console.warn(`[SBF:${tag}] ${msg}`);
}

export function sbfError(tag, msg, data) {
  if (getLevel() > LEVELS.error) return;
  pushEntry('error', tag, msg, data);
  if (data !== undefined) console.error(`[SBF:${tag}] ${msg}`, data);
  else console.error(`[SBF:${tag}] ${msg}`);
}

// Logs at most once per `intervalMs` for a given `key`.
export function sbfThrottle(key, intervalMs, tag, msg, data) {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const prev = lastByKey.get(key) ?? -Infinity;
  if (now - prev < intervalMs) return;
  if (lastByKey.size > 256) lastByKey.clear();
  lastByKey.set(key, now);
  sbfLog(tag, msg, data);
}
