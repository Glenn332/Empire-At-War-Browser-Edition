// Starts the server with server.json, which the first start makes. What else is on the command line goes to the server.
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const beside = name => fileURLToPath(new URL(name, import.meta.url)),
  settings = beside('server.json'),
  needed = JSON.parse(readFileSync(beside('package.json'), 'utf8')).engines.node.replace(/\D/g, '');

if (parseInt(process.versions.node) < needed)
  console.error(`The server needs Node ${needed} or newer, and this is Node ${process.versions.node}. Get it from https://nodejs.org`);
else if (!existsSync(settings)) {
  copyFileSync(beside('server.example.json'), settings);
  console.log(`Your settings are in ${settings}`);
  console.log('Set gameFolder in it to the folder the game is installed in, and start the server again.');
} else {
  process.argv.splice(2, 0, '--config', settings);
  await import('./server/dedicated.mjs');
}
