// Hosts multiplayer games without a page: node server/dedicated.mjs --config server.json (see server/README.md).
// The game runs in a process of its own, started again after a crash or a finished campaign.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOST = fileURLToPath(new URL('./host.mjs', import.meta.url)),
  // (frames.mjs gives every game a window of its own)
  // (without the compilation cache, which would keep the code of games that are over)
  NODE_OPTIONS = ['--experimental-vm-modules', '--disable-warning=ExperimentalWarning', '--no-compilation-cache'],
  QUICK = 30000,
  LONGEST_WAIT = 60000;
let child = null,
  stopping = false,
  failures = 0;

function start() {
  const started = Date.now();
  child = spawn(process.execPath, [...NODE_OPTIONS, HOST, ...process.argv.slice(2)], { stdio: 'inherit' });
  child.on('exit', code => {
    if (stopping) process.exit(0);
    failures = code && Date.now() - started < QUICK ? failures + 1 : 0;
    if (failures > 5) {
      console.error('The server keeps failing as it starts. It is not tried again.');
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
start();
