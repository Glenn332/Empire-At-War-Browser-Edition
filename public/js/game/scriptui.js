import { db } from '../gamedata.js';
import { loadNativePanelAssets, tintShell, animateScan } from './nativepanel.js';
import { drawMesh, uiMeshClipPath, uiBoneTransforms, exactViewport } from './hud.js';
import { iconUrl, iconCanvasRect, iconAdditiveUrl, registerPicture } from '../icons.js';
import { snapPictures } from './pixelsnap.js';
import { fontFamily } from '../fonts.js';
import { snapNativeText } from '../nativefont.js';
import { setComponentText } from './componenttext.js';
import { loadALA, animName, frameKeys } from '../ala.js';

const yes = s => /^(true|yes|1)$/i.test(s || '');
const no = s => /^(false|no|0)$/i.test(String(s || '').trim());
const token = (c, p) => c?.val(p).trim().split(/\s+/)[0] || '';
const pair = s =>
  String(s || '')
    .split(/[\s,]+/)
    .map(Number);
const css = s => (s ? `url("${s}")` : 'none');

const LOCAL_KEYS = new Set(['B_OPTION_G', 'B_DROID_HELP', 'B_STORY_ARC_G']);
// The two answers of the hack window, which mods also open from their scripts as an event pop-up. Either one closes it.
const POPUP_SHELL = 'hack_shell';
const POPUP_ANSWERS = new Set(['HACK_CLOSE', 'HACK_HACK']);
// The galaxy map's four display filters and the command bar's space and planet tabs; a mod's further B_FILTERS buttons are plain story buttons
const VIEW_KEYS = /^(B_FILTERS[0-3]|B_SPACE_TAB|B_PLANET_TAB)$/;
function boneButton(matrix, bone, component, icon) {
  const scale = component.num('Scale', 1),
    w = Math.max(1, (icon?.w || 0) * scale),
    h = Math.max(1, (icon?.h || 0) * scale),
    x = matrix[3],
    y = matrix[7],
    z = matrix[11];
  const verts = [
    { x: x - w / 2, y: y - h / 2, z },
    { x: x + w / 2, y: y - h / 2, z },
    { x: x + w / 2, y: y + h / 2, z },
    { x: x - w / 2, y: y + h / 2, z }
  ];
  return {
    verts,
    indices: [0, 1, 2, 0, 2, 3],
    texture: '',
    hidden: true,
    noCollision: true,
    bone,
    depth: z,
    origin: { x, y, z },
    rect: { x: x - w / 2, y: y - h / 2, w, h }
  };
}

export class ScriptUI {
  constructor(game, data) {
    this.game = game;
    this.comps = data.comps;
    this.states = new Map();
    this.shells = new Map();
    this.controls = new Map();
    this.pending = new Set();
    this.outlines = new Map();
    this.filterDefs = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.filterDefs.setAttribute('width', '0');
    this.filterDefs.setAttribute('height', '0');
    this.filterDefs.style.position = 'fixed';
    document.body.appendChild(this.filterDefs);
    this.main = { root: game.ui.root, shell: data.shell, centered: false };
    const existing = new Set([...game.ui.root.querySelectorAll('[data-control]')].map(e => e.dataset.control.toUpperCase()));
    this.nativeControls = new Map([...game.ui.root.querySelectorAll('[data-control]')].map(e => [e.dataset.control.toUpperCase(), e]));
    this.forcedNativeDepth = 0;
    for (const [name, el] of this.nativeControls) {
      el.addEventListener(
        'click',
        e => {
          if (this.states.get(name)?.enabled === false) {
            e.preventDefault();
            e.stopImmediatePropagation();
          }
        },
        true
      );
      el.addEventListener('click', () => {
        if (!this.forcedNativeDepth && !el.disabled && !el.classList.contains('dis')) {
          if (game.paused && String(name).toUpperCase() !== 'B_PLAY_PAUSE') game.scriptClickAt = performance.now();
          if (game.net && name === 'B_PLAY_PAUSE') return;
          if (game.net) game.order({ c: 'ui', name, native: true });
          else game.story?.clickGUI(name);
        }
      });
    }
    for (const [name, mesh] of data.shell) {
      const c = this.comps.get(name),
        type = c?.val('Type');
      if (!existing.has(name) && /^(TextButton|Button)$/i.test(type || '') && !/^B_(CREATE_|FILTERS[0-3]$|SCROLL_|DIAL$)/.test(name))
        this.buildControl(this.main, name, mesh);
    }
  }

  // a texture as the command bar of the player's faction shows it
  picture(name) {
    return this.game.ui?.picture?.(name) || { url: iconUrl(name), rect: iconCanvasRect(name) };
  }

  snapshot() {
    return [...this.states.values()].map(s => ({ ...s, tint: s.tint && [...s.tint], layerTint: s.layerTint && [...s.layerTint] }));
  }

  restore(list) {
    for (const saved of list || []) {
      const s = this.state(saved.name);
      Object.assign(s, { ...saved, tint: saved.tint && [...saved.tint] });
      if (s.visible) this.visibility(s.name, true);
      else this.apply(s.name);
    }
  }

