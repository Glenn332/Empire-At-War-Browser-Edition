import { db } from '../gamedata.js';
import { loadALO } from '../alo.js';
import { loadTextureCanvas } from '../dds.js';
import { atlasLayer, iconAdditiveUrl, iconCanvasRect, iconSource, iconUrl } from '../icons.js';
import { snapNativeText } from '../nativefont.js';
import { setComponentText, componentTextAlign } from './componenttext.js';
import { loadHudAssets, uiMeshes, uiBoneTransforms, drawMesh, exactViewport } from './hud.js';
import { releaseCanvas } from '../canvasrelease.js';
const nameOf = type => type && (db.t(type.str('Text_ID')) || type.name);
const css = url => (url ? `url("${url}")` : 'none');

// Slots and buttons whose atlas art is drawn by layers (see syncArtLayers).
const ART_HOSTS = '.overview-slot, .native-button';
const ART_ROLES = {
  slot: [
    ['blank', '--blank', true],
    ['over', '--over', false]
  ],
  button: [
    ['art', '--art', true],
    ['over', '--over', false]
  ]
};

// The pad, hover frame and button art a slot or button gets through its CSS variables, as images in it (art-blank,
// art-over, art-art) rather than a pseudo-element's background, so they can be measured and drawn one to one like the
// slot icons. A URL not from the atlas is shown as it is.
function syncArtLayers(host) {
  const layers = (host._artLayers ||= {}),
    roles = ART_ROLES[host.classList.contains('native-button') ? 'button' : 'slot'];
  for (const [role, variable, under] of roles) {
    const url = /^url\("?(.*?)"?\)$/.exec(host.style.getPropertyValue(variable).trim())?.[1] || '';
    let img = layers[role];
    if (!img) {
      if (!url) continue;
      img = layers[role] = document.createElement('img');
      img.alt = '';
      img.className = 'art-' + role;
      img.setAttribute('aria-hidden', 'true');
      if (under) host.prepend(img);
      else host.appendChild(img);
    }
    img.hidden = !url;
    if (img._artUrl === url) continue;
    img._artUrl = url;
    const look = iconSource(url);
    if (url) img.src = url;
    else img.removeAttribute('src');
    img._icon = look?.name || '';
    img._iconLook = look;
    img._iconSrc = url;
    img._snapSrc = '';
    img._iconBase = 'css';
    Object.assign(img.style, { transform: '', left: '', top: '', width: '', height: '' });
  }
  host.classList.add('art-layers');
}

// An additive frame as iconAdditiveUrl shows it: the brightest channel becomes the alpha.
function additiveCanvas(canvas) {
  const ctx = canvas.getContext('2d'),
    pixels = ctx.getImageData(0, 0, canvas.width, canvas.height),
    d = pixels.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = Math.max(d[i], d[i + 1], d[i + 2]);
    if (a <= 0) {
      d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0;
      continue;
    }
    d[i] = (d[i] * 255) / a;
    d[i + 1] = (d[i + 1] * 255) / a;
    d[i + 2] = (d[i + 2] * 255) / a;
    d[i + 3] = a;
  }
  ctx.putImageData(pixels, 0, 0);
}

export function tintShell(data) {
  const result = new Map();
  for (const [name, mesh] of data.shell) {
    const image = data.textures.get(mesh.texture),
      color = data.materials.get(name)?.params.Color;
    if (!image || !color) {
      result.set(name, image);
      continue;
    }
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < pixels.data.length; i += 4) for (let c = 0; c < 4; c++) pixels.data[i + c] *= color[c] ?? 1;
    ctx.putImageData(pixels, 0, 0);
    result.set(name, canvas);
  }
  return result;
}

