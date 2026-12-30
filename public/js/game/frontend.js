import { db } from '../gamedata.js';
import { MenuArtwork } from './menuartwork.js';
import { controlModes, mainMenus, offeredModes } from './gamemodes.js';
import { openCampaignMenu } from './campaignmenu.js';
import { openMainCampaignMenu, suggestTutorial, tutorialSuggested, markTutorialSuggested } from './storycampaignmenu.js';
import { TacticalMovies } from './tacticalmovies.js';
import { tutorialFinished } from './tutorialprofile.js';
import { loadDialogs } from './dialogs.js';
import { registerPicture } from '../icons.js';
import { ownText } from '../ownlabels.js';

const T = (id, fallback) => db.t(id) || fallback;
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

// A gap this many times the step of the main menu's column parts it into boxes.
const BREAK = 1.5;
// The buttons the modes of mods add to the main menu go under Multiplayer, in the column's own step. Everything above them
// moves up, so the bottom of the menu stays where the game has it. In a column that is drawn in boxes the box keeps its top
// and bottom, and its buttons share that height evenly.
export function mainColumn(def, count) {
  const controls = def?.controls || [],
    like = controls.find(c => c.id === 'IDC_MAIN_MENU_MULTIPLAYER');
  if (!like || !count) return null;
  const column = controls
      .filter(c => /PUSHBUTTON/.test(c.kind) && c.x === like.x && c.id !== 'IDC_MAIN_MENU_PLAY_DEMO')
      .sort((a, b) => a.y - b.y),
    gaps = column
      .slice(1)
      .map((c, i) => c.y - column[i].y)
      .filter(gap => gap > 0),
    step = gaps.length ? Math.min(...gaps) : 36,
    button = { x: like.x, w: like.w, h: like.h || 22, skin: like.id },
    isParted = i => column[i].y - column[i - 1].y >= step * BREAK,
    at = column.indexOf(like);
  let first = at,
    last = at;
  while (first > 0 && !isParted(first)) first--;
  while (last < column.length - 1 && !isParted(last + 1)) last++;
  const box = column.slice(first, last + 1),
    even = (box.at(-1).y - box[0].y) / (box.length - 1 + count);
  if (box.length < column.length && even >= button.h) {
    const y = i => Math.round(box[0].y + even * i),
      own = at - first;
    return {
      buttons: Array.from({ length: count }, (_, i) => ({ ...button, y: y(own + 1 + i) })),
      placed: new Map(box.map((c, i) => [c.id, { ...c, y: y(i > own ? i + count : i) }]))
    };
  }
  return {
    buttons: Array.from({ length: count }, (_, i) => ({ ...button, y: like.y - (count - 1 - i) * step })),
    placed: new Map(
      controls.filter(c => c.id !== 'IDC_MENU_PETRO_LOGO' && c.x >= 0 && c.y <= like.y).map(c => [c.id, { ...c, y: c.y - count * step }])
    )
  };
}

export class FrontEnd {
  constructor(game, { skirmish, instant, ownMode, leave, start, multiplayer }) {
    this.game = game;
    this.menus = game.menus;
    this.skirmish = skirmish;
    this.instant = instant;
    this.ownMode = ownMode;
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
    const names = await mainMenus().catch(() => []),
      column = names.length ? mainColumn((await loadDialogs())?.dialogs.get('IDD_MAIN_MENU_DIALOG'), names.length) : null,
      idOf = i => 'IDC_MAIN_MENU_MODES_' + i;
    const dlg = await this.screen(
      'IDD_MAIN_MENU_DIALOG',
      ['IDC_MAIN_MENU_PLAY_DEMO'],
      column
        ? {
            extra: column.buttons.map((button, i) => ({ kind: 'PUSHBUTTON', text: '', ...button, id: idOf(i), style: '' })),
            adjust: c => column.placed.get(c.id) || null
          }
        : {}
    );
    if (!dlg) return false;
    if (column)
      names.forEach((name, i) => {
        dlg.setText(idOf(i), name);
        dlg.on(idOf(i), () => this.modeMenu(name));
      });
    dlg.on('IDC_MAIN_MENU_TUTORIAL', () => this.campaign(dlg, true));
    dlg.on('IDC_MAIN_MENU_MULTIPLAYER', () => this.multiplayer());
    dlg.on('IDC_MAIN_MENU_SINGLE_PLAYER_GAMES', () => this.single());
    dlg.on('IDC_LOAD_GAME_MAIN', () => this.menus.load());
    dlg.on('IDC_OPTIONS', () => this.options());
    dlg.on('IDC_MAIN_MENU_EXIT2', () => this.leave());
    return true;
  }