  state(name) {
    const key = String(name).toUpperCase();
    if (!this.states.has(key)) {
      const c = this.comps.get(key),
        tint = pair(c?.val('Color') || '255 255 255 255').map(v => v / 255);
      this.states.set(key, {
        name: key,
        visible: !yes(c?.val('Hidden')),
        enabled: true,
        selected: false,
        text: db.t(token(c, 'Associated_Text')),
        textSource: token(c, 'Associated_Text'),
        icon: null,
        tint
      });
    }
    return this.states.get(key);
  }

  visibility(name, visible) {
    const s = this.state(name);
    s.visible = !!visible;
    const c = this.comps.get(s.name);
    if (visible && /^Shell$/i.test(c?.val('Type') || '') && c.val('Model_Name') && !this.shells.has(s.name)) this.loadShell(s.name);
    this.apply(s.name);
  }
  scriptDisabled(name) {
    return this.states.get(String(name).toUpperCase())?.enabled === false;
  }
  enable(name, enabled) {
    const s = this.state(name);
    if (s.enabled === !!enabled) return;
    s.enabled = !!enabled;
    if (yes(this.comps.get(s.name)?.val('Disable_Darken'))) {
      const v = enabled ? 1 : 128 / 255;
      s.tint = [v, v, v, 1];
      s.layerTint = s.tint;
    }
    this.apply(name);
  }
  text(name, text) {
    const state = this.state(name);
    state.textSource = String(text ?? '');
    state.text = db.text.get(state.textSource.toUpperCase()) ?? state.textSource;
    this.apply(name);
  }
  refreshLanguage() {
    for (const state of this.states.values()) state.text = db.text.get(state.textSource.toUpperCase()) ?? state.textSource;
    for (const [name, rec] of this.controls) {
      rec.b.title = db.t(token(rec.c, 'Tooltip_Text'));
      this.apply(name);
    }
    this.resize();
  }
  icon(name, icon, ...tint) {
    const s = this.state(name);
    s.icon = icon;
    s.tint = tint.length ? tint : [1, 1, 1, 1];
    this.apply(name);
  }

  async loadShell(name) {
    this.shells.set(name, null);
    const root = document.createElement('div');
    root.className = 'script-shell';
    root.dataset.control = name;
    root.hidden = true;
    document.body.appendChild(root);
    const work = (async () => {
      const data = await loadNativePanelAssets(name, this.comps.get(name).val('Model_Name'));
      if (!data) {
        root.remove();
        return;
      }
      const c = this.comps.get(name),
        shell = {
          ...data,
          root,
          centered: true,
          offsetX: yes(c.val('Model_Offset_X')),
          offsetY: yes(c.val('Model_Offset_Y')),
          dialog: yes(c.val('Dialog_Scene'))
        };
      root.style.zIndex = String(20 + c.num('Base_Layer', 0));
      root.style.pointerEvents = 'none';
      this.shells.set(name, shell);
      const images = tintShell(data);
      for (const [key, mesh] of data.shell) {
        if (!mesh.hidden && mesh.texture) {
          const img = images.get(key),
            material = data.materials.get(key),
            r = mesh.rect;
          if (!img) continue;
          const art = document.createElement('div');
          art.className = 'script-art';
          art.dataset.bone = mesh.bone;
          Object.assign(art.style, {
            left: r.x + 'px',
            top: -r.y - r.h + 'px',
            width: r.w + 'px',
            height: r.h + 'px',
            mixBlendMode: /additive/i.test(material?.shader || '') ? 'plus-lighter' : 'normal'
          });
          if (!animateScan(art, mesh, img, material?.params.UVScrollRate, { x: r.x, y: r.y + r.h })) {
            // one canvas pixel to one device pixel: the canvas is as big as the device pixels the zoomed box is
            // painted on (both edges rounded), with the mesh drawn at its exact place in them, so the page shows it
            // one to one; drawn again when the window or zoom moves it
            const cv = document.createElement('canvas');
            cv.style.cssText = 'width:100%;height:100%;display:block';
            const paint = () => {
              const pr = devicePixelRatio || 1,
                box = art.getBoundingClientRect();
              // not shown yet: drawn when its shell opens
              if (!box.width || !box.height || art.style.translate) return;
              const X0 = Math.round(box.left * pr),
                Y0 = Math.round(box.top * pr),
                cw = Math.round(box.right * pr) - X0,
                ch = Math.round(box.bottom * pr) - Y0,
                kx = (box.width * pr) / r.w,
                ky = (box.height * pr) / r.h,
                ox = box.left * pr - X0,
                oy = box.top * pr - Y0,
                key = [cw, ch, kx.toFixed(4), ky.toFixed(4), ox.toFixed(3), oy.toFixed(3)].join('|');
              if (cw <= 0 || ch <= 0 || cv._key === key) return;
              cv._key = key;
              cv.width = cw;
              cv.height = ch;
              drawMesh(cv.getContext('2d'), img, mesh, (x, y) => [ox + (x - r.x) * kx, oy + (r.y + r.h - y) * ky]);
            };
            paint();
            (shell.paints ||= []).push(paint);
            art.appendChild(cv);
          }
          if (shell.dialog) (shell.dialogArt ||= []).push(art);
          root.appendChild(art);
        }
        const component = this.comps.get(key);
        if (/^(TextButton|Button)$/i.test(component?.val('Type') || '')) this.buildControl(shell, key, mesh);
      }
      const transforms = uiBoneTransforms(data.model);
      data.model.bones.forEach((bone, index) => {
        const key = bone.name.toUpperCase(),
          component = this.comps.get(key);
        if (data.shell.has(key) || this.controls.has(key) || !/^(TextButton|Button)$/i.test(component?.val('Type') || '')) return;
        this.buildControl(shell, key, boneButton(transforms[index], index, component, this.picture(token(component, 'Icon_Texture_Name')).rect));
      });
      shell.anim = await Promise.resolve(loadALA(animName(c.val('Model_Name'), 'IDLE'))).catch(() => null);
      this.resize();
      this.apply(name);
    })();
    this.pending.add(work);
    try {
      await work;
    } finally {
      this.pending.delete(work);
    }
  }

