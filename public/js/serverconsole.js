// This page's line to the admin desk of a dedicated server (server/admins.mjs). It belongs to the page that holds the
// connection, and the frames a game opens reach it through their parents.
import { startRoomLogin } from './roompassword.js';
import { ownLine } from './ownlabels.js';

// (a conquest may take a while to save)
const LONGEST_ANSWER = 20000,
  NO_ANSWER = 'No answer. Only dedicated servers have admins.';

// The game the player is in now: the battle of a campaign, else the game itself.
function shownGame() {
  const game = window.game;
  return game?.mpBattles?.current?.frame?.contentWindow?.game ?? game;
}

function showNotice(text) {
  const game = shownGame(),
    battlefront = game?.shooter ?? game?.spaceShooter;
  if (battlefront) battlefront.announce(text);
  else game?.message?.(text);
}

export class ServerConsole {
  constructor(session) {
    this.session = session;
    this.isAdmin = false;
    this.asked = 0;
    this.waiting = new Map();
    session.on('message', (from, message) => from === 0 && message?.k === 'admin' && this.receive(message));
  }

  receive({ r, ...answer }) {
    if (typeof answer.notice === 'string') return showNotice(ownLine(answer.notice.slice(0, 300)));
    this.waiting.get(r)?.(answer);
    this.waiting.delete(r);
  }

  ask(question) {
    const r = ++this.asked;
    return new Promise(resolve => {
      this.waiting.set(r, resolve);
      setTimeout(() => {
        this.waiting.delete(r);
        resolve({ text: NO_ANSWER });
      }, LONGEST_ANSWER);
      this.session.send(0, { k: 'admin', r, ...question });
    });
  }

  // Both return what the server says to it.
  async login(password) {
    const attempt = await startRoomLogin(password),
      { challenge, text } = await this.ask({ login: attempt.login });
    if (!challenge) return text;
    return this.heed(await this.ask({ proof: attempt.finish(challenge) }));
  }

  async command(line) {
    return this.heed(await this.ask({ line }));
  }

  heed({ admin, text }) {
    if (admin !== undefined) this.isAdmin = admin;
    return text;
  }
}

export function openServerConsole(session) {
  window.serverConsole = new ServerConsole(session);
}

// The one of this page or of the pages around this frame, while its connection is up.
export function serverConsole() {
  for (let page = globalThis.window; page; page = page.parent) {
    if (page.serverConsole) return page.serverConsole.session.closing ? null : page.serverConsole;
    if (page.parent === page) return null;
  }
  return null;
}

// The game's own pause and speed controls, pressed by an admin. Returns whether this player is one.
export function askAsAdmin(line) {
  const desk = serverConsole();
  if (!desk?.isAdmin) return false;
  desk.command(line);
  return true;
}
