import { db } from '../gamedata.js';
import { iconUrl, iconCanvasRect } from '../icons.js';
import { loadTextureCanvas, canvasUrl } from '../dds.js';
import { openDialog } from './dialogs.js';
import { briefingFor } from './briefings.js';
import { ownText } from '../ownlabels.js';
import { releaseCanvas } from '../canvasrelease.js';

let active = null;

export const activeLoadScreen = () => active;

export function closeLoadScreen() {
  const screen = active;
  if (!screen) return true;
  active = null;
  screen.cancelled = true;
  screen.cancel?.();
  screen.wait?.line.remove();
  screen.wait?.button?.remove();
  screen.wait = null;
  screen.rows?.close?.();
  try {
    screen.dlg?.close?.();
  } catch {}
}

const pictures = new Map();
function textureUrl(name) {
  if (!name || /^none$/i.test(name)) return Promise.resolve(null);
  if (iconCanvasRect(name)) return Promise.resolve(iconUrl(name));
  const key = name.toUpperCase();
  if (!pictures.has(key))
    pictures.set(
      key,
      loadTextureCanvas(name)
        .catch(() => null)
        .then(async cv => {
          if (!cv) return null;
          try {
            return await canvasUrl(cv);
          } finally {
            releaseCanvas(cv);
          }
        })
    );
  return pictures.get(key);
}

export async function showLoadScreen({ setup, map, land, staged = false, briefings = [] }) {
  // The parent runs the shared loading screen and owns the multiplayer session.
  // The embedded space simulation only receives player identity and spectators.
  if (setup.orbitalSpace && setup.orbitalRTS) return null;
  const skirmish = !setup.campaign;
  const id = skirmish ? 'IDD_SKIRMISH_BATTLE_LOAD_DIALOG' : land ? 'IDD_LAND_BATTLE_LOAD_DIALOG' : 'IDD_SPACE_BATTLE_LOAD_DIALOG';
  const dlg = await openDialog(id, { modal: true, nativeImages: true, nativeFonts: true, nativeLists: true }).catch(() => null);
  if (!dlg) return null;
  dlg.veil.style.background = '#000';
  active = { dlg, staged };
  const planet = db.type(setup.campaign?.planetType || map.planet) || (skirmish ? db.type('ALDERAAN') : null) || null,
    str = k => (planet ? planet.str(k) : '');
  const text = k => {
    const key = str(k);
    return key ? db.t(key) || key : '';
  };
  dlg.show('IDC_DIALOG_CLOSE_BUTTON', false);
  if (skirmish)
    for (const c of ['IDC_CONTROLLING_FACTION_TEXT', 'IDC_CREDIT_PRODUCTION_TEXT', 'IDC_STATIC_FACTION', 'IDC_STATIC_CREDIT'])
      dlg.show(c, false);

  const picture = (cid, name) => {
    dlg.imageFrame(cid, false);
    textureUrl(name).then(url => {
      if (url && active?.dlg === dlg) dlg.setImage(cid, url);
    });
  };
  const weather = str('Encyclopedia_Weather_Icon');
  picture('IDC_WEATHER_ICON', /i_pa/i.test(weather) ? 'load' + weather.slice(4) : weather);
  dlg.show('IDC_MAP_ICON', false);
  const mapName = (setup.mapFile || '')
    .split(/[\\/]/)
    .pop()
    .replace(/\.ted$/i, '');
  textureUrl(mapName + '.dds').then(url => {
    if (url && active?.dlg === dlg) {
      dlg.setImage('IDC_MAP_ICON', url);
      dlg.show('IDC_MAP_ICON', true);
    }
  });
  picture('IDC_NATIVE_ICON', str('Native_Icon_Name'));
  picture('IDC_PLANET_OVERLAY', 'load_overlay.tga');

  const held = setup.campaign?.galaxy?.planets?.[setup.campaign.planet]?.owner,
    owner = held ? db.faction(held) : null,
    rgb = owner && owner.str('Color');
  // The engine sets every text here with a colour of its own, which replaces the font's gradient from GUIDialogs.xml:
  // the title and faction in the owner's colour or white, the planet facts in white.
  const white = 'rgb(255,255,255)',
    colour = rgb
      ? `rgb(${rgb
          .split(/[\s,]+/)
          .slice(0, 3)
          .join(',')})`
      : white;
  const name = planet ? db.t(planet.str('Text_ID')) || planet.name : db.t(map.textId) || map.planet || '';
  const briefing = setup.campaign?.orbital ? ownText('Planetary Battle') : db.t(land ? 'TEXT_PREPARE_FOR_LAND_BATTLE' : 'TEXT_PREPARE_FOR_SPACE_BATTLE');
  const told = briefingFor(setup, briefings, { planet: db.type(map.planet) ? name : '', map: db.t(map.textId) || name });
  dlg.setText('IDC_STATIC_PLANET_NAME', told?.title || `${briefing} ${name}`, colour);
  if (owner) dlg.setText('IDC_STATIC_FACTION', db.t(owner.str('Text_ID')) || owner.name, colour);
  if (!skirmish) dlg.setText('IDC_STATIC_CREDIT', planet ? String(Math.round(planet.num('Planet_Credit_Value', 0))).padStart(4) : '0', white);
  dlg.setText('IDC_STATIC_NATIVE', text('Describe_Population'), white);
  dlg.setText('IDC_STATIC_WILDLIFE', text('Describe_Wildlife'), white);
  dlg.setText('IDC_STATIC_TERRAIN', text('Describe_Terrain'), white);
  dlg.setText('IDC_STATIC_WEATHER', text('Describe_Weather'), white);
  if (!skirmish) {
    dlg.textList('IDC_LIST_TACTICAL', text('Describe_Tactical'), 'rgb(50,200,255)');
    dlg.textList('IDC_LIST_ADVANTAGE', text('Describe_Advantage'));
  }
  dlg.textList('IDC_LIST_REFERENCE', told?.text || text('Describe_History'));

  active.rows = battleProgress(dlg, setup);
  dlg.show('IDC_BEGIN_BUTTON', false);
  return dlg;
}

