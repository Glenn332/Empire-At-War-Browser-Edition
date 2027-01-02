// The scoreboard of a mod's own, for a mode with <Score_Screen>: a Lua script that draws it on every player's page after
// the battle, and while a player holds the key for it (the action Scoreboard of <Flight_Keys>). The script draws and asks;
// who did what (scoretally.js), the maps on offer, the votes and the next battle (nextbattle.js) stay with the game. The
// game's own screen takes over if the script has an error.
import { releaseCanvas } from '../canvasrelease.js';
import { cleanName } from '../net.js';
import { NextBattle } from './nextbattle.js';
import { absent, PageCanvas } from './pagecanvas.js';
import { bookOf, loadNote, saveNote } from './pagenotes.js';
import { loadPageScripts } from './pagescripts.js';
import { rowsFrom, ScoreTally } from './scoretally.js';
import { moduleName } from './scriptfiles.js';

const TELL_EVERY = 1000; // between the rows the host sends, in ms
const KEEP_KEYS = /^(Escape|F\d+)$/;
const ACTION = 'Scoreboard';
const LOOK = 'position:fixed;inset:0;width:100%;height:100%;display:none;z-index:';

export class ScoreScreen extends PageCanvas {
  static async create(shooter, mode) {
    const script = moduleName(mode.scoreScreen.script),
      screen = new ScoreScreen(shooter, mode, script, ...(await loadPageScripts([script])));
    if (screen.runs) return screen;
    screen.dispose();
    return null;
  }

  constructor(shooter, mode, script, fengari, sources) {
    super(script);
    this.shooter = shooter;
    this.book = bookOf(mode, script);
    this.tally = this.isHost ? new ScoreTally(shooter) : null;
    this.sentRows = [];
    this.toldAt = -Infinity;
    this.result = null;
    this.heldKey = false;
    this.wasShown = false;
    this.drawing = 0;
    this.next = new NextBattle(shooter, mode, () => (this.drawnAt = -Infinity));
    this.canvas.style.cssText = LOOK + '310;pointer-events:none';
    document.body.append(this.canvas);
    this.onKeyDown = event => this.pressed(event);
    this.onKeyUp = event => this.released(event);
    this.onBlur = () => (this.heldKey = false);
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    window.addEventListener('blur', this.onBlur);
    this.onLeave = () => this.left();
    window.addEventListener('pagehide', this.onLeave);
    this.start('Scoreboard', fengari, sources, () => ({ Score_Screen: this.object() }));
  }

  get isHost() {
    return !this.shooter.game.netClient;
  }

  // After the battle.
  get isOpen() {
    return !!this.result;
  }

  get isUp() {
    return this.runs && this.canvas.style.display === 'block';
  }

  get menuIsOpen() {
    return !!this.shooter.game.menus?.open;
  }

  get listens() {
    return this.runs && this.isOpen && !this.menuIsOpen;
  }

  // ---- when it shows ----

  // Every frame of the battle.
  frame() {
    if (this.isOpen) return;
    this.tellRows();
    const shown = this.runs && !this.menuIsOpen && (this.heldKey || this.shooter.keys.has(ACTION));
    this.canvas.style.display = shown ? 'block' : 'none';
    if (shown) this.drawWith('Draw_Scores');
  }

  // The battle is over. next goes on to the summary of the game, as after any battle.
  open(won, next) {
    if (this.isOpen) return;
    this.wasShown = true;
    // the battle goes on behind the screen, but no longer counts
    this.result = { won, next, time: this.shooter.world.time, rows: this.tally?.rows(this.seats()), values: new Map(this.shooter.game.modeDisplay?.values) };
    this.shooter.endEl = this.canvas;
    this.shooter.unlockPointer();
    this.tellRows(true);
    this.canvas.style.cssText = LOOK + '320';
    this.canvas.style.display = 'block';
    this.next.open();
    this.drawnAt = -Infinity;
    this.redraw();
  }

  redraw() {
    if (!this.isOpen || this.next.disposed) return;
    this.drawForHeadset();
    this.drawing = requestAnimationFrame(() => this.redraw());
  }

  // The player goes without having seen the result, once: the script can still keep what they did.
  left() {
    if (this.wasShown || !this.runs) return;
    this.wasShown = true;
    if (this.scripts.defines(this.script, 'On_Left')) this.call('On_Left', this.shooter.hasWon);
  }

  // (a browser may not ask the window for frames while a VR headset is on, which then asks for the picture itself)
  drawForHeadset() {
    if (this.isOpen && !this.next.disposed && !this.menuIsOpen) this.drawWith('Draw_Result');
  }

  // Back to the screen of the game after an error of the script.
  stopped() {
    const { result, shooter } = this;
    this.hide();
    if (!result) return;
    this.next.dispose();
    shooter.endEl = null;
    shooter.showEnd(result.won, result.next);
  }

  hide() {
    cancelAnimationFrame(this.drawing);
    this.result = null;
    this.canvas.style.display = 'none';
  }

  dispose() {
    this.left();
    this.hide();
    this.next.dispose();
    releaseCanvas(this.canvas);
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('pagehide', this.onLeave);
  }

