// A Starfighter battle on a thread of its own (sfbattlelink.js starts it): the battle (sfbattlehost.js), and when it
// steps.
import './workeroverlay.js';
import { db, loadGameData } from '../gamedata.js';
import { useEdition } from '../edition.js';
import { keepPositionsOnly } from '../alo.js';
import { loadMap } from '../ted.js';
import { BattleHost, buildBattle, loadFleetArt } from './sfbattlehost.js';
import { warmSolids } from './collmesh.js';
import { PortSession, THREAD_PEER, portLink } from './sfport.js';
import { BEAT_MS } from './sfpace.js';
import { ShotJobs } from './sfshotjobs.js';

keepPositionsOnly();

const TICK = 1 / 30;
const REPORT_EVERY = 30,
  BEHIND_MS = 100,
  // (ms at a time spent making the hull shapes between steps, while the Hangar counts down)
  WARM_MS = 8;

// Errors and warnings here go to the page too, for its log and a bug report.
const logText = v => (v instanceof Error ? v.stack || String(v) : String(v));
for (const level of ['error', 'warn']) {
  const own = console[level].bind(console);
  let told = 0;
  console[level] = (...a) => {
    own(...a);
    if (told++ < 200) postMessage({ k: 'log', level, text: a.map(logText).join(' ') });
  };
}

// The game data, loaded as soon as the thread starts (a spare thread, while the main menu is up: sfbattlelink.js
// spareBattleThread), then the fleets' art once the page starts loading its battle (prepare with its setup).
let prep = null,
  prepLanguage = null;
function prepare(m) {
  if (!prep || prepLanguage !== m.language) {
    prepLanguage = m.language;
    prep = loadGameData(() => {}, { language: m.language }).then(
      () => true,
      e => {
        console.warn('battle thread: early load', e);
        return false;
      }
    );
  }
  if (m.setup) prep = prep.then(ok => ok && loadFleetArt(m.setup).then(() => true, e => (console.warn('battle thread: fleet art', e), true)));
}

async function run(m) {
  // (no helper threads to look for targets ahead: a battle steps here as it does on the page)
  globalThis.SWR_NOJOBS = true;
  globalThis.SWR_PAGE_ROUTES = !!m.pageroutes;
  globalThis.SWR_SPAWN_ROUTE = port => postMessage({ k: 'spawnRoute', port }, [port]);
  // (the early load, unless it failed or read another language)
  if (!(prep && prepLanguage === m.language && (await prep))) await loadGameData(() => {}, { language: m.language });
  const map = m.map
    ? { ...m.map, objects: m.map.objects.map(o => ({ ...o, type: db.type(o.type) })).filter(o => o.type) }
    : await loadMap(m.mapFile);
  const built = await buildBattle(m, map, { warmLater: true }),
    host = new BattleHost(built, new PortSession(m.port, THREAD_PEER), { link: portLink(m.shots) });
  // (its shots are looked at by a few threads more, where they can share memory: sfshotjobs.js)
  if (!m.noshotjobs) built.world.shotJobs = ShotJobs.create((sh, n) => postMessage({ k: 'spawnShots', sh, n }));
  globalThis.battle = host; // (for the console, as the page has window.game)

  let pace = { run: false, speed: 1 },
    beat = 0,
    due = 0,
    lost = 0,
    timer = 0;
  const tick = () => {
    timer = 0;
    const now = performance.now();
    // (the page has paused the battle, or has stopped drawing it: sfpace.js)
    if (!pace.run || now - beat > BEAT_MS) return;
    for (let n = 0; n < 2 && due <= now; n++) {
      host.step();
      due += (TICK * 1000) / pace.speed;
      if (host.times.n < REPORT_EVERY) continue;
      const took = (REPORT_EVERY * TICK * 1000) / pace.speed;
      postMessage({ k: 'report', report: host.report(), rate: took / (took + lost) });
      lost = 0;
    }
    // (a battle that cannot keep up runs slower, rather than falling further and further behind, and its page with it)
    const late = performance.now() - BEHIND_MS - due;
    if (late > 0) {
      due += late;
      lost += late;
    }
    timer = setTimeout(tick, Math.max(0, due - performance.now()));
  };
  // The hull shapes shots and crashes meet (sim.js meshStepNormal), made between steps a few ms at a time, while the
  // Hangar counts down, rather than before the page may show the battle. (A shape not made yet when first met is made
  // then: the same shape, so the battle is the same either way.)
  const warm = built.warm.filter(Boolean).reverse(),
    warmStep = () => {
      const end = performance.now() + WARM_MS;
      while (warm.length && performance.now() < end) warmSolids([warm.pop()]);
      if (warm.length) setTimeout(warmStep, 1);
    };
  if (warm.length) setTimeout(warmStep, 1);
  onmessage = e => {
    const c = e.data;
    if (c.k === 'pace') {
      pace = { run: !!c.run, speed: c.speed || 1 };
      beat = performance.now();
      if (pace.run && !timer) {
        due = beat;
        timer = setTimeout(tick, 0);
      }
    } else if (c.k === 'skipOpening') host.skipOpening();
  };
  postMessage({ k: 'ready', players: host.net.playerRows(true) });
}

onmessage = e => {
  const m = e.data;
  if (m?.k === 'prep') {
    globalThis.SWR_BASE = m.base;
    useEdition(m.edition);
    prepare(m);
  }
  if (m?.k !== 'run') return;
  globalThis.SWR_BASE = m.base;
  useEdition(m.edition);
  run(m).catch(err => postMessage({ k: 'failed', why: String(err?.stack || err) }));
};
