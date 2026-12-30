// Hosts multiplayer games without a page: node server/dedicated.mjs --config server.json (see server/README.md).
// The game runs in a process of its own, started again after a crash or a finished campaign.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOST = fileURLToPath(new URL('./host.mjs', import.meta.url)),
  // (frames.mjs gives every game a window of its own)
  // (without the compilation cache, which would keep the code of games that are over)
  NODE_OPTIONS = ['--experimental-vm-modules', '--disable-warning=ExperimentalWarning', '--no-compilation-cache'],
  // (a run that fails sooner has not got to look for a newer build: updates.mjs)
  SHORT = 10 * 60 * 1000,
  MOST_FAILURES = 5,
  LONGEST_WAIT = 60000,
  // (what host.mjs ends with when the server is to stay down)
  SHUT_DOWN = 3,
  WRONG_SETTINGS = 4,
  // (for start.mjs, which gets the newer build)
  UPDATE = 5;
let child = null,
  stopping = false,
  failures = 0,
  hadPlayers = false;

function start() {
  const started = Date.now();
  child = spawn(process.execPath, [...NODE_OPTIONS, HOST, ...process.argv.slice(2)], {
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    env: { ...process.env, DEDICATED_HAD_PLAYERS: hadPlayers ? '1' : '' }
  });
  // (a server that shuts down once everyone has left still knows after a new start that someone was there)
  child.on('message', message => (hadPlayers ||= message === 'player'));
  child.on('exit', code => {
    if (stopping || code === SHUT_DOWN) process.exit(0);
    if (code === WRONG_SETTINGS || code === UPDATE) process.exit(code);
    failures = code && Date.now() - started < SHORT ? failures + 1 : 0;
    if (failures > MOST_FAILURES) {
      console.error(`The server failed ${failures} times in a row`);
      process.exit(1);
    }
    setTimeout(start, code ? Math.min(LONGEST_WAIT, 1000 * 2 ** failures) : 1000);
  });
}

for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    stopping = true;
    child?.kill(signal);
  });
// (ended together with what started it: start.mjs, and this for host.mjs)
process.once('disconnect', () => process.exit(0));
start();