export function loadProgress(frac) {
  if (!active) return;
  active.rows?.mine(frac);
}

export function battleProgress(dlg, setup) {
  let rows = 0;
  while (dlg.ctl('IDC_PROGRESS' + rows)) rows++;
  const multiplayer = setup.net && rows && setup.players.some(player => player.human);
  dlg.show('IDC_PROGRESS_SOLO', !multiplayer);
  if (!multiplayer) {
    // Some battle dialogs supply only the numbered bars, even for a single player.
    const bar = dlg.ctl('IDC_PROGRESS_SOLO') ? 'IDC_PROGRESS_SOLO' : 'IDC_PROGRESS0';
    for (let i = 0; i < rows || dlg.ctl('IDC_PLAYER_NAME_' + i); i++) {
      dlg.show('IDC_PLAYER_NAME_' + i, false);
      dlg.show('IDC_PROGRESS' + i, bar === 'IDC_PROGRESS' + i);
    }
    dlg.progress(bar, 0);
    return { mine: fraction => dlg.progress(bar, fraction) };
  }
  const { session, me } = setup.net;
  const players = setup.players.filter(player => player.human);
  const host = me === 0;
  const shares = new Map();
  const groups = players.map(player => player.peers?.length ? player.peers : [player.peer ?? me]);
  for (const peers of groups) for (const peer of peers) shares.set(peer, 0);
  let off = 0;
  const max = () => Math.max(0, players.length - rows);
  const bars = () => {
    for (let row = 0; row < rows && off + row < players.length; row++) {
      const fraction = Math.min(...groups[off + row].map(peer => shares.get(peer)));
      dlg.progress('IDC_PROGRESS' + row, fraction);
    }
  };
  const draw = () => {
    for (let row = 0; row < rows; row++) {
      const player = players[off + row];
      dlg.show('IDC_PLAYER_NAME_' + row, !!player);
      dlg.show('IDC_PROGRESS' + row, !!player);
      if (player) dlg.setText('IDC_PLAYER_NAME_' + row, player.name || '');
    }
    bars();
    if (up) {
      up.classList.toggle('off', off <= 0);
      down.classList.toggle('off', off >= max());
      label.textContent = ownText('Players {off}-{off2} of {count}', { off: off + 1, off2: off + rows, count: players.length });
    }
  };
  const go = n => {
    n = Math.max(0, Math.min(max(), n));
    if (n !== off) {
      off = n;
      draw();
    }
  };

  let up = null,
    down = null,
    label = null;
  const box = id => {
    const e = dlg.ctl(id);
    return e && { x: parseFloat(e.style.left), y: parseFloat(e.style.top), w: parseFloat(e.style.width), h: parseFloat(e.style.height) };
  };
  const all = [...Array(rows)].flatMap((_, r) => [box('IDC_PLAYER_NAME_' + r), box('IDC_PROGRESS' + r)]).filter(Boolean),
    like = dlg.ctl('IDC_BEGIN_BUTTON');
  if (all.length && max() > 0 && like) {
    const x0 = Math.min(...all.map(b => b.x)),
      x1 = Math.max(...all.map(b => b.x + b.w));
    const y0 = Math.min(...all.map(b => b.y)),
      y1 = Math.max(...all.map(b => b.y + b.h));
    const button = (text, y, fn) => {
      const b = like.cloneNode(true);
      b.removeAttribute('data-id');
      b.hidden = false;
      b.classList.remove('off');
      b.style.left = x1 + 6 * dlg.kx + 'px';
      b.style.top = y + 'px';
      b.style.width = 28 * dlg.kx + 'px';
      b.style.height = '22px';
      b.firstChild.textContent = text;
      b.onclick = ev => {
        ev.stopPropagation();
        fn();
      };
      dlg.el.appendChild(b);
      return b;
    };
    up = button('▲', y0, () => go(off - 1));
    down = button('▼', y1 - 22, () => go(off + 1));
    label = document.createElement('div');
    label.className = 'dlg-txt';
    label.style.cssText = `position:absolute;left:${x1 - 160 * dlg.kx}px;top:${y1 + 2}px;width:${160 * dlg.kx}px;text-align:right;font-size:11px;color:#c8b46a`;
    dlg.el.appendChild(label);
    dlg.el.addEventListener(
      'wheel',
      ev => {
        const r = dlg.el.getBoundingClientRect(),
          k = r.width / dlg.el.offsetWidth;
        const x = (ev.clientX - r.left) / k,
          y = (ev.clientY - r.top) / k;
        if (x < x0 || x > x1 || y < y0 || y > y1) return;
        ev.preventDefault();
        go(off + Math.sign(ev.deltaY));
      },
      { passive: false }
    );
  }
  draw();

  const set = (peer, fraction) => {
    if (!shares.has(peer) || !Number.isFinite(fraction) || fraction > 1 || fraction <= shares.get(peer)) return false;
    shares.set(peer, fraction);
    bars();
    return true;
  };
  // Dialogs open at different times. Catch up in either order, including clients
  // already waiting at the start of the battle when the host opens the dialog.
  const unhook = session.on('message', (from, message) => {
    if (message?.k === 'loadQuery') {
      if (host) {
        for (const [peer, fraction] of shares)
          if (fraction > 0) session.send(from, { k: 'loadp', p: peer, f: fraction });
      } else if (from === 0 && shares.has(me)) session.send(0, { k: 'loadp', f: shares.get(me) });
      return;
    }
    if (message?.k !== 'loadp') return;
    if (host) {
      if (set(from, message.f)) session.broadcast({ k: 'loadp', p: from, f: message.f }, from);
    } else if (from === 0) set(message.p, message.f);
  });
  if (host) session.broadcast({ k: 'loadQuery' });
  else session.send(0, { k: 'loadQuery' });
  let said = -1;
  return {
    mine(fraction) {
      if (!set(me, fraction)) return;
      const step = Math.floor(fraction * 50);
      if (step === said) return;
      said = step;
      if (host) session.broadcast({ k: 'loadp', p: me, f: fraction });
      else session.send(0, { k: 'loadp', f: fraction });
    },
    close() {
      unhook();
    }
  };
}

