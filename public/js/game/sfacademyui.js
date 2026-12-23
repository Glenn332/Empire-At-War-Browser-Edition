// Flight Academy's panel, on the pilot's page: over the flight view, the lesson being flown and the controls it teaches
// (the pilot's own keys, or the controller's buttons when they fly with one), and nothing else to do until it is done.
// In a part whose controls are locked, one not taught yet does nothing (keybinds.js setActionGate). The lessons are
// sfacademylessons.js; the battle side is sfacademy.js.

import { setActionGate } from './keybinds.js';
import { LESSONS, LOCKABLE, PART_LESSONS, KEY_OPEN, KEY_CLOSE, canDo, controlName, lessonText, lessonTextFor } from './sfacademylessons.js';
import { hangarAccent } from './sfhangar.js';

export { LESSONS, KEY_OPEN, KEY_CLOSE, controlName, lessonText };

// A lesson's text as HTML: the control names in bold.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const lessonHtml = words =>
  words
    .replace(/[&<>"]/g, ch => ESC[ch])
    // (a line breaks after a separator, never before it)
    .replaceAll(' · ', '\u00a0· ')
    .replaceAll(KEY_OPEN, '<b>')
    .replaceAll(KEY_CLOSE, '</b>');

// The pace between lessons: a lesson stays up at least MIN_SHOW seconds before its task can count, stays up marked done
// for DONE_HOLD seconds, and the panel is then away for GAP seconds before the next one.
const MIN_SHOW = 2,
  DONE_HOLD = 2.5,
  GAP = 1.2;
// The panel scales with the window's height (--u), on a solid backing so it reads over anything behind it. It stays up
// when the pilot turns the flight HUD off: the lessons are not part of the HUD.
const CSS = `
#sfAcademy{--u:clamp(1px,calc(100vh / 1080),2.2px);position:fixed;left:50%;top:13%;transform:translateX(-50%);
z-index:30;pointer-events:none;width:min(calc(1000 * var(--u)),80vw);box-sizing:border-box;
padding:calc(16 * var(--u)) calc(30 * var(--u)) calc(18 * var(--u));background:rgba(4,7,12,.93);
border:calc(1.5 * var(--u)) solid var(--acc,#e88b72);border-left-width:calc(6 * var(--u));border-radius:calc(3 * var(--u));
box-shadow:0 0 calc(24 * var(--u)) rgba(0,0,0,.75);font-family:inherit;color:#eef3f8;text-align:left;letter-spacing:.06em;
text-shadow:0 1px 2px #000}
#sfAcademy .step{font-size:calc(15 * var(--u));opacity:.75}
#sfAcademy .title{font-size:calc(30 * var(--u));color:var(--acc,#e88b72);margin:calc(3 * var(--u)) 0 calc(8 * var(--u))}
#sfAcademy .text{font-size:calc(21 * var(--u));line-height:1.45;height:calc(2 * 1.45 * 21 * var(--u));overflow:hidden}
#sfAcademy .text b{font-weight:800;color:#fff;white-space:nowrap}
#sfAcademy.done .title::after{content:'  ·  DONE';opacity:.8}`;

// The panel keeps one size: its text gets smaller, down to TEXT_MIN of its size, until it fits in TEXT_LINES lines.
const TEXT_LINES = 2,
  TEXT_MIN = 0.7;
function fitText(el) {
  el.style.fontSize = '';
  const base = parseFloat(getComputedStyle(el).fontSize) || 21;
  for (let f = 1; f >= TEXT_MIN; f -= 0.05) {
    el.style.fontSize = `calc(${(21 * f).toFixed(2)} * var(--u))`; // (still right when the window changes size)
    if (el.scrollHeight <= Math.ceil(base * f * 1.45 * TEXT_LINES) + 2) return;
  }
}

export class AcademyLessons {
  constructor(ui) {
    this.ui = ui;
    this.part = ui.world?.starfighterMode?.academyPart || null;
    this.lessons = PART_LESSONS[this.part?.id] || LESSONS;
    this.at = -1; // the lesson being flown (index into this.lessons), -1 before the pilot is out of their jump
    this.state = {};
    this.unlocked = new Set();
    this.shown = 0; // seconds the current lesson has been up
    this.doneFor = 0; // seconds since its task was done (it stays up a moment marked done)
    this.el = null;
    if (!this.part || this.part.locked) setActionGate(id => !LOCKABLE.has(id) || this.unlocked.has(id));
  }

  // The lesson's context: the pilot's craft and controls, the target ship, the battle.
  context() {
    const ui = this.ui,
      world = ui.world,
      mode = world?.starfighterMode,
      sq = ui.direct,
      lead = sq && (sq.isSquad ? sq.fighters.find(f => !f.dead) : sq);
    if (!mode || !lead || !ui.flightInput) return null;
    return { ui, world, mode, lead, fi: ui.flightInput, target: mode.academyParts().target };
  }

  update(dt) {
    const ui = this.ui;
    if (ui.world?.winner || this.over) return this.dispose();
    const c = this.context();
    if (!c || ui.sfCutscene || c.lead.hyper) return this.show(false);
    if (this.at < 0) this.begin(0, c);
    // (while the game is paused, no lesson's clock runs: its time on screen, its done mark, the gap after it)
    if (ui.game.paused) dt = 0;
    const L = this.lessons[this.at],
      s = this.state;
    this.track(c, dt);
    // (its key was taken off while it was up)
    if (!s.complete && !this.gap && !canDo(L, !!c.fi.usingGamepad)) return this.begin(this.at + 1, c);
    // (between two lessons the panel is away for a moment)
    if (this.gap > 0) {
      this.gap -= dt;
      if (this.gap > 0) return this.show(false);
      // (drawn from the next frame on: a lesson can put the pilot in another craft)
      return this.begin(this.at + 1, c);
    }
    this.shown += dt;
    // (a task done counts once, and only after the lesson has been up long enough to read)
    if (!s.complete && (L.wait ? this.shown >= L.wait : !!L.done?.(c, s) && this.shown >= MIN_SHOW)) {
      s.complete = true;
      if (!L.wait) ui.game.audio?.play?.('GUI_Button_Press_2_SFX');
    }
    if (s.complete) {
      this.doneFor += dt;
      if (L.finish) {
        L.finish(c);
        return this.dispose();
      }
      if (this.doneFor >= (L.wait ? 0 : DONE_HOLD)) {
        this.gap = GAP;
        // (the last lesson of an endless part: the panel is done, the flying goes on)
        if (this.at === this.lessons.length - 1) this.over = true;
        return this.show(false);
      }
    }
    this.draw(c, !!s.complete && !L.wait);
  }

  // What the lessons count over time: how far the nose has turned, how long the pilot has rolled each way and boosted.
  track(c, dt) {
    const s = this.state,
      L = c.lead;
    if (this.last?.of === L) {
      let dh = (L.heading || 0) - this.last.h;
      if (dh > Math.PI) dh -= 2 * Math.PI;
      if (dh < -Math.PI) dh += 2 * Math.PI;
      const dp = (L.pitch || 0) - this.last.p;
      if (dh > 0) s.yawL = (s.yawL || 0) + dh;
      else s.yawR = (s.yawR || 0) - dh;
      if (dp > 0) s.up = (s.up || 0) + dp;
      else s.down = (s.down || 0) - dp;
    }
    this.last = { of: L, h: L.heading || 0, p: L.pitch || 0 };
    const roll = this.ui.ctl?.roll || 0;
    if (roll > 0.4) s.left = (s.left || 0) + dt;
    if (roll < -0.4) s.right = (s.right || 0) + dt;
    if ((c.fi.boostVisual || 0) > 0.3) s.boost = (s.boost || 0) + dt;
    if ((this.ui.levelTimer || 0) > 0) s.levelled = true;
    if ((this.ui.torpedoLockTimer || 0) >= 2) s.locked = true;
  }

  // Whether lesson `L` is one for this craft, and for the controls this pilot has.
  has(L, c) {
    return (!L.needs || !!L.needs(c)) && canDo(L, !!c.fi.usingGamepad);
  }

  // Starts lesson `i`, skipping any this craft has nothing for.
  begin(i, c) {
    while (i < this.lessons.length - 1 && !this.has(this.lessons[i], c)) i++;
    this.at = i;
    this.state = {};
    this.shown = this.doneFor = this.gap = 0;
    const L = this.lessons[i];
    for (const id of L.unlock || []) this.unlocked.add(id);
    L.start?.(c, this.state);
  }

  show(on) {
    if (this.el) this.el.style.display = on ? '' : 'none';
  }

  draw(c, done) {
    if (typeof document === 'undefined') return;
    if (!this.el) {
      if (!document.getElementById('sfAcademyCss')) {
        const st = document.createElement('style');
        st.id = 'sfAcademyCss';
        st.textContent = CSS;
        document.head.appendChild(st);
      }
      this.el = document.createElement('div');
      this.el.id = 'sfAcademy';
      this.el.innerHTML = '<div class="step"></div><div class="title"></div><div class="text"></div>';
      this.el.style.setProperty('--acc', hangarAccent(this.ui.player?.team?.factionName || this.ui.player?.factionName));
      document.body.appendChild(this.el);
    }
    // (lessons are numbered among those this craft has, without the welcome and the end)
    const L = this.lessons[this.at],
      pad = !!c.fi.usingGamepad,
      // (numbered among the lessons with a task: the timed ones, welcome, HUD and end, are not counted)
      flown = this.lessons.filter(l => !l.wait && (l === L || this.has(l, c))),
      count = flown.length,
      n = flown.indexOf(L) + 1;
    // (the text is made each frame, so a key rebound or a switch between controller and keys shows at once)
    const words = lessonTextFor(L, c, pad),
      key = `${this.at}|${done}|${words}`;
    this.show(true);
    if (this.drawn !== key) {
      this.drawn = key;
      const [step, title, text] = this.el.children;
      step.textContent = L.wait ? '' : `LESSON ${n} OF ${count}`;
      title.textContent = typeof L.title === 'function' ? L.title(c) : L.title;
      text.innerHTML = lessonHtml(words);
      this.el.classList.toggle('done', done);
      fitText(text);
    }
  }

  dispose() {
    if (!this.part || this.part.locked) setActionGate(null);
    this.el?.remove();
    this.el = null;
  }
}

