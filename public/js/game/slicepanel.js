import { db } from '../gamedata.js';
import { iconCanvasRect, iconUrl } from '../icons.js';
import { NativePanel, loadNativePanelAssets, tintShell } from './nativepanel.js';
import { encyclopediaLines } from './galacticencyclopedia.js';
import { componentLines } from './componenttext.js';

const css = url => (url ? `url("${url}")` : 'none');
export const loadSliceAssets = () => loadNativePanelAssets('target_type_back', 'i_neutralize_hero.alo');

export class SlicePanel extends NativePanel {
  constructor(game, data) {
    super(game, data, 'slice-panel', db.t('TEXT_SLICE_DIALOG_TITLE'));
    this.images = tintShell(this);
    this.open = false;
    this.state = null;
    this.blocker = document.createElement('div');
    this.blocker.className = 'market-blocker';
    this.blocker.hidden = true;
    document.body.insertBefore(this.blocker, this.root);
    // The original campaign uses an icon grid. The expansion adds names and prices beside each icon.
    this.grid = this.shell.has('S_0000');
    this.heading = this.text(this.grid ? 'S_TITLE' : 'H_TITLE', '');
    this.lines = [];
    this.slots = this.controls(this.grid ? /^S_\d{4}$/ : /^H_\d{4}$/);
    this.columns = this.slots.filter(slot => slot.name.slice(2, 4) === '00').length || 1;
    this.lastFrame = Math.ceil(this.slots.length / this.columns) - 1;
    this.closeControl = this.grid ? 'S_CLOSE' : 'H_CLOSE';
    const labeledSlots = this.grid ? [] : this.slots;
    this.names = labeledSlots.map((_, i) => this.text('h_name_' + String(i).padStart(2, '0'), ''));
    this.names2 = labeledSlots.map((_, i) => this.extraLine('h_name_' + String(i).padStart(2, '0')));
    this.prices = labeledSlots.map((_, i) => this.text('h_price_' + String(i).padStart(2, '0'), ''));
    this.closeButton = this.button(
      this.closeControl,
      () => db.t('TEXT_BUTTON_CANCEL'),
      () => this.close()
    );
    const over = this.comps.get(this.slots[0]?.name)?.val('Mouse_Over_Texture_Name').trim().split(/\s+/)[0] || '',
      r = iconCanvasRect(over);
    this.slots.forEach((slot, i) => {
      slot.el.style.setProperty('--over', css(iconUrl(over)));
      slot.el.style.setProperty('--over-w', (r?.w || 0) + 'px');
      slot.el.style.setProperty('--over-h', (r?.h || 0) + 'px');
      slot.el.style.setProperty('--over-x', '0px');
      slot.el.style.setProperty('--over-y', '0px');
      slot.el.onclick = () => {
        if (slot.el.getAttribute('aria-disabled') !== 'true' && slot.row) this.choose(slot.row);
      };
      slot.el.onmouseenter = () => {
        if (slot.row) {
          this.game.galacticLog?.encyclopedia?.showType(slot.row.type, false);
          if (slot.el.getAttribute('aria-disabled') !== 'true')
            this.game.audio.play(this.comps.get(slot.name)?.val('Mouse_Over_SFX') || '');
        }
      };
      slot.el.onmouseleave = () => this.game.galacticLog?.encyclopedia?.hide();
    });
    this.paint();
  }

  extraLine(name) {
    const el = this.text(name, '');
    if (!el) return el;
    const o = this.origins.get(name.toUpperCase()),
      off = this.comps.get(name.toUpperCase())?.val('Text_Offset2').trim().split(/\s+/).map(Number) || [0, 0];
    el.style.top = -o.y - (off[1] || 0) + 'px';
    el.style.left = o.x + (off[0] || 0) + 'px';
    return el;
  }

  show({ actor, planet, rows, respawn, only }) {
    if (
      this.open ||
      !this.slots.length ||
      !rows.length ||
      this.game.battle ||
      this.game.baseLayout?.open ||
      this.game.marketPanel?.open ||
      this.game.corruptionPanel?.open
    )
      return false;
    this.open = true;
    if (!this.game.net) this.game.story?.generic?.('slice_dialog');
    this.state = { actor, planet, rows: rows.slice(0, this.slots.length), respawn, only };
    this.root.hidden = this.blocker.hidden = false;
    this.game.mouse.in = false;
    this.game.keys.clear();
    this.reflowText();
    this.fill();
    this.refresh();
    return true;
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.state = null;
    this.game.galacticLog?.encyclopedia?.hide();
    this.root.hidden = this.blocker.hidden = true;
    for (const slot of this.slots) slot.row = null;
  }