  // The screen behind a button the modes of a mod add to the main menu (Main_Menu in their XML): one button for each of
  // them, and Multiplayer. It is the game's own Single Player screen without the campaigns.
  async modeMenu(menu) {
    const modes = await controlModes(menu),
      entries = [
        ...modes.map(mode => ({
          label: mode.menuLabel || mode.name,
          open: cancel => this.skirmish(cancel, { menu, first: mode.id, atOnce: mode.startsAtOnce })
        })),
        { label: T('TEXT_BUTTON_MULTIPLAYER', 'Multiplayer'), open: () => (this.openLobbies('internet', menu), true) }
      ];
    const dlg = await this.screen('IDD_SINGLE_PLAYER_GAMES_MENU_DIALOG', [
      'IDC_HINT_LIST',
      'IDC_DEBUG_LOAD_SKIRMISH_MAP_BUTTON',
      'IDC_NEW_CAMPAIGN_BUTTON',
      'IDC_CUSTOM_CAMPAIGN_BUTTON'
    ]);
    if (!dlg) return;
    const show = on => {
      dlg.veil.style.display = on ? '' : 'none';
      if (this.overlay) this.overlay.style.display = on ? '' : 'none';
    };
    const [first, ...rest] = entries;
    dlg.setText('IDC_STATIC_OPTIONS', menu);
    dlg.setText('IDC_SKIRMISH_GAMES_BUTTON', first.label);
    dlg.on('IDC_SKIRMISH_GAMES_BUTTON', () => this.runMode(first, show));
    dlg.on('IDC_BACK_BUTTON_MAIN', () => this.menus.pop());
    rest.forEach((entry, i) => this.extraEntry(dlg, entry, i, rest.length, show));
  }

  // Extra single player modes this edition adds below Skirmish Battles: Instant Battle and the game modes with
  // an entry of their own.
  async extraModes() {
    const own = this.ownMode ? (await offeredModes()).filter(mode => mode.ownMenu) : [];
    return [
      this.instant && { id: 'IDC_INSTANT_BATTLE_BUTTON', label: ownText('Instant Battle'), open: this.instant },
      ...own.map(mode => ({ id: `IDC_MODE_${mode.id}_BUTTON`, label: ownText(mode.name), open: cancel => this.ownMode(mode, cancel) }))
    ].filter(Boolean);
  }

