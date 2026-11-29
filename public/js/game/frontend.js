import { db } from '../gamedata.js';
import { MenuArtwork } from './menuartwork.js';
import { openCampaignMenu } from './campaignmenu.js';
import { openMainCampaignMenu, suggestTutorial, tutorialSuggested, markTutorialSuggested } from './storycampaignmenu.js';
import { TacticalMovies } from './tacticalmovies.js';
import { tutorialFinished } from './tutorialprofile.js';
import { loadDialogs } from './dialogs.js';

const PANEL = { cls: 'front', stretch: true };

// The options column gains a Tweaks button. Empire at War draws the button pads into its panel art
// (MenuBack_overlay_panel_6button) with no spare pad, so there Tweaks takes the pad of Mods Options, which this
// edition never enables. Forces of Corruption buttons draw their own pads on a plain panel, so there everything above
// Back moves up one step and Tweaks sits above Back.
function optionsColumn(def, frameBackground) {
  const controls = def?.controls || [];
  const buttons = controls.filter(c => /^IDC_MAIN_OPTIONS_|^IDC_OK_MAIN$/.test(c.id) && /PUSHBUTTON/.test(c.kind)).sort((a, b) => a.y - b.y);
  const back = buttons.find(c => c.id === 'IDC_OK_MAIN') || { id: 'IDC_OK_MAIN', x: 265, y: 706, w: 236, h: 21 };
  const above = buttons.filter(c => c.y < back.y).at(-1);
  const step = above ? back.y - above.y : 36;
  const mods = buttons.find(c => c.id === 'IDC_MAIN_OPTIONS_MODS');
  if (mods && /_\d+button\./i.test(frameBackground || '')) {
    const tweaks = { x: mods.x, y: mods.y, w: mods.w, h: mods.h, skin: mods.id };
    return { tweaks, placed: new Map(), replaces: mods.id };
  }
  const tweaks = { x: back.x, y: back.y - step, w: back.w, h: back.h, skin: back.id };
  const moved = controls.filter(c => c.id !== back.id && c.id !== 'IDC_MENU_PETRO_LOGO' && c.y < back.y);
  return { tweaks, placed: new Map(moved.map(c => [c.id, { ...c, y: c.y - step }])), replaces: null };
}

export class FrontEnd {
  constructor(game, { skirmish, instant, sandbox, leave, start, multiplayer }) {
    this.game = game;
    this.menus = game.menus;
    this.skirmish = skirmish;
    this.instant = instant;
    this.sandbox = sandbox;
    this.leave = leave;
    this.start = start;
    this.openLobbies = multiplayer;
    this.depth = 0;
    this.onKey = e => {
      const top = this.menus.stack[this.menus.stack.length - 1];
      if (e.code === 'Escape' && !this.menus.listening && this.menus.stack.length > 1 && top.veil.style.display !== 'none') {
        e.stopPropagation();
        this.menus.pop();
      }
    };
  }

  async open() {
    const m = this.menus;
    if (!(await m.ready)) return false;
    const o = (this.overlay = document.createElement('div'));
    o.id = 'frontOverlay';
    document.body.appendChild(o);
    this.artwork = new MenuArtwork(o);
    await this.artwork.refresh();
    addEventListener('keydown', this.onKey, true);
    return this.main();
  }
  dispose() {
    this.artwork?.dispose();
    this.overlay?.remove();
    removeEventListener('keydown', this.onKey, true);
  }

  async screen(id, hide = [], opts = {}) {
    const dlg = await this.menus.push(id, { ...PANEL, ...opts });
    if (!dlg) return null;
    for (const c of ['IDC_MENU_PETRO_LOGO', ...hide]) dlg.show(c, false);
    dlg.on('IDC_MENU_CREDITS', () => this.credits(dlg));
    return dlg;
  }