  choose(row) {
    const { actor, planet, respawn, only } = this.state,
      game = this.game;
    this.close();
    if (!game.net) game.story?.generic?.('slice');
    game.executeSliceChoice?.(actor, planet, row, only, respawn);
    game.ui?.refresh();
  }

  fill() {
    const { rows } = this.state,
      frame = Math.floor((rows.length - 1) / this.columns);
    this.frame = frame;
    this.paint();
    const shift = (this.lastFrame - frame) * 43;
    for (const el of this.lines) {
      this.textLabels.delete(el);
      el.remove();
    }
    this.lines = [];
    const description = this.grid ? 'TEXT_STEAL' : 'TEXT_HERO',
      origin = this.origins.get(description),
      size = this.comps
        .get(description)
        ?.val('Size')
        .trim()
        .split(/\s+/)
        .map(value => parseInt(value, 10)) || [57, 10];
    encyclopediaLines(db.t('TEXT_SLICE_DIALOG_DESCRIPTION'), size[0]).forEach((line, index) => {
      const label = this.text(description, line);
      if (!label) return;
      label.style.top = -origin.y - shift + index * size[1] + 'px';
      this.lines.push(label);
    });
    const closeMesh = this.shell.get(this.closeControl),
      closeLabel = this.root.querySelector(`.ht[data-control="${this.closeControl}"]`),
      closeOrigin = this.origins.get(this.closeControl),
      offset = this.comps.get(this.closeControl)?.val('Text_Offset').trim().split(/\s+/).map(Number) || [0, 0];
    if (closeMesh && this.closeButton) this.closeButton.style.top = -closeMesh.rect.y - closeMesh.rect.h - shift + 'px';
    if (closeLabel && closeOrigin) closeLabel.style.top = -closeOrigin.y - (offset[1] || 0) - shift + 'px';
    this.setText(this.heading, db.t('TEXT_SLICE_DIALOG_TITLE'));
  }

  refresh() {
    if (!this.open) return;
    const { actor, rows } = this.state,
      game = this.game,
      player = game.galaxy.players.find(p => String(p.faction).toUpperCase() === String(actor.owner).toUpperCase());
    const credits = player?.credits ?? 0;
    const tint = (el, color) => {
      const label = this.textLabels.get(el);
      if (label) {
        label.tint = color;
        this.setText(el, label.source ?? label.value);
      }
    };
    this.slots.forEach((slot, i) => {
      const row = rows[i];
      slot.row = row || null;
      slot.el.hidden = !row;
      for (const el of [this.names[i], this.names2[i], this.prices[i]]) if (el) el.hidden = !row;
      if (!row) {
        slot.el.setAttribute('aria-disabled', 'true');
        return;
      }
      const icon = row.type.str('Icon_Name') || 'i_button_temporary.tga',
        r = iconCanvasRect(icon);
      slot.img.hidden = false;
      slot.img.src = iconUrl(icon);
      slot.img.style.width = (r?.w || 43) + 'px';
      slot.img.style.height = (r?.h || 43) + 'px';
      const usable = row.chance > 0 && credits >= row.cost;
      if (!this.grid) {
        const name = db.t(row.type.str('Text_ID')) || row.type.name,
          [first, second] = componentLines(this.comps.get('H_NAME_' + String(i).padStart(2, '0')), name, this.scale),
          color = usable ? [255, 255, 255, 255] : [128, 128, 128, 255];
        this.setText(this.names[i], first || '');
        this.setText(this.names2[i], second || '');
        this.setText(this.prices[i], '$ ' + Math.trunc(row.cost + 0.5));
        for (const label of [this.names[i], this.names2[i], this.prices[i]]) tint(label, color);
      }
      slot.img.style.filter = usable ? '' : 'brightness(0.5)';
      slot.el.setAttribute('aria-disabled', usable ? 'false' : 'true');
    });
  }

  resize() {
    super.resize();
    if (this.images) this.paint();
  }
  paint() {
    this.paintShell(name => name === `FRAME_ALT${this.frame ?? this.lastFrame}`);
  }
}