  async ready() {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  buildControl(shell, name, mesh) {
    const c = this.comps.get(name),
      s = this.state(name),
      b = document.createElement('button'),
      // a part the data marks Collideable False is a label or picture: it shows, but clicks go through it
      clickable = !mesh.noCollision && !no(c?.val('Collideable'));
    b.type = 'button';
    b.className = 'script-button';
    b.dataset.control = name;
    b.title = db.t(token(c, 'Tooltip_Text'));
    const r = mesh.rect,
      origin = mesh.origin;
    if (mesh.bone !== undefined) b.dataset.bone = mesh.bone;
    Object.assign(b.style, {
      left: r.x + 'px',
      top: shell.centered ? -r.y - r.h + 'px' : '',
      bottom: shell.centered ? '' : r.y + 'px',
      width: r.w + 'px',
      height: r.h + 'px',
      zIndex: String(c.num('Base_Layer', 0))
    });
    b.style.pointerEvents = 'none';
    const hit = document.createElement('span');
    hit.className = 'script-button-hit';
    hit.setAttribute('aria-hidden', 'true');
    Object.assign(hit.style, { position: 'absolute', inset: '0', pointerEvents: clickable ? 'auto' : 'none', clipPath: uiMeshClipPath(mesh) });
    const art = document.createElement('span'),
      text = document.createElement('span');
    art.className = 'script-button-art';
    text.className = 'script-button-text';
    const x = origin.x - r.x,
      y = r.y + r.h - origin.y;
    art.style.left = x + 'px';
    art.style.top = y + 'px';
    const off = pair(c.val('Text_Offset')),
      align = yes(c.val('Left_Justified')) ? 'left' : yes(c.val('Right_Justified')) ? 'right' : 'center';
    Object.assign(text.style, {
      left: x + (off[0] || 0) + 'px',
      top: y - (off[1] || 0) + 'px',
      textAlign: align,
      transform: `translate(${align === 'left' ? '0' : align === 'right' ? '-100%' : '-50%'},-50%)`,
      fontFamily: fontFamily(c.val('Font_Name') || 'Arial'),
      fontWeight: '700'
    });
    if (yes(c.val('Text_Outline'))) text.style.filter = `url(#${this.outline(c.num('Scale', 1))})`;
    b.append(hit, art, text);
    shell.root.appendChild(b);
    const rec = { name, c, shell, mesh, clickable, b, art, text, hover: false };
    this.controls.set(name, rec);
    b.onpointermove = e => this.hoverAt(e.clientX, e.clientY);
    b.onpointerleave = () => this.setHover(null);
    b.onclick = e => {
      e.stopPropagation();
      const hit = e.detail ? this.pick(e.clientX, e.clientY) : rec;
      if (hit) this.click(hit.name);
    };
    this.apply(name);
    this.sizeText(rec);
    return rec;
  }

  // A click another player made, being carried out here in lockstep (or a script press it set off): its game effects run
  // on every machine, but what it shows (a pressed tab, a menu opening) belongs to that player's screen.
  elsewhere() {
    const g = this.game,
      pid = g.uiPid;
    return !!g.net && pid !== undefined && pid !== g.localPid;
  }

  // In a conquest streamed from the host the story runs there alone, so a press that belongs on another player's screen
  // (their own click carried out here, or a script pressing a button for them) is sent to that screen. `audience` is the
  // player, or the side whose story pressed it.
  relayPress(key, forced, audience) {
    if (forced ? !VIEW_KEYS.test(key) : !yes(this.comps.get(key)?.val('Tab'))) return;
    this.game.campaignEvents?.add('press', [key, forced], audience);
  }

  // Closes the event pop-up on this screen once it is answered (the hack window of a super weapon closes itself).
  closeAnsweredPopup(key) {
    if (POPUP_ANSWERS.has(key) && !this.game.hackPanel?.open) this.visibility(POPUP_SHELL, false);
  }

  // The pop-up asks a side, and its script takes one answer: the first player to give it closes the window for everyone
  // on that side.
  relayPopupAnswer(key, faction) {
    if (POPUP_ANSWERS.has(key)) this.game.campaignEvents?.add('control', ['visibility', POPUP_SHELL, false], { faction });
  }

  // A press the host sent to this screen: it shows here, its effects on the game already ran on the host.
  showPress(key, forced) {
    if (!this.comps.has(key)) return;
    this.markPressed(key);
    if (forced && VIEW_KEYS.test(key)) this.pressNative(this.nativeControls.get(key));
  }

  // Lights a pressed button; a tab stays lit and puts out the other tabs of its group.
  markPressed(key, net = false) {
    const c = this.comps.get(key),
      s = this.state(key),
      group = c.val('Group'),
      tab = yes(c.val('Tab'));
    if (tab) s.selected = !(s.selected && yes(c.val('Toggle')));
    else {
      s.selected = true;
      clearTimeout(s.release);
      s.release = setTimeout(() => {
        s.selected = false;
        this.apply(key);
      }, 200);
    }
    if (tab && s.selected && group)
      for (const [name, other] of this.states) {
        const component = this.comps.get(name);
        if (name === key || !other.selected || component?.val('Group') !== group || !yes(component.val('Tab'))) continue;
        other.selected = false;
        this.apply(name);
        if (!net) this.handlers?.get(name)?.(name, { unselect: true });
      }
    this.apply(key);
  }

  // Presses one of the screen's own buttons for a script: the story does not hear it.
  pressNative(control) {
    if (!control) return;
    this.forcedNativeDepth++;
    const silent = this.game.scriptClickSilent;
    if (this.game.paused) this.game.scriptClickSilent = true;
    try {
      control.click();
    } finally {
      this.forcedNativeDepth--;
      this.game.scriptClickSilent = silent;
    }
  }

  click(name, forced = false, net = false) {
    const key = String(name).toUpperCase(),
      c = this.comps.get(key),
      s = this.state(key);
    // shown or hidden is each player's own view; whether the button works (enabled) is shared, so a click arriving from
    // another player is checked against that alone and runs the same everywhere
    if (net && LOCAL_KEYS.has(key)) {
      this.game.story?.clickGUI(key);
      return true;
    }
    if (!c || (!forced && ((!net && !s.visible) || !s.enabled))) return false;
    if (!forced && !net && this.game.paused && key !== 'B_PLAY_PAUSE') this.game.scriptClickAt = performance.now();
    // Only local player input can request a shared pause. A script or a relayed click cannot press it for the host.
    if (this.game.net && key === 'B_PLAY_PAUSE') return false;
    if (this.game.net && !net && key === 'ATTACK_BUTTON' && this.game.pauseShellOpen) {
      if (!forced && !net) this.game.setUserPaused(false);
      return true;
    }
    const own = !forced && !net && this.handlers?.get(key);
    if (own) {
      this.game.audio?.play(c.val('Click_SFX') || 'GUI_Button_Press_2_SFX');
      own(key);
      if (!this.game.net) this.game.story?.clickGUI(key);
      return true;
    }
    // The multiplayer vote has its own dialog and orders. A pending vote must never
    // let a map button run its story handler on the clicking machine alone.
    if (this.game.net && !forced && !net && !LOCAL_KEYS.has(key)) {
      this.game.audio?.play(c.val('Click_SFX') || 'GUI_Button_Press_2_SFX');
      this.game.order({ c: 'ui', name: key });
      this.closeAnsweredPopup(key);
      // The click takes effect a few turns later on every machine; light the button now so it reads as pressed.
      if (!yes(c.val('Tab'))) {
        s.selected = true;
        clearTimeout(s.release);
        s.release = setTimeout(() => {
          s.selected = false;
          this.apply(key);
        }, 200);
        this.apply(key);
      }
      return true;
    }
    // A player on another side clicked (or a script pressed a button for them): the story hears a click on every machine,
    // but this screen's buttons stay as its own player left them.
    // A forced press (FORCE_CLICK_GUI) never reaches the story's STORY_CLICK_GUI events, here or anywhere: menu scripts
    // press their own reset buttons from inside the click handlers those events run (Thrawn's Revenge Reset_Era), and
    // hearing the press would run the handler a second time and undo what it had just set.
    const clicker = this.game.uiPid,
      storySide = forced && clicker === undefined ? this.game.story?.sideContext || this.game.story?.current?.side : undefined;
    if (net || forced) {
      this.relayPress(key, forced, { pid: clicker, faction: storySide });
      this.relayPopupAnswer(key, this.game.setup?.players?.[clicker]?.faction ?? storySide);
    }
    if ((net || forced) && this.game.uiPid !== undefined && this.game.sameSide?.(this.game.uiPid) === false) {
      if (!forced) this.game.story?.clickGUI(key);
      return true;
    }
    const tab = yes(c.val('Tab')),
      theirs = this.elsewhere();
    // on another player's click nothing on this screen changes; the click's effects on the game follow below
    if (!theirs) this.markPressed(key, net);
    const native = forced && this.nativeControls.get(key);
    // A script pressing a view-only button (the galaxy map's display filters, the command bar's space and planet tabs)
    // for a player's click presses it on that player's screen only; the other players keep their own filters and tab.
    if (native && VIEW_KEYS.test(key) && clicker !== undefined && clicker !== this.game.localPid) return true;
    const pressNative = () => this.pressNative(native);
    // A filter script unpausing itself while the galaxy is paused only needs its own clock to run: the galaxy stays
    // paused while the script gets a short trial, and the press is carried out for real if the script does not take it
    // back (GalacticGame.scriptPauseToggle).
    if (native && forced && key === 'B_PLAY_PAUSE' && this.game.scriptPauseToggle?.(pressNative)) return true;
    if (native) {
      pressNative();
      return true;
    }
    if (!forced && !net) this.game.audio?.play(c.val('Click_SFX') || 'GUI_Button_Press_2_SFX');
    if (!forced && !net && key === 'B_OPTION_G') this.game.toggleMenu();
    if (key === 'B_FAST_FORWARD' && !net) this.game.setFastForward?.(tab ? s.selected : !this.game.fastForward);
    // Only the single-player battle prompt uses these buttons.
    if (!theirs && !this.game.net) this.game.pendingBattle?.click(key);
    if (!net && key === 'ATTACK_BUTTON' && this.game.pauseShellOpen) this.game.setUserPaused(false);
    if (key === 'B_DROID_HELP' && !net) this.game.galacticLog?.toggle();
    this.closeAnsweredPopup(key);
    if (key === 'B_STORY_ARC_G' && !net) {
      this.game.storyButtonFlash?.(false);
      if (this.game.storyDialog?.opened) this.game.storyDialog.close();
      else this.game.storyDialog?.showSummary();
    }
    if (!forced && this.game.net && !net) this.game.order({ c: 'ui', name: key });
    else if (!forced) this.game.story?.clickGUI(key);
    return true;
  }

  pick(clientX, clientY) {
    const scale = this.guiScale(),
      modal = this.modal,
      frames = new Map();
    // A shell on the command bar sits in the bar's root, which the HUD places and zooms itself (hud.js placeHudRoot):
    // its buttons stand at left/bottom offsets from that root's bottom-left corner, in the root's zoomed units.
    const frameOf = root => {
      let f = frames.get(root);
      if (!f) {
        const box = root.getBoundingClientRect();
        frames.set(root, (f = { left: box.left, bottom: box.bottom, zoom: root.currentCSSZoom || scale }));
      }
      return f;
    };
    let best = null,
      depth = -Infinity;
    for (const rec of this.controls.values()) {
      const { shell, mesh, name } = rec,
        s = this.state(name);
      if (!s.visible || !s.enabled || !rec.clickable || shell.root.hidden || (modal && !shell.dialog)) continue;
      const anim = shell.boneDelta && mesh.bone !== undefined ? shell.boneDelta(mesh.bone) : [0, 0],
        extra = shell.offsets?.get(name) || [0, 0],
        moved = [anim[0] + extra[0], anim[1] + extra[1]];
      const f = shell.centered ? null : frameOf(shell.root);
      const x = (f ? (clientX - f.left) / f.zoom : (clientX - shell.screenX) / scale) - moved[0];
      const y = (f ? (f.bottom - clientY) / f.zoom : (shell.screenY - clientY) / scale) - moved[1];
      for (let i = 0; i < mesh.indices.length; i += 3) {
        const a = mesh.verts[mesh.indices[i]],
          b = mesh.verts[mesh.indices[i + 1]],
          c = mesh.verts[mesh.indices[i + 2]];
        const den = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
        if (Math.abs(den) < 1e-10) continue;
        const u = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / den,
          v = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / den;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = u * (a.z || 0) + v * (b.z || 0) + (1 - u - v) * (c.z || 0);
        if (z > depth + 1e-6) {
          best = rec;
          depth = z;
        }
      }
    }
    return best;
  }
  setHover(rec) {
    if (this.hover === rec) return;
    if (this.hover) {
      this.hover.hover = false;
      this.apply(this.hover.name);
    }
    this.hover = rec;
    if (rec) {
      rec.hover = true;
      this.game.audio?.play(rec.c.val('Mouse_Over_SFX'));
      this.apply(rec.name);
    }
  }
  hoverAt(x, y) {
    this.setHover(this.pick(x, y));
  }

  outline(scale) {
    if (this.outlines.has(scale)) return this.outlines.get(scale).id;
    const ns = 'http://www.w3.org/2000/svg',
      id = 'script-outline-' + this.outlines.size;
    const f = document.createElementNS(ns, 'filter');
    f.id = id;
    f.setAttribute('x', '-20%');
    f.setAttribute('y', '-50%');
    f.setAttribute('width', '140%');
    f.setAttribute('height', '200%');
    const morph = document.createElementNS(ns, 'feMorphology');
    morph.setAttribute('in', 'SourceAlpha');
    morph.setAttribute('operator', 'dilate');
    morph.setAttribute('radius', scale / this.guiScale());
    morph.setAttribute('result', 'edge');
    const flood = document.createElementNS(ns, 'feFlood');
    flood.setAttribute('flood-color', 'black');
    flood.setAttribute('result', 'black');
    const comp = document.createElementNS(ns, 'feComposite');
    comp.setAttribute('in', 'black');
    comp.setAttribute('in2', 'edge');
    comp.setAttribute('operator', 'in');
    comp.setAttribute('result', 'outline');
    const merge = document.createElementNS(ns, 'feMerge');
    for (const src of ['outline', 'SourceGraphic']) {
      const n = document.createElementNS(ns, 'feMergeNode');
      n.setAttribute('in', src);
      merge.appendChild(n);
    }
    f.append(morph, flood, comp, merge);
    this.filterDefs.appendChild(f);
    this.outlines.set(scale, { id, morph });
    return id;
  }

  apply(name) {
    const key = String(name).toUpperCase(),
      s = this.state(key),
      shell = this.shells.get(key),
      rec = this.controls.get(key);
    if (shell) {
      const opening = shell.root.hidden && s.visible;
      shell.root.hidden = !s.visible;
      if (opening) {
        snapNativeText(shell.root);
        this.repaint(shell);
      }
      this.refreshDialogBlock(shell);
    }
    if (!rec) {
      for (const el of this.game.ui.root.querySelectorAll('[data-control]'))
        if (el.dataset.control.toUpperCase() === key) {
          el.hidden = !s.visible;
          // A script lock adds to the command bar's own disabled state (a full queue, too few credits), never clears it.
          el.classList.toggle('dis', !s.enabled || !!el._barDisabled);
          if ('disabled' in el) el.disabled = !s.enabled;
        }
      return;
    }
    const { b, art, text, c } = rec;
    const opening = b.hidden && s.visible;
    b.hidden = !s.visible;
    b.disabled = !s.enabled;
    this.refreshDialogBlock(rec.shell);
    b.setAttribute('aria-pressed', String(s.selected));
    this.paintText(rec, s.text);
    b.setAttribute('aria-label', s.text || b.title || name);
    if (opening) snapNativeText(text);
    const color = pair(c.val('Text_Color') || '255 255 255 255');
    text.style.color = s.textColor || `rgba(${color.slice(0, 3).join(',')},${(color[3] ?? 255) / 255})`;
    const scale = c.num('Scale', 1);
    const normal = s.icon ?? token(c, 'Icon_Texture_Name'),
      overlay = !s.enabled
        ? token(c, 'Disabled_Texture_Name')
        : s.selected
          ? token(c, 'Selected_Texture_Name')
          : rec.hover
            ? token(c, 'Mouse_Over_Texture_Name')
            : '';
    const artKey = [normal, overlay, token(c, 'Blank_Texture_Name'), scale, s.enabled, s.tint.join(','), s.layerTint?.join(',')].join('|');
    if (rec.artKey === artKey) return;
    rec.artKey = artKey;
    art.replaceChildren();
    const swap = yes(c.val('Swap_Texture'));
    const replaced = swap && overlay;
    for (const [image, kind] of [
      [token(c, 'Blank_Texture_Name'), 'blank'],
      [replaced ? '' : normal, 'icon'],
      [overlay, 'overlay']
    ]) {
      const { url, rect: r, ownArt } = this.picture(image);
      if (!url || !r) continue;
      const tint = kind === 'icon' ? s.tint : s.layerTint || [1, 1, 1, 1];
      const additive =
        kind === 'icon'
          ? yes(c.val('Draw_Additive'))
          : kind === 'overlay' && s.enabled && !swap && (!s.selected || !yes(c.val('Selected_Alpha')));
      const tinted = !additive && !ownArt && tint.slice(0, 3).some(v => v !== 1) ? this.game.tinted(image, tint.slice(0, 3)) : null;
      const picture = additive && !ownArt ? iconAdditiveUrl(image, tint) : tinted ? this.tintedUrl(tinted) : url;
      const i = document.createElement('span');
      i.style.cssText = `position:absolute;left:${(-r.w * scale) / 2}px;top:${(-r.h * scale) / 2}px;width:${r.w * scale}px;height:${r.h * scale}px;background:${css(picture)} center / 100% 100% no-repeat`;
      i.style.opacity = String(tint[3] ?? 1);
      if (additive) i.style.mixBlendMode = 'plus-lighter';
      art.appendChild(i);
    }
    this.queueSnap(b);
  }

  // a tinted copy of an atlas piece, known to pixelsnap so it is redrawn at device pixels like the rest
  tintedUrl(canvas) {
    if (!canvas._url) {
      canvas._url = canvas.toDataURL();
      registerPicture(canvas._url, { canvas });
    }
    return canvas._url;
  }
  // The buttons' pictures redrawn at the device pixels they land on, once the frame's changes are in.
  queueSnap(el) {
    (this.snapQueue ||= new Set()).add(el);
    this.snapFrame ||= requestAnimationFrame(() => {
      this.snapFrame = 0;
      const els = [...this.snapQueue];
      this.snapQueue.clear();
      for (const e of els) if (e.isConnected && !e.hidden) snapPictures(e);
    });
  }
  // a shell's art and buttons drawn again at the device pixels they cover now
  repaint(shell) {
    if (shell.root.hidden) return;
    if (shell.paints) for (const paint of shell.paints) paint();
    for (const rec of this.controls.values()) if (rec.shell === shell) this.queueSnap(rec.b);
  }

  paintText(rec, value) {
    setComponentText(rec.text, rec.c, value, { scale: this.guiScale() });
  }
  sizeText(rec) {
    this.paintText(rec, this.state(rec.name).text);
  }
  guiScale() {
    const { width, height } = exactViewport();
    return Math.min(width / 1024, height / 768);
  }

  resize() {
    // The engine sizes the GUI from the real screen (innerWidth/innerHeight are rounded to whole CSS pixels) and puts
    // a centred scene's origin half a GUI unit right and up of the centre, then D3D9 draws everything half a device
    // pixel right and down; together that lands every label on the same pixels as the original.
    const { width, height } = exactViewport(),
      scale = this.guiScale(),
      half = 0.5 / Math.min(Math.max(devicePixelRatio || 1, 1), 2);
    const offset = this.offset || [0, 0];
    for (const shell of this.shells.values())
      if (shell) {
        const o = shell.manual || offset;
        shell.screenX = width / 2 + (0.5 + (shell.offsetX ? Math.floor(o[0]) : 0)) * scale + half;
        shell.screenY = height / 2 - (0.5 + (shell.offsetY ? Math.floor(o[1]) : 0)) * scale + half;
        // zoomed, not transformed: the shell is laid out at the screen's size, so its art and text land on whole
        // device pixels instead of being drawn small and stretched as one picture (a zoomed box's left and top are
        // zoomed too)
        Object.assign(shell.root.style, {
          left: shell.screenX / scale + 'px',
          top: shell.screenY / scale + 'px',
          zoom: String(scale),
          transform: ''
        });
        this.repaint(shell);
      }
    for (const rec of this.controls.values()) {
      this.sizeText(rec);
      if (!rec.shell.root.hidden) this.queueSnap(rec.b);
    }
    for (const [s, f] of this.outlines) f.morph.setAttribute('radius', s / scale);
  }
  place(name, offset) {
    const shell = this.shells.get(String(name).toUpperCase());
    if (!shell) return;
    shell.manual = offset;
    this.resize();
  }

  play(name, at = 0, loop = false) {
    const key = String(name).toUpperCase(),
      shell = this.shells.get(key),
      a = shell?.anim;
    if (!a) return;
    const bones = shell.model.bones,
      run = (shell.run = (shell.run || 0) + 1),
      start = performance.now() - (at / a.fps) * 1000;
    if (!at) shell.stopped = false;
    const step = () => {
      if (this.shells.get(key) !== shell || shell.run !== run) return;
      let f = ((performance.now() - start) / 1000) * a.fps;
      if (loop && !shell.stopped && a.frames > 1) f %= a.frames - 1;
      f = Math.min(f, Math.max(0, a.frames - 1));
      const [f0, f1] = frameKeys(a, f, false),
        k = f - Math.floor(f);
      const local = new Map();
      for (const t of a.tracks) {
        const i = t.index >= 0 && bones[t.index]?.name === t.name ? t.index : bones.findIndex(b => b.name === t.name),
          m = bones[i]?.matrix;
        if (i < 0 || !m) continue;
        let x = t.offset[0],
          y = t.offset[1];
        if (t.trans) {
          const d = t.trans,
            p = f0 * t.transStride + t.transAt,
            q = f1 * t.transStride + t.transAt;
          x += t.scale[0] * (d[p] + (d[q] - d[p]) * k);
          y += t.scale[1] * (d[p + 1] + (d[q + 1] - d[p + 1]) * k);
        }
        local.set(i, [x - m[3], y - m[7]]);
      }
      const delta = i => {
        let x = 0,
          y = 0;
        for (let j = i, n = 0; j >= 0 && n < 64; j = bones[j].parent, n++) {
          const v = local.get(j);
          if (v) {
            x += v[0];
            y += v[1];
          }
        }
        return [x, y];
      };
      shell.boneDelta = delta;
      for (const el of shell.root.querySelectorAll('[data-bone]')) {
        const [x, y] = delta(+el.dataset.bone);
        el.style.translate = x || y ? `${x}px ${-y}px` : '';
      }
      if ((loop && !shell.stopped) || f < a.frames - 1) requestAnimationFrame(step);
      // at rest: drawn again on the device pixels it ended on
      else this.repaint(shell);
    };
    step();
  }

  elements(name) {
    const key = String(name).toUpperCase(),
      out = [];
    const rec = this.controls.get(key);
    if (rec) out.push(rec.b);
    const shell = this.shells.get(key);
    if (shell) out.push(shell.root);
    if (!out.length)
      for (const el of this.game.ui?.root?.querySelectorAll?.('[data-control]') || [])
        if (el.dataset.control.toUpperCase() === key) out.push(el);
    return out;
  }
  color(name, r, g, b, a) {
    const s = this.state(name),
      unit = v => Math.max(0, Math.min(1, Number.isFinite(+v) ? +v : 1));
    s.tint = [unit(r), unit(g), unit(b), unit(a ?? 1)];
    this.apply(name);
  }
  textColor(name, r, g, b, a) {
    const unit = v => Math.max(0, Math.min(1, Number.isFinite(+v) ? +v : 1));
    const color = `rgba(${[r, g, b].map(v => Math.round(unit(v) * 255)).join(',')},${unit(a ?? 1)})`;
    this.state(name).textColor = color;
    const rec = this.controls.get(String(name).toUpperCase());
    if (rec) rec.text.style.color = color;
  }
  // A flash lights the control's own picture (its Flash_Texture_Name, or the art it shows), added on top of itself,
  // so only the visible button glows; a shell or a bar element with no art of its own gets a plain glow over its box.
  flashMark(el) {
    const rec = [...this.controls.values()].find(r => r.b === el),
      f = document.createElement('span');
    f.className = 'story-flash';
    const pulse = 'pointer-events:none;mix-blend-mode:plus-lighter;animation:tutorial-flash 0.5s linear infinite';
    if (!rec) {
      f.style.cssText = `position:absolute;inset:0;background:rgba(255,255,255,.6);${pulse}`;
      return f;
    }
    f.style.cssText = `position:absolute;left:${rec.art.style.left};top:${rec.art.style.top};${pulse}`;
    const image = token(rec.c, 'Flash_Texture_Name'),
      { url, rect: r } = this.picture(image),
      scale = rec.c.num('Scale', 1);
    if (r) {
      const i = document.createElement('span');
      i.style.cssText = `position:absolute;left:${(-r.w * scale) / 2}px;top:${(-r.h * scale) / 2}px;width:${r.w * scale}px;height:${r.h * scale}px;background:${css(url)} center / 100% 100% no-repeat`;
      f.appendChild(i);
    } else for (const layer of rec.art.children) f.appendChild(layer.cloneNode());
    return f;
  }
  flash(name, perpetual, duration, count) {
    this.stopFlash(name);
    const key = String(name).toUpperCase(),
      marks = [];
    for (const el of this.elements(key)) {
      const f = this.flashMark(el);
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
      el.appendChild(f);
      marks.push(f);
    }
    const entry = { marks, timer: 0 };
    if (!perpetual && +duration > 0) entry.timer = setTimeout(() => this.stopFlash(key), +duration * 1000);
    (this.flashes ||= new Map()).set(key, entry);
  }
  stopFlash(name) {
    const key = String(name).toUpperCase(),
      entry = this.flashes?.get(key);
    if (!entry) return;
    clearTimeout(entry.timer);
    for (const f of entry.marks) f.remove();
    this.flashes.delete(key);
  }
  blink(name, on) {
    for (const el of this.elements(name)) el.style.animation = on ? 'tutorial-flash 0.8s steps(2, jump-none) infinite' : '';
  }
  stopAnim(name) {
    const key = String(name).toUpperCase(),
      shell = this.shells.get(key),
      a = shell?.anim;
    if (!a) return;
    shell.stopped = true;
    this.play(key, a.frames);
  }

  // A dialog shell holds the screen (the map and the other shells) only while it offers the player something to press:
  // a shown, enabled part that takes clicks. A dialog shell of pictures and labels alone, such as a mod's news band
  // kept on screen, leaves the map in play, and its art lets clicks through.
  refreshDialogBlock(shell) {
    if (!shell?.dialog) return;
    const blocking = !shell.root.hidden && this.hasPressablePart(shell);
    if (shell.blocking === blocking) return;
    shell.blocking = blocking;
    for (const art of shell.dialogArt || []) art.style.pointerEvents = blocking ? 'auto' : 'none';
  }
  hasPressablePart(shell) {
    for (const rec of this.controls.values()) {
      if (rec.shell !== shell || !rec.clickable) continue;
      const state = this.states.get(rec.name);
      if (state?.visible && state.enabled) return true;
    }
    return false;
  }
  get modal() {
    return [...this.shells.values()].some(shell => shell?.blocking);
  }
  dispose() {
    // a looping animation asks for frames until its run changes: end it, or it keeps the old game alive and drawing
    for (const s of this.shells.values()) {
      if (!s) continue;
      s.run = (s.run || 0) + 1;
      s.root.remove();
    }
    for (const key of [...(this.flashes?.keys() || [])]) this.stopFlash(key);
    this.filterDefs.remove();
  }
}