  credits(dlg) {
    if (this.rolling) return;
    const g = this.game,
      overlay = document.getElementById('frontOverlay'),
      show = on => {
        for (const d of this.menus.stack) d.veil.style.display = on ? '' : 'none';
        if (overlay) overlay.style.display = on ? '' : 'none';
      };
    g.audio?.unlock?.();
    show(false);
    g.audio?.stopMusic?.();
    const movies = (g.tacticalMovies ||= new TacticalMovies(g, { missing: new Map() }));
    movies.canvas.style.zIndex = '90';
    this.rolling = true;
    const back = () => {
      this.rolling = false;
      show(true);
      if (g.music) {
        g.music.mode = '';
        g.setMusic?.('ambient');
      }
    };
    movies.play('Credits', { loop: true, skippable: true });
    movies.onFinish = back;
  }

  async main() {
    const dlg = await this.screen('IDD_MAIN_MENU_DIALOG', ['IDC_MAIN_MENU_PLAY_DEMO']);
    if (!dlg) return false;
    dlg.on('IDC_MAIN_MENU_TUTORIAL', () => this.campaign(dlg, true));
    dlg.on('IDC_MAIN_MENU_MULTIPLAYER', () => this.multiplayer());
    dlg.on('IDC_MAIN_MENU_SINGLE_PLAYER_GAMES', () => this.single());
    dlg.on('IDC_LOAD_GAME_MAIN', () => this.menus.load());
    dlg.on('IDC_OPTIONS', () => this.options());
    dlg.on('IDC_MAIN_MENU_EXIT2', () => this.leave());
    return true;
  }

  // Extra single player modes this edition adds below Skirmish Battles: Instant Battle and Sandbox.
  extraModes() {
    return [
      this.instant && { id: 'IDC_INSTANT_BATTLE_BUTTON', label: 'Instant Battle', open: this.instant },
      this.sandbox && { id: 'IDC_SANDBOX_BUTTON', label: 'Sandbox', open: this.sandbox }
    ].filter(Boolean);
  }

  async single() {
    const modes = this.extraModes();
    const def = modes.length ? (await loadDialogs())?.dialogs.get('IDD_SINGLE_PLAYER_GAMES_MENU_DIALOG') : null,
      slots = def ? extraSlots(def, modes.length) : null;
    const dlg = await this.screen(
      'IDD_SINGLE_PLAYER_GAMES_MENU_DIALOG',
      ['IDC_HINT_LIST', 'IDC_DEBUG_LOAD_SKIRMISH_MAP_BUTTON'],
      slots
        ? { extra: modes.map((mode, i) => ({ kind: 'PUSHBUTTON', text: '', id: mode.id, fontOf: 'IDC_SKIRMISH_GAMES_BUTTON', ...slots[i], style: '' })) }
        : {}
    );
    if (!dlg) return;
    dlg.on('IDC_NEW_CAMPAIGN_BUTTON', () => this.newCampaign(dlg));
    dlg.on('IDC_CUSTOM_CAMPAIGN_BUTTON', () => this.campaign(dlg));
    const show = on => {
      dlg.veil.style.display = on ? '' : 'none';
      const o = document.getElementById('frontOverlay');
      if (o) o.style.display = on ? '' : 'none';
    };
    dlg.on('IDC_SKIRMISH_GAMES_BUTTON', async () => {
      show(false);
      const ok = await this.skirmish(() => show(true)).catch(() => false);
      if (!ok) show(true);
    });
    dlg.on('IDC_BACK_BUTTON_MAIN', () => this.menus.pop());
    if (slots) {
      this.stackBelowSkirmish(dlg, modes);
      for (const mode of modes) {
        dlg.setText(mode.id, mode.label);
        dlg.on(mode.id, () => this.runMode(mode, show));
      }
    } else modes.forEach((mode, i) => this.extraEntry(dlg, mode, i, modes.length, show));
  }