export function animateScan(parent, mesh, image, rate, bounds) {
  if (!image || !rate?.some(v => v)) return false;
  const quads = [];
  for (let i = 0; i < mesh.indices.length; i += 6) {
    const v = [...new Set(Array.from(mesh.indices.slice(i, i + 6)))].map(n => mesh.verts[n]);
    if (v.length !== 4) return false;
    const xs = v.map(p => p.x),
      ys = v.map(p => p.y),
      x = Math.min(...xs),
      y = Math.max(...ys),
      w = Math.max(...xs) - x,
      h = y - Math.min(...ys);
    const at = (px, py) => v.find(p => Math.abs(p.x - px) < 0.001 && Math.abs(p.y - py) < 0.001);
    const a = at(x, y),
      b = at(x + w, y),
      c = at(x, y - h),
      d = at(x + w, y - h);
    if (
      !a ||
      !b ||
      !c ||
      !d ||
      Math.abs(a.v - b.v) > 0.001 ||
      Math.abs(a.u - c.u) > 0.001 ||
      Math.abs(d.u - b.u) > 0.001 ||
      Math.abs(d.v - c.v) > 0.001
    )
      return false;
    const du = b.u - a.u,
      dv = c.v - a.v;
    if (Math.abs(du) < 1e-6 || Math.abs(dv) < 1e-6) return false;
    quads.push({ a, x, y, w, h, sx: Math.abs(w / du), sy: Math.abs(h / dv), flipX: Math.sign(du), flipY: Math.sign(dv) });
  }
  // Each quad is a canvas over its clip box, filled every frame with the texture repeated at the scrolled offset, at
  // the device pixels the box covers: the engine samples the scrolled texture once per screen pixel, where a CSS
  // animation of a scaled background would be painted at its own size and filtered again.
  const variants = new Map(),
    layers = [];
  for (const q of quads) {
    const { a, x, y, w, h, sx, sy, flipX, flipY } = q,
      key = flipX + ',' + flipY;
    if (!variants.has(key)) {
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.translate(flipX < 0 ? image.width : 0, flipY < 0 ? image.height : 0);
      ctx.scale(flipX, flipY);
      ctx.drawImage(image, 0, 0);
      variants.set(key, canvas);
    }
    const cv = document.createElement('canvas');
    cv.style.cssText = `position:absolute;left:${x - bounds.x}px;top:${bounds.y - y}px;width:${w}px;height:${h}px`;
    parent.appendChild(cv);
    layers.push({ cv, q, texture: variants.get(key), pattern: null });
  }
  const frac = v => v - Math.floor(v);
  let waited = 0;
  const draw = now => {
    // waits for the panel to be put on the page, and stops once it is taken off
    if (!parent.isConnected) {
      if (!layers.started && ++waited < 600) requestAnimationFrame(draw);
      return;
    }
    layers.started = true;
    const unit = (parent.currentCSSZoom || 1) * (globalThis.devicePixelRatio || 1),
      t = now / 1000;
    for (const L of layers) {
      const { cv, q, texture } = L,
        { a, w, h, sx, sy, flipX, flipY } = q,
        cw = Math.max(1, Math.round(w * unit)),
        ch = Math.max(1, Math.round(h * unit));
      if (cv.width !== cw || cv.height !== ch) {
        cv.width = cw;
        cv.height = ch;
        L.pattern = null;
      }
      const g = cv.getContext('2d');
      L.pattern ||= g.createPattern(texture, 'repeat');
      // the pattern's origin in the box, in dialog units: the quad's own texture offset plus the scroll so far
      const ox = sx * (-a.u * flipX - frac((rate[0] || 0) * flipX * t)),
        oy = sy * (-a.v * flipY - frac((rate[1] || 0) * flipY * t)),
        kx = cw / w,
        ky = ch / h;
      L.pattern.setTransform(new DOMMatrix([(sx * kx) / texture.width, 0, 0, (sy * ky) / texture.height, ox * kx, oy * ky]));
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, cw, ch);
      g.fillStyle = L.pattern;
      g.fillRect(0, 0, cw, ch);
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  return true;
}

export function typeIcon(type) {
  if (!type) return '';
  let icon = type.str('Icon_Name');
  if (!icon)
    for (const key of ['Company_Units', 'Squadron_Units']) {
      icon = db.type(type.list(key)[0])?.str('Icon_Name');
      if (icon) break;
    }
  return icon || '';
}

export function overviewIcon(type, prefix = '', big = true) {
  if (!type) return 'i_button_unknown.tga';
  const icon = typeIcon(type),
    choices = big ? [`${prefix}big_${icon}`, `big_${icon}`, `${prefix}${icon}`, icon] : [`${prefix}${icon}`, icon];
  for (const n of choices) if (icon && iconCanvasRect(n)) return n;
  return 'i_button_temporary.tga';
}

export async function loadNativePanelAssets(component, fallback) {
  const data = await loadHudAssets();
  const model = data && (await loadALO(data.comps.get(component.toUpperCase())?.val('Model_Name') || fallback));
  if (!data || !model) return null;
  const shell = uiMeshes(model),
    textures = new Map(),
    origins = new Map(),
    materials = new Map();
  for (const mesh of model.meshes) for (const sub of mesh.subs) if (sub.material) materials.set(mesh.name.toUpperCase(), sub.material);
  const transforms = uiBoneTransforms(model);
  for (let i = 0; i < model.bones.length; i++) origins.set(model.bones[i].name.toUpperCase(), { x: transforms[i][3], y: transforms[i][7] });
  await Promise.all(
    [
      ...new Set(
        [...shell.values()]
          .filter(m => !m.hidden)
          .map(m => m.texture)
          .filter(Boolean)
      )
    ].map(async n => {
      textures.set(n, await loadTextureCanvas(n).catch(() => null));
    })
  );
  return { comps: data.comps, shell, textures, origins, materials, model };
}

export class NativePanel {
  constructor(game, data, className, label) {
    this.game = game;
    Object.assign(this, data);
    this.paintKey = '';
    this.at = { x: 0, y: 0 };
    this.textLabels = new Map();
    this.buttonLabels = new Map();
    this.prefix = db.faction(game.me)?.str('Alternate_Icon_Prefix') || '';
    this.root = document.createElement('div');
    this.root.className = 'native-panel ' + className;
    this.root.hidden = true;
    this.root.setAttribute('aria-label', label);
    document.body.appendChild(this.root);
    // Slot pads, hover frames and button art come in as CSS variables (--blank, --over, --art), set here and by the
    // panels; a change to one, or a slot shown, draws them again at their device pixels.
    if (typeof MutationObserver !== 'undefined') {
      this._observer = new MutationObserver(records => {
        if (records.some(r => (r.target === this.root ? r.attributeName === 'hidden' : r.target.matches?.(ART_HOSTS))))
          this.queueIconSnap();
      });
      this._observer.observe(this.root, { subtree: true, attributes: true, attributeFilter: ['style', 'hidden'] });
    }
    this.plate = document.createElement('canvas');
    this.plate.className = 'overview-art';
    this.root.appendChild(this.plate);
    const art = [...this.shell.values()].filter(m => !m.hidden && m.texture);
    this.bounds = { x: Math.floor(Math.min(...art.map(m => m.rect.x))), y: Math.ceil(Math.max(...art.map(m => m.rect.y + m.rect.h))) };
    this.bounds.w = Math.ceil(Math.max(...art.map(m => m.rect.x + m.rect.w))) - this.bounds.x;
    this.bounds.h = this.bounds.y - Math.floor(Math.min(...art.map(m => m.rect.y)));
    this.plate.style.cssText = `left:${this.bounds.x}px;top:${-this.bounds.y}px;width:${this.bounds.w}px;height:${this.bounds.h}px`;
    this.resize();
  }

  resize() {
    // Same placement as the engine's centred dialogs: sized from the real screen, origin half a GUI unit right and up
    // of the centre, then D3D9's half device pixel right and down.
    const { width, height } = exactViewport(),
      half = 0.5 / Math.min(Math.max(devicePixelRatio || 1, 1), 2);
    this.scale = Math.min(width / 1024, height / 768);
    // the panel's origin on the page, in page pixels
    this.at = { x: width / 2 + 0.5 * this.scale + half, y: height / 2 - 0.5 * this.scale + half };
    // Zoom, not a transform: a panel scaled by a transform is painted as a group at its fraction of a device pixel and
    // filtered again, which blurred its art, icons and text (see placeHudRoot). The panel's own left/top are zoomed too.
    Object.assign(this.root.style, {
      transform: '',
      zoom: this.scale,
      left: this.at.x / this.scale + 'px',
      top: this.at.y / this.scale + 'px'
    });
    this.paintKey = '';
    this.reflowText();
    this.queueIconSnap();
  }

  // Slot icons are drawn the way the engine draws atlas art (atlasLayer): sampled once at the device pixels their quad
  // covers, then shown one to one in a box laid out on those whole pixels. Stretched by the page from the atlas size
  // they went through a second filter.
  queueIconSnap() {
    if (this._iconSnapFrame) return;
    this._iconSnapFrame = requestAnimationFrame(() => {
      this._iconSnapFrame = 0;
      if (this.root.hidden || !this.root.isConnected) return;
      for (const host of this.root.querySelectorAll(ART_HOSTS)) syncArtLayers(host);
      for (const img of this.root.querySelectorAll('img')) if (img._icon) this.snapIcon(img);
    });
  }

  snapIcon(img) {
    const name = img._icon,
      base = img._iconBase,
      src = img.getAttribute('src');
    if (!name || !base) return;
    const fromCss = base === 'css';
    // a panel that set another picture itself owns this image now
    if (src !== img._iconSrc && src !== img._snapSrc) {
      img._icon = '';
      return;
    }
    // back to the box the CSS gives it (centred by a translate), which is the engine's quad
    Object.assign(img.style, {
      transform: '',
      left: '',
      top: '',
      width: fromCss ? '' : base.w + 'px',
      height: fromCss ? '' : base.h + 'px'
    });
    const parent = img.offsetParent;
    if (!parent || img.hidden) return;
    img._baseOffset = [img.offsetLeft, img.offsetTop];
    const k = devicePixelRatio || 1,
      unit = this.scale * k,
      q = img.getBoundingClientRect(),
      x = q.left * k,
      y = q.top * k,
      w = q.width * k,
      h = q.height * k,
      look = img._iconLook,
      key = [name, look?.additive ? '+' + look.tint : '', w.toFixed(3), h.toFixed(3), (x % 1).toFixed(3), (y % 1).toFixed(3)].join('|'),
      cache = (NativePanel.iconUrls ||= new Map());
    let url = cache.get(key);
    if (url === undefined) {
      const layer = atlasLayer(name, x % 1, y % 1, w, h, look?.tint ? [...look.tint, 1] : null);
      if (layer && look?.additive) additiveCanvas(layer.canvas);
      url = layer ? layer.canvas.toDataURL() : '';
      if (layer) releaseCanvas(layer.canvas);
      if (cache.size > 800) cache.clear();
      cache.set(key, url);
    }
    if (!url) return;
    const p = parent.getBoundingClientRect(),
      cs = getComputedStyle(img),
      x0 = Math.floor(x),
      y0 = Math.floor(y),
      cw = Math.ceil(x + w) - x0,
      ch = Math.ceil(y + h) - y0;
    if (src !== url) img.src = url;
    img._snapSrc = url;
    Object.assign(img.style, {
      transform: 'none',
      left: (x0 - (p.left * k + parent.clientLeft * unit)) / unit - parseFloat(cs.marginLeft) + 'px',
      top: (y0 - (p.top * k + parent.clientTop * unit)) / unit - parseFloat(cs.marginTop) + 'px',
      width: cw / unit + 'px',
      height: ch / unit + 'px'
    });
  }

  reflowText() {
    for (const [el, label] of this.textLabels) this.setText(el, label.source ?? label.value);
    for (const [button, { label, tip }] of this.buttonLabels) {
      const value = typeof label === 'function' ? label() : label,
        help = db.t(tip);
      button.title = help || value;
      button.setAttribute('aria-label', value || help);
    }
    snapNativeText(this.root);
  }

  setText(el, value) {
    const label = this.textLabels.get(el);
    if (!label) return;
    label.source = value;
    label.value = String((typeof value === 'function' ? value() : value) ?? '');
    return setComponentText(el, label.component, label.value, {
      scale: this.scale,
      align: componentTextAlign(label.component, label.left),
      tint: label.tint || null
    });
  }

  // The engine draws panel art straight to the screen, so each screen pixel samples the art once. Size an art canvas
  // over the panel bounds one canvas pixel to one device pixel, painted at the bounds' own sub-pixel offset, and move
  // it onto whole device pixels: art painted at another size and resampled by the page comes out soft. Returns the map
  // from GUI coordinates to canvas pixels.
  artCanvas(cv) {
    const b = this.bounds,
      ratio = devicePixelRatio || 1,
      unit = this.scale * ratio,
      k = Math.max(0.25, Math.min(unit, Math.sqrt(12e6 / (b.w * b.h)))),
      at = v => {
        v = Math.round(v * 1e4) / 1e4;
        return v - Math.floor(v);
      },
      root = this.root.getBoundingClientRect(),
      fx = at(root.left * ratio + b.x * unit),
      fy = at(root.top * ratio - b.y * unit),
      ox = (fx * k) / unit,
      oy = (fy * k) / unit;
    cv.width = Math.ceil(b.w * k + ox);
    cv.height = Math.ceil(b.h * k + oy);
    cv.style.width = cv.width / k + 'px';
    cv.style.height = cv.height / k + 'px';
    // moved onto whole device pixels in layout, which the zoomed panel lands exactly (a transform would be painted
    // from the box's place rounded first)
    cv.style.transform = '';
    cv.style.left = b.x - fx / unit + 'px';
    cv.style.top = -b.y - fy / unit + 'px';
    return (x, y) => [(x - b.x) * k + ox, (b.y - y) * k + oy];
  }

  paintShell(only = null) {
    const cv = this.plate,
      map = this.artCanvas(cv),
      ctx = cv.getContext('2d');
    for (const [name, mesh] of this.shell) {
      const img = this.images?.get(name);
      if (!mesh.hidden && mesh.texture && img && (!only || only(name))) drawMesh(ctx, img, mesh, map);
    }
  }

  controls(pattern) {
    return [...this.shell.keys()]
      .filter(n => pattern.test(n))
      .sort()
      .map(n => {
        const m = this.shell.get(n),
          d = document.createElement('div');
        d.className = 'overview-slot';
        d.dataset.control = n;
        d.hidden = true;
        this.place(d, m.rect);
        this.root.appendChild(d);
        const img = document.createElement('img');
        img.alt = '';
        d.appendChild(img);
        const count = document.createElement('span');
        count.className = 'overview-count';
        d.appendChild(count);
        const c = this.comps.get(n);
        const offset =
          c
            ?.val('Icon_Offset')
            .split(/[\s,]+/)
            .map(Number) || [];
        img.style.marginLeft = (offset[0] || 0) + 'px';
        img.style.marginTop = -(offset[1] || 0) + 'px';
        const textOffset =
            c
              ?.val('Text_Offset')
              .split(/[\s,]+/)
              .map(Number) || [],
          origin = this.origins.get(n) || { x: m.rect.x + m.rect.w / 2, y: m.rect.y + m.rect.h / 2 };
        count.style.left = origin.x - m.rect.x + (textOffset[0] || 0) + 'px';
        count.style.top = m.rect.y + m.rect.h - origin.y - (textOffset[1] || 0) + 'px';
        this.textLabels.set(count, { component: c, left: null, value: '' });
        d.onmouseenter = () => this.game.audio.play(c?.val('Mouse_Over_SFX') || '');
        return { name: n, mesh: m, el: d, img, count, offset, icon: '' };
      });
  }

  place(d, r) {
    Object.assign(d.style, { left: r.x + 'px', top: -r.y - r.h + 'px', width: r.w + 'px', height: r.h + 'px' });
  }

  button(name, label, onClick) {
    const n = name.toUpperCase(),
      m = this.shell.get(n),
      origin = this.origins.get(n),
      c = this.comps.get(n);
    if (!origin) return null;
    const texture = key => c?.val(key).trim().split(/\s+/)[0] || '';
    const art = texture('Icon_Texture_Name') || texture('Blank_Texture_Name'),
      over = texture('Mouse_Over_Texture_Name'),
      r = iconCanvasRect(art);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'native-button';
    b.dataset.control = n;
    const k = +c?.val('Scale') > 0 ? +c.val('Scale') : 1,
      base = m?.rect || { x: origin.x - (r?.w || 24) / 2, y: origin.y - (r?.h || 24) / 2, w: r?.w || 24, h: r?.h || 24 },
      hit =
        k === 1
          ? base
          : { x: base.x + (base.w * (1 - k)) / 2, y: base.y + (base.h * (1 - k)) / 2, w: base.w * k, h: base.h * k };
    this.place(b, hit);
    b.style.setProperty('--art-x', origin.x - hit.x + 'px');
    b.style.setProperty('--art-y', hit.y + hit.h - origin.y + 'px');
    b.style.setProperty('--art-w', (r?.w || 0) * k + 'px');
    b.style.setProperty('--art-h', (r?.h || 0) * k + 'px');
    b.style.setProperty('--art', css(iconUrl(art)));
    b.style.setProperty('--over', css(iconUrl(over)));
    const tip = texture('Tooltip_Text'),
      value = typeof label === 'function' ? label() : label;
    this.buttonLabels.set(b, { label, tip });
    b.title = db.t(tip) || value;
    b.setAttribute('aria-label', value || db.t(tip));
    b.onmouseenter = () => {
      if (!b.disabled) this.game.audio.play(c?.val('Mouse_Over_SFX') || '');
    };
    b.onclick = () => {
      if (!b.disabled) {
        this.game.audio.play(c?.val('Click_SFX') || 'GUI_Button_Press_2_SFX');
        onClick();
      }
    };
    this.root.appendChild(b);
    if (label) this.text(name, label);
    return b;
  }

  text(n, text, left = null) {
    const origin = this.origins.get(n.toUpperCase());
    if (!origin) return null;
    const d = document.createElement('div'),
      c = this.comps.get(n.toUpperCase());
    const off =
      c
        ?.val('Text_Offset')
        .split(/[\s,]+/)
        .map(Number) || [];
    d.className = 'ht';
    d.dataset.control = n.toUpperCase();
    Object.assign(d.style, { position: 'absolute', left: origin.x + (off[0] || 0) + 'px', top: -origin.y - (off[1] || 0) + 'px' });
    this.textLabels.set(d, { component: c, left, value: '' });
    this.root.appendChild(d);
    this.setText(d, text);
    return d;
  }

  put(slot, record, { blank = '', big = true, packed = false } = {}) {
    if (record?.reserved) record = null;
    slot.el.hidden = !record && !blank;
    if (slot.el.hidden) return;
    const u = record?.unit,
      type = u && (u.carries || u.type);
    const icon = record ? overviewIcon(type, this.prefix, big) : '',
      r = iconCanvasRect(icon),
      scale = packed && r?.w >= 52 ? 0.5 : 1;
    const key = icon + '|' + scale;
    if (slot.icon !== key) {
      slot.icon = key;
      slot.img.hidden = !icon;
      if (icon) {
        slot.img.src = iconUrl(icon);
        slot.img.style.width = (r?.w || 50) * scale + 'px';
        slot.img.style.height = (r?.h || 50) * scale + 'px';
      }
      slot.img._icon = r ? icon : '';
      slot.img._iconSrc = slot.img.getAttribute('src');
      slot.img._iconBase = { w: (r?.w || 50) * scale, h: (r?.h || 50) * scale };
    }
    this.queueIconSnap();
    slot.img.style.marginLeft = (slot.offset[0] || 0) + (big && !packed && r?.w >= 52 ? 22 : 0) + 'px';
    slot.img.style.marginTop = -(slot.offset[1] || 0) + (big && !packed && r?.h >= 52 ? 22 : 0) + 'px';
    const wide = big && !packed && r?.w >= 52,
      tall = big && !packed && r?.h >= 52;
    const frames = this.comps.get(slot.name)?.val('Mouse_Over_Texture_Name').trim().split(/\s+/).filter(Boolean) || [];
    const sized = frames.map(n => [n, iconCanvasRect(n)]).filter(([, rc]) => rc),
      base = sized[0]?.[1];
    const frame =
        sized.find(([, rc]) => rc.w > base.w === wide && rc.h > base.h === tall)?.[0] ||
        frames[Math.min(frames.length - 1, (wide ? 1 : 0) + (tall ? 2 : 0))],
      fr = iconCanvasRect(frame);
    slot.el.style.setProperty('--over', css(iconAdditiveUrl(frame)));
    slot.el.style.setProperty('--over-w', (fr?.w || 0) + 'px');
    slot.el.style.setProperty('--over-h', (fr?.h || 0) + 'px');
    slot.el.style.setProperty('--over-x', (wide ? 22 : 0) + 'px');
    slot.el.style.setProperty('--over-y', (tall ? 22 : 0) + 'px');
    const blankRect = iconCanvasRect(blank);
    slot.el.style.setProperty('--blank', css(iconUrl(blank)));
    slot.el.style.setProperty('--blank-w', (blankRect?.w || 0) + 'px');
    slot.el.style.setProperty('--blank-h', (blankRect?.h || 0) + 'px');
    this.setText(slot.count, record?.count > 1 ? String(record.count) : '');
    slot.el.title = record
      ? nameOf(type) || db.t('TEXT_UNKNOWN')
      : db.t(this.comps.get(slot.name)?.val('Tooltip_Text').trim().split(/\s+/)[0]);
    slot.el.setAttribute('role', 'img');
    slot.el.setAttribute('aria-label', slot.el.title);
    if (type) slot.el.dataset.type = type.name;
    else delete slot.el.dataset.type;
  }

  dispose() {
    this._observer?.disconnect();
    this._observer = null;
    if (this._iconSnapFrame) {
      globalThis.cancelAnimationFrame?.(this._iconSnapFrame);
      this._iconSnapFrame = 0;
    }
    releaseCanvas(this.plate);
    this.plate = null;
    for (const cv of this.images?.values?.() || []) releaseCanvas(cv);
    this.images?.clear?.();
    for (const cv of this.textures?.values?.() || []) releaseCanvas(cv);
    this.textures?.clear?.();
    this.textLabels?.clear?.();
    this.buttonLabels?.clear?.();
    this.root?.remove?.();
  }
}
