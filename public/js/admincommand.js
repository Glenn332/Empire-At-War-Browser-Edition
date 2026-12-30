// The "admin" console command: logs in to a dedicated server and sends it what an admin types.
import { addCommand } from './aidebug.js';
import { serverConsole } from './serverconsole.js';

const COMMANDS = [
  'login',
  'help',
  'players',
  'pause',
  'resume',
  'speed',
  'kick',
  'ban',
  'bans',
  'unban',
  'say',
  'end',
  'save',
  'shutdown',
  'logout'
];
const isLogin = line => /^\s*admin\s+login\s/i.test(line);

async function runAdmin([name = 'help', ...words], print) {
  const desk = serverConsole();
  if (!desk) return print('admin is for games on a dedicated server: join one first');
  if (name.toLowerCase() !== 'login') return print(await desk.command([name, ...words].join(' ')));
  if (!words.length) return print('admin login takes the admin password of the server');
  print(await desk.login(words.join(' ')));
}

addCommand(
  'admin',
  'login <password> | <command>',
  'dedicated servers: log in as an admin, then pause, speed, kick, ban and more (admin help)',
  runAdmin,
  args => (args.length ? [] : COMMANDS),
  isLogin
);