  // The added buttons take Back's place one under another, each on a copy of Back's pad from the panel art, and Back
  // moves to the bottom.
  stackBelowSkirmish(dlg, modes) {
    const back = dlg.ctl('IDC_BACK_BUTTON_MAIN'),
      first = dlg.ctl(modes[0].id),
      bg = dlg.el.querySelector('.dlg-bg');
    if (!back || !first || !bg) return;
    const bx = parseFloat(back.style.left),
      by = parseFloat(back.style.top),
      bw = parseFloat(back.style.width),
      bh = parseFloat(back.style.height),
      pad = 8;
    const padAt = top => {
      const copy = document.createElement('div');
      copy.className = 'dlg-bg';
      Object.assign(copy.style, {
        position: 'absolute',
        left: bx - pad + 'px',
        top: top - pad + 'px',
        width: bw + 2 * pad + 'px',
        height: bh + 2 * pad + 'px',
        backgroundImage: bg.style.backgroundImage,
        backgroundSize: bg.style.width + ' ' + bg.style.height,
        backgroundPosition: `${pad - bx}px ${pad - by}px`,
        backgroundRepeat: 'no-repeat'
      });
      bg.after(copy);
    };
    // the rows below Back's own pad get copies of it; Back itself goes to the last row
    const rowStep = parseFloat(first.style.top) - by;
    const rows = modes.map((_, i) => by + i * rowStep);
    const backTop = by + modes.length * rowStep;
    for (const top of [...rows.slice(1), backTop]) padAt(top);
    modes.forEach((mode, i) => {
      const own = dlg.ctl(mode.id);
      if (!own) return;
      for (const k of ['left', 'width', 'height']) own.style[k] = back.style[k];
      for (const k of ['--up', '--over', '--down', '--off']) {
        const v = back.style.getPropertyValue(k);
        if (v) own.style.setProperty(k, v);
      }
      own.style.backgroundImage = back.style.backgroundImage;
      own.style.top = rows[i] + 'px';
    });
    back.style.top = backTop + 'px';
  }

  async runMode(mode, show) {
    this.game.audio.unlock();
    show(false);
    const ok = await mode.open(() => show(true)).catch(e => {
      console.warn(mode.label, e);
      return false;
    });
    if (!ok) show(true);
  }

  // Without room below Skirmish Battles in a column of equal buttons, the column moves up a step for each added one.
  extraEntry(dlg, mode, index, count, show) {
    const box = id => dlg.def.controls.find(c => c.id === id);
    const skirmish = box('IDC_SKIRMISH_GAMES_BUTTON'),
      back = box('IDC_BACK_BUTTON_MAIN');
    if (!skirmish || !back) return;
    const ys = ['IDC_NEW_CAMPAIGN_BUTTON', 'IDC_CUSTOM_CAMPAIGN_BUTTON', 'IDC_SKIRMISH_GAMES_BUTTON']
      .map(box)
      .filter(Boolean)
      .map(c => c.y)
      .sort((a, b) => a - b);
    const gaps = ys.slice(1).map((y, i) => y - ys[i]).filter(d => d > 0),
      gap = gaps.length ? Math.min(...gaps) : back.y - skirmish.y,
      room = Math.max(0, Math.floor((back.y - skirmish.y) / gap) - 1),
      lift = Math.max(0, count - room);
    if (index === 0 && lift)
      for (const id of ['IDC_STATIC_OPTIONS', 'IDC_NEW_CAMPAIGN_BUTTON', 'IDC_CUSTOM_CAMPAIGN_BUTTON', 'IDC_SKIRMISH_GAMES_BUTTON']) {
        const c = box(id),
          e = dlg.ctl(id);
        if (c && e) e.style.top = c.y - lift * gap + 'px';
      }
    const y = skirmish.y - lift * gap + (index + 1) * gap;
    this.menus.extra(dlg, 'IDC_SKIRMISH_GAMES_BUTTON', mode.label, skirmish.x, y, skirmish.w, () => this.runMode(mode, show));
  }

  async multiplayer() {
    const dlg = await this.screen('IDD_MULTIPLAYER_DIALOG');
    if (!dlg) return;
    const go = kind => {
      this.game.audio.unlock();
      this.openLobbies(kind);
    };
    dlg.on('IDC_MULTIPLAYER_INTERNET_BUTTON', () => go('internet'));
    dlg.on('IDC_MULTIPLAYER_LAN_BUTTON', () => go('lan'));
    dlg.enable('IDC_MAIN_OPTIONS_NETWORK', false);
    dlg.on('IDC_OK_MAIN', () => this.menus.pop());
  }