// A line under the loading bars about who the battle is waiting for, and the host's button to go on without them.
// Without the dialog it goes in the plain loading text.
export function showLoadWait(text, skip = null) {
  const dlg = active?.dlg;
  if (!dlg) {
    const t = document.getElementById('loadText');
    if (t && text) t.textContent = text;
    let b = document.getElementById('loadSkip');
    if (skip && t && !b) {
      b = document.createElement('button');
      b.id = 'loadSkip';
      b.textContent = ownText('Continue without them');
      t.after(b);
    }
    if (b) {
      b.hidden = !skip;
      b.onclick = skip;
    }
    return;
  }
  let w = active.wait;
  if (!w) {
    const like = dlg.ctl('IDC_BEGIN_BUTTON'),
      left = like ? parseFloat(like.style.left) : 0,
      top = like ? parseFloat(like.style.top) : 0,
      width = like ? parseFloat(like.style.width) : 0;
    const line = document.createElement('div');
    line.className = 'dlg-txt load-wait';
    line.style.cssText = `position:absolute;right:${dlg.el.offsetWidth - left - width}px;top:${top - 26 * dlg.kx}px;width:${560 * dlg.kx}px;text-align:right;font-size:13px;color:#c8b46a;text-shadow:0 0 3px #000`;
    dlg.el.appendChild(line);
    // the begin button's twin, so it takes the dialog's own button art and lettering
    let button = null;
    if (like) {
      const wide = Math.max(width, 240 * dlg.kx);
      button = dlg.clone('IDC_BEGIN_BUTTON', 'IDC_LOAD_SKIP', left + width - wide);
      if (button) {
        button.style.width = wide + 'px';
        dlg.setText('IDC_LOAD_SKIP', () => ownText('Continue without them'));
        dlg.on('IDC_LOAD_SKIP', () => w.skip?.());
      }
    }
    w = active.wait = { line, button };
  }
  w.line.textContent = text || '';
  w.line.hidden = !text;
  w.skip = skip
    ? () => {
        w.skip = null;
        if (w.button) dlg.show('IDC_LOAD_SKIP', false);
        skip();
      }
    : null;
  if (w.button) dlg.show('IDC_LOAD_SKIP', !!skip);
}

export async function endLoadScreen({ direct = false, hold = () => {}, unlock = () => {} } = {}) {
  const screen = active;
  if (!screen) return true;
  const { dlg } = screen;
  screen.wait?.line.remove();
  screen.wait?.button?.remove();
  screen.wait = null;
  screen.rows?.mine(1);
  screen.rows?.close?.();
  if (!direct) {
    dlg.show('IDC_BEGIN_BUTTON', true);
    window.game?.audio?.play?.('GUI_Text_Hint_SFX');
    hold(true);
    await new Promise(done => {
      const key = e => {
        if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') {
          e.stopPropagation();
          finish();
        }
      };
      const finish = () => {
        removeEventListener('keydown', key, true);
        screen.cancel = null;
        done();
      };
      screen.cancel = finish;
      dlg.on('IDC_BEGIN_BUTTON', finish);
      addEventListener('keydown', key, true);
    });
    if (screen.cancelled) return false;
    unlock();
    hold(false);
  }
  // Keep the loading art over the linked battle until its first full-size paint.
  if (window.game?.setup?.linkedTactical) await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  if (screen.cancelled) return false;
  if (active === screen) active = null;
  dlg.close();
  return true;
}