  // ---- keys ----

  pressed(event) {
    if (this.shooter.typing(event) || KEEP_KEYS.test(event.code)) return;
    if (this.listens) {
      if (this.key(event.code)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }
  }

  // On the deploy screen, where the flight keys do nothing else.
  hold(code) {
    if (this.isOpen || this.shooter.flightKeys?.of(code) !== ACTION) return false;
    this.heldKey = true;
    return true;
  }

  released(event) {
    if (this.shooter.flightKeys?.of(event.code) === ACTION) this.heldKey = false;
  }

  // ---- between the pages ----

  seats() {
    const { game, net } = this.shooter,
      own = { peer: 0, name: cleanName(net?.cfg.name || game.human.name || '', 'You'), team: game.human.team };
    if (!net) return [own];
    return [own, ...[...net.peers].filter(peer => net.seatOf(peer)).map(peer => ({ peer, name: net.peerName(peer), team: net.playerOf(peer).team }))];
  }

  rows() {
    if (!this.tally) return this.sentRows;
    return this.result?.rows || this.tally.rows(this.seats());
  }

  tellRows(now = false) {
    const { net } = this.shooter,
      time = performance.now();
    if (!this.tally || !net?.peers?.size || (!now && time < this.toldAt + TELL_EVERY)) return;
    this.toldAt = time;
    const message = { k: 'ss-score', r: rowsFrom(this.rows()) };
    for (const peer of net.peers) net.session.send(peer, message);
  }

  // A message of the host; true when it was for the scoreboard.
  receive(message) {
    if (message.k !== 'ss-score') return this.next.receive(message);
    this.sentRows = rowsFrom(message.r);
    this.drawnAt = -Infinity;
    return true;
  }

  // ---- what the script knows and can do ----

  extraPen() {
    return { Draw_Map: (number, x, y, width, height) => this.drawMap(number, x, y, width, height) };
  }

  // The picture of a map on offer, cut to fill the box; false while there is none.
  drawMap(number, x, y, width, height) {
    const picture = this.next.pictures.get(this.next.cards[Math.round(number) - 1]?.map);
    if (!picture || !(width > 0 && height > 0)) return false;
    const fill = Math.max(width / picture.width, height / picture.height),
      across = width / fill,
      down = height / fill;
    this.pen.context.drawImage(picture, (picture.width - across) / 2, (picture.height - down) / 2, across, down, x, y, width, height);
    return true;
  }

  object() {
    const { next } = this,
      { game } = this.shooter;
    return {
      __wrap: true,
      __name: 'Score_Screen',
      Get_State: () => this.state(),
      Get_Pilots: () => this.pilots(),
      Get_Record: () => this.shooter.ownRecord,
      Get_Cards: () => next.cards.map((card, index) => ({ Number: index + 1, Map: card.map, Name: next.titleOf(card.map), Setting: card.setting, Votes: next.counts[index] || 0 })),
      Get_Value: name => (this.result?.values || game.modeDisplay?.values)?.get(String(name)),
      Vote: number => this.isOpen && next.vote(Math.round(number) - 1),
      Swap_Sides: () => this.isOpen && next.swapSides(),
      Launch: () => this.isOpen && next.launch(),
      Play_Again: () => this.isOpen && next.playAgain(),
      Leave: () => this.leave(),
      Save: (name, value) => saveNote(this.book, name, value),
      Load: name => loadNote(this.book, name),
      __missing: absent
    };
  }

  pilots() {
    const me = this.isHost ? 0 : this.shooter.net?.session.id,
      own = this.shooter.game.human?.team?.id;
    return this.rows().map(row => ({
      Name: row.name, Is_Person: row.peer >= 0, Is_You: row.peer >= 0 && row.peer === me, Is_Own_Side: row.team === own,
      Kills: row.kills, Assists: row.assists, Deaths: row.deaths, Hardpoints: row.hardpoints, Score: row.score
    }));
  }

  state() {
    const { next, shooter } = this,
      { ours, theirs } = shooter.sides();
    return {
      Time: this.result?.time ?? shooter.world.time,
      Is_Over: this.isOpen,
      Is_Won: this.isOpen ? !!this.result.won : undefined,
      Is_Watching: !!(shooter.game.observer || shooter.game.setup?.shooterNet?.spectator),
      Side: ours.join(' + '),
      Enemy: theirs.join(' + '),
      Mode: shooter.screens.label('Mode_Name') || undefined,
      Is_Multiplayer: next.isShared,
      Is_Host: next.isHost,
      Is_Host_Gone: next.hostGone,
      Can_Choose: next.canChoose,
      Left: next.left,
      Vote: next.mine < 0 ? undefined : next.mine + 1,
      Is_Swapping: next.swap,
      Has_Pad: shooter.pad.active,
      Is_In_Headset: !!shooter.r?.headset,
      Pointer: this.pointer.area || undefined
    };
  }

  // To the main menu; from a battle of a campaign back to it.
  leave() {
    if (!this.isOpen) return;
    const { next } = this.result;
    if (this.next.canChoose) return this.next.leave();
    this.hide();
    this.next.dispose();
    next?.();
  }
}