  async options() {
    const dialogs = await loadDialogs();
    const column = optionsColumn(dialogs?.dialogs.get('IDD_MAIN_OPTIONS_DIALOG'), dialogs?.textures.get('IDD_MAIN_OPTIONS_DIALOG')?.get('Frame_Background'));
    const dlg = await this.screen('IDD_MAIN_OPTIONS_DIALOG', [], {
      extra: [{ kind: 'PUSHBUTTON', text: '', ...column.tweaks, id: 'IDC_MAIN_OPTIONS_TWEAKS', style: '' }],
      adjust: c => column.placed.get(c.id) || null
    });
    if (!dlg) return;
    if (column.replaces) dlg.ctl(column.replaces).hidden = true;
    dlg.setText('IDC_MAIN_OPTIONS_TWEAKS', 'Tweaks');
    dlg.on('IDC_MAIN_OPTIONS_TWEAKS', () => this.menus.tweaks());
    dlg.on('IDC_MAIN_OPTIONS_KEYBOARD', () => this.menus.keyboard());
    dlg.enable('IDC_MAIN_OPTIONS_MODS', false);
    dlg.on('IDC_MAIN_OPTIONS_AUDIO', () => this.menus.audio());
    dlg.on('IDC_MAIN_OPTIONS_VIDEO', () => this.menus.video());
    dlg.on('IDC_MAIN_OPTIONS_GAMEPLAY', () => this.menus.gameplay());
    dlg.on('IDC_OK_MAIN', () => this.menus.pop());
  }

  async newCampaign(parent) {
    if (!tutorialSuggested()) {
      markTutorialSuggested();
      const answer = await suggestTutorial();
      if (answer === 'yes') return this.campaign(parent, true);
      if (answer !== 'no' && answer !== null) return;
    }
    const overlay = document.getElementById('frontOverlay');
    const show = on => {
      parent.veil.style.display = on ? '' : 'none';
      if (overlay) overlay.style.display = on ? '' : 'none';
    };
    show(false);
    const ok = await openMainCampaignMenu({
      audio: this.game.audio,
      cancel: () => show(true),
      start: setup => {
        this.game.audio.unlock();
        this.start(setup);
      }
    }).catch(e => {
      console.warn('Campaign menu', e);
      return false;
    });
    if (!ok) show(true);
  }

  async campaign(parent, tutorial = false) {
    const overlay = document.getElementById('frontOverlay');
    const show = on => {
      parent.veil.style.display = on ? '' : 'none';
      if (overlay) overlay.style.display = on || tutorial ? '' : 'none';
    };
    show(false);
    const ok = await openCampaignMenu({
      tutorial,
      isTutorialComplete: c => tutorialFinished(c.name),
      audio: this.game.audio,
      cancel: () => show(true),
      start: setup => {
        this.game.audio.unlock();
        this.start(setup);
      }
    }).catch(e => {
      console.warn('Campaign menu', e);
      return false;
    });
    if (!ok) show(true);
  }
}

function extraSlots(def, count) {
  const box = id => def.controls.find(c => c.id === id),
    skirmish = box('IDC_SKIRMISH_GAMES_BUTTON'),
    back = box('IDC_BACK_BUTTON_MAIN');
  if (!skirmish || !back || back.y <= skirmish.y) return null;
  const column = ['IDC_NEW_CAMPAIGN_BUTTON', 'IDC_CUSTOM_CAMPAIGN_BUTTON', 'IDC_SKIRMISH_GAMES_BUTTON', 'IDC_BACK_BUTTON_MAIN']
    .map(box)
    .filter(Boolean)
    .every(c => c.x === skirmish.x);
  if (column) return null;
  const step = back.y - skirmish.y;
  return Array.from({ length: count }, (_, i) => ({ x: back.x, y: back.y + (i + 1) * step, w: back.w, h: back.h }));
}