  async single() {
    const modes = await this.extraModes();
    const def = modes.length ? (await loadDialogs())?.dialogs.get('IDD_SINGLE_PLAYER_GAMES_MENU_DIALOG') : null,
      slots = def ? extraSlots(def, modes.length) : null;
    // the added buttons are drawn with Back's pictures, so a reflow when the screen changes shape keeps them alike
    const dlg = await this.screen(
      'IDD_SINGLE_PLAYER_GAMES_MENU_DIALOG',
      ['IDC_HINT_LIST', 'IDC_DEBUG_LOAD_SKIRMISH_MAP_BUTTON'],
      slots
        ? { extra: modes.map((mode, i) => ({ kind: 'PUSHBUTTON', text: '', id: mode.id, fontOf: 'IDC_SKIRMISH_GAMES_BUTTON', skin: 'IDC_BACK_BUTTON_MAIN', ...slots[i], style: '' })) }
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
    const by = parseFloat(back.style.top);
    // the rows below Back's own pad get copies of it; Back itself goes to the last row
    const rowStep = parseFloat(first.style.top) - by;
    const rows = modes.map((_, i) => by + i * rowStep);
    const backTop = by + modes.length * rowStep;
    copyBackPad(bg, back, [...rows.slice(1), backTop]).catch(e => console.warn('single player pads', e));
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
    dlg.setText('IDC_MAIN_OPTIONS_TWEAKS', () => ownText('Tweaks'));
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

// Copies of Back's pad from the panel art at the given rows. Each copy holds only the pad itself, found as the pixels
// around the button's middle that differ from the art already at the row it goes to, so the panel's own frame and
// shading below stay as painted (a plain rectangle of Back's row covered the bevel and the frame where the panel
// narrows). The copies are sized by percentages, so a dialog widened or laid out again keeps them on the art.
async function copyBackPad(bg, back, tops) {
  const bx = parseFloat(back.style.left),
    by = parseFloat(back.style.top),
    bw = parseFloat(back.style.width),
    bh = parseFloat(back.style.height),
    gx = parseFloat(bg.style.left) || 0,
    gy = parseFloat(bg.style.top) || 0,
    gw = parseFloat(bg.style.width),
    gh = parseFloat(bg.style.height),
    pad = 8,
    parent = bg.parentElement;
  const url = /url\(\s*"?(.*?)"?\s*\)/.exec(bg._bgSource || bg.style.backgroundImage)?.[1];
  if (!url || !(gw > 0) || !(gh > 0) || typeof document === 'undefined') return;
  const art = new Image();
  art.src = url;
  await art.decode();
  const sx = art.naturalWidth / gw,
    sy = art.naturalHeight / gh,
    w = Math.max(1, Math.round((bw + 2 * pad) * sx)),
    h = Math.max(1, Math.round((bh + 2 * pad) * sy));
  const crop = top => {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(art, (bx - pad - gx) * sx, (top - pad - gy) * sy, w, h, 0, 0, w, h);
    return { cv, g, px: g.getImageData(0, 0, w, h) };
  };
  const source = crop(by);
  // the flood stays near the button's own box, so a bevel reaching into the margin is never taken for the pad
  const near = Math.round((pad / 2) * sx),
    x0 = Math.max(0, Math.round(pad * sx) - near),
    x1 = Math.min(w, Math.round((pad + bw) * sx) + near),
    y0 = Math.max(0, Math.round(pad * sy) - near),
    y1 = Math.min(h, Math.round((pad + bh) * sy) + near);
  for (const top of tops) {
    if (!back.isConnected) return;
    const target = crop(top).px.data,
      s = source.px.data,
      diff = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const k = i * 4;
      diff[i] = Math.max(Math.abs(s[k] - target[k]), Math.abs(s[k + 1] - target[k + 1]), Math.abs(s[k + 2] - target[k + 2]), Math.abs(s[k + 3] - target[k + 3]));
    }
    // the pad: what differs from the row below, reached from the button's middle
    const inPad = new Uint8Array(w * h),
      stack = [Math.round(h / 2) * w + Math.round(w / 2)];
    while (stack.length) {
      const i = stack.pop(),
        x = i % w,
        y = (i - x) / w;
      if (x < x0 || x >= x1 || y < y0 || y >= y1 || inPad[i] || diff[i] < 8) continue;
      inPad[i] = 1;
      stack.push(i - 1, i + 1, i - w, i + w);
    }
    // one pixel of soft edge around it, so the rim blends into the panel
    const out = source.g.createImageData(w, h),
      o = out.data;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        let a = inPad[i] ? 1 : 0;
        if (!a)
          for (let dy = -1; dy <= 1 && a < 0.5; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx,
                ny = y + dy;
              if (nx >= 0 && ny >= 0 && nx < w && ny < h && inPad[ny * w + nx]) {
                a = 0.5;
                break;
              }
            }
        if (!a) continue;
        const k = i * 4;
        o[k] = s[k];
        o[k + 1] = s[k + 1];
        o[k + 2] = s[k + 2];
        o[k + 3] = s[k + 3] * a;
      }
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    cv.getContext('2d').putImageData(out, 0, 0);
    const picture = cv.toDataURL();
    registerPicture(picture, { canvas: cv });
    const copy = document.createElement('div');
    copy.className = 'dlg-bg dlg-pad-copy';
    // the copies keep to the columns the dialog has now (it may have been widened while the art loaded)
    const kx = parseFloat(back.style.width) / bw || 1;
    Object.assign(copy.style, {
      position: 'absolute',
      left: (bx - pad) * kx + 'px',
      top: top - pad + 'px',
      width: (bw + 2 * pad) * kx + 'px',
      height: bh + 2 * pad + 'px',
      backgroundImage: `url("${picture}")`,
      backgroundSize: '100% 100%',
      backgroundRepeat: 'no-repeat',
      pointerEvents: 'none'
    });
    // just over the panel art, under the buttons (the art itself may have been laid out again meanwhile)
    if (!parent?.isConnected) return;
    const now = [...parent.querySelectorAll(':scope > .dlg-bg')].at(-1);
    if (now) now.after(copy);
    else parent.prepend(copy);
  }
}
