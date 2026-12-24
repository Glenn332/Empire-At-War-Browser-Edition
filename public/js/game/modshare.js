// What the Lua scripts of mods show in a multiplayer game. The scripts run on the host's machine only, so nobody else needs
// the mod and the scripts cannot make two machines disagree. Each player is sent the HUD, screens and lines meant for
// them, and what they click goes back to the host, which takes it only for a screen that player was shown.
import { rateGate } from '../net.js';
import { showModeHud, viewerOf } from './modehud.js';
import { showModeScreen } from './modescreens.js';
import { acceptedInput, cleanElement, cleanScreen, packScreen, inputsOf } from './modescreendata.js';

const SEND_EVERY_MS = 100;
const CLICK_BURST = 20,
  CLICKS_PER_SECOND = 10;
const TEXT_LIMIT = 2000;
const MOST_ENTRIES = 5000;
const meant = (player, reader) => player === undefined || player === reader;
const listOf = value => (Array.isArray(value) ? value.slice(0, MOST_ENTRIES) : []);

export class ModShare {
  constructor(game) {
    this.game = game;
    this.hud = new Map();
    this.screens = new Map();
    this.peers = new Map();
    this.link = null;
    this.clicks = rateGate(CLICK_BURST, CLICKS_PER_SECOND);
    this.sentAt = -Infinity;
    this.timer = 0;
  }

  // link: host (whether this machine runs the scripts), seat(peer) the player a peer plays, or undefined for someone who
  // only watches, person(peer) which of the people it is where several play one side, and send(peer, message).
  connect(link) {
    this.link = link;
  }

  get guest() {
    return !!this.link && !this.link.host;
  }

  // ---- on the host ----

  // A player's page listens from now on.
  join(peer) {
    if (!this.link?.host || this.peers.has(peer)) return;
    this.peers.set(peer, { hud: new Map(), screens: new Map() });
    this.bringUpToDate(peer);
  }

  leave(peer) {
    this.peers.delete(peer);
  }

  showHud(elements) {
    this.hud = new Map(
      elements.map(({ player, ...element }) => [[element.owner, element.kind, element.id].join(':'), { player, element, text: JSON.stringify(element) }])
    );
    this.changed();
  }

  showScreen(mode, id, data, player, person) {
    const key = mode + ':' + id;
    if (data) this.screens.set(key, { mode, id, data, player, person, text: JSON.stringify(data), inputs: inputsOf(data) });
    else this.screens.delete(key);
    this.changed();
  }

  say(text, player, good) {
    if (!this.link?.host) return;
    for (const peer of this.peers.keys()) if (meant(player, this.link.seat(peer))) this.link.send(peer, { k: 'modSay', text, good });
  }

  // A script may change its HUD many times a second. The others get the latest at an even pace.
  changed() {
    if (!this.peers.size || this.timer) return;
    const wait = this.sentAt + SEND_EVERY_MS - performance.now();
    if (wait <= 0) return this.publish();
    this.timer = setTimeout(() => {
      this.timer = 0;
      this.publish();
    }, wait);
  }

  publish() {
    this.sentAt = performance.now();
    for (const peer of this.peers.keys()) this.bringUpToDate(peer);
  }

  bringUpToDate(peer) {
    const seat = this.link.seat(peer),
      sees = screen => meant(screen.player, seat) && meant(screen.person, this.link.person?.(peer)),
      sent = this.peers.get(peer),
      hud = [],
      hudGone = [],
      screens = [];
    for (const [key, { player, element, text }] of this.hud) {
      if (!meant(player, seat) || sent.hud.get(key) === text) continue;
      sent.hud.set(key, text);
      hud.push([key, element]);
    }
    for (const key of [...sent.hud.keys()])
      if (!this.hud.has(key) || !meant(this.hud.get(key).player, seat)) {
        sent.hud.delete(key);
        hudGone.push(key);
      }
    for (const [key, screen] of this.screens) {
      const { mode, id, data, text } = screen;
      if (!sees(screen) || sent.screens.get(key)?.text === text) continue;
      sent.screens.set(key, { mode, id, text });
      screens.push([mode, id, packScreen(data)]);
    }
    for (const [key, { mode, id }] of [...sent.screens])
      if (!this.screens.has(key) || !sees(this.screens.get(key))) {
        sent.screens.delete(key);
        screens.push([mode, id, null]);
      }
    if (hud.length || hudGone.length || screens.length) this.link.send(peer, { k: 'modShow', hud, hudGone, screens });
  }

  clicked(peer, { mode, n, values }) {
    const seat = this.link.seat(peer),
      person = this.link.person?.(peer);
    if (seat === undefined || !this.peers.has(peer) || !Number.isSafeInteger(n) || !this.clicks(peer)) return;
    for (const screen of this.screens.values()) {
      if (screen.mode !== mode || !screen.inputs.has(n) || !meant(screen.player, seat) || !meant(screen.person, person)) continue;
      if (acceptedInput(screen.inputs.get(n), values)) this.game.runModeInput(mode, n, values, seat, person);
      return;
    }
  }

  // ---- on the other machines ----

  show({ hud, hudGone, screens }) {
    for (const [key, element] of listOf(hud).filter(Array.isArray)) {
      const shown = cleanElement(element);
      if (shown) this.hud.set(String(key), shown);
    }
    for (const key of listOf(hudGone)) this.hud.delete(key);
    if (listOf(hud).length || listOf(hudGone).length) showModeHud(this.game, [...this.hud.values()]);
    for (const [mode, id, data] of listOf(screens).filter(Array.isArray)) showModeScreen(this.game, String(mode), String(id), data ? cleanScreen(data) : null);
  }

  // True when the message was one of these.
  receive(peer, message) {
    if (!this.link || typeof message?.k !== 'string' || !message.k.startsWith('mod')) return false;
    if (this.link.host) {
      if (message.k !== 'modClick') return false;
      this.clicked(peer, message);
      return true;
    }
    if (message.k === 'modShow') this.show(message);
    else if (message.k === 'modSay') this.game.showModeLine(String(message.text ?? '').slice(0, TEXT_LIMIT), typeof message.good === 'boolean' ? message.good : undefined);
    else return false;
    return true;
  }

  dispose() {
    clearTimeout(this.timer);
    this.timer = 0;
    this.peers.clear();
    this.link = null;
  }
}

export const shareOf = game => (game.modShare ||= new ModShare(game));

// What every kind of game does with what its scripts show: this page takes its part, the other players theirs. The game
// brings runModeInput(mode, number, values, player, person) and showModeLine(text, good).
const personAt = game => (game.galactic ? game.localPid : undefined);
export const modePage = {
  modeHud(elements) {
    showModeHud(this, elements);
    shareOf(this).showHud(elements);
  },
  modeScreen(mode, id, data, player, person) {
    if (meant(player, viewerOf(this)) && meant(person, personAt(this))) showModeScreen(this, mode, id, data);
    shareOf(this).showScreen(mode, id, data, player, person);
  },
  modeMessage(text, player, good) {
    if (meant(player, viewerOf(this))) this.showModeLine(text, good);
    shareOf(this).say(text, player, good);
  },
  // The player used an element of a script's screen.
  modeInput(mode, number, values) {
    const share = shareOf(this);
    if (share.guest) share.link.send(0, { k: 'modClick', mode, n: number, values });
    else this.runModeInput(mode, number, values, viewerOf(this), personAt(this));
  }
};
