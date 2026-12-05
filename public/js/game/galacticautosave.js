import { db } from '../gamedata.js';
import { snapshot, putSave, listSaves, deleteSave } from './savegame.js';

// Timed autosaves on the galaxy map, set in Tweaks: every window.autosaveMinutes minutes of unpaused play the game is
// saved into one of window.autosaveKeep slots (gcauto1, gcauto2, ...). Each autosave writes the empty or oldest slot,
// so the list never holds more autosaves than the setting; slots past a lowered setting are removed at the next one.
const PREFIX = 'gcauto',
  RETRY = 5;
const slotOf = id => (id.startsWith(PREFIX) && /^\d+$/.test(id.slice(PREFIX.length)) ? +id.slice(PREFIX.length) : 0);

function allowed(game) {
  const s = game.setup || {};
  return !!(
    game.galaxy &&
    !game.over &&
    !game.noSave &&
    !game.net &&
    !game.galaxy.observer &&
    !game.battle &&
    !game.pendingBattle?.busy &&
    !game.pendingLinkedTactical &&
    !game.storyMovie?.pausesMode &&
    !s.net &&
    !s.attract &&
    !s.benchmark &&
    !s.linkedTactical
  );
}

export class GalacticAutosave {
  constructor(game) {
    this.game = game;
    this.waited = 0;
    this.writing = false;
    this.lastTime = null;
  }

  get minutes() {
    return Math.max(0, +window.autosaveMinutes || 0);
  }

  get keep() {
    return Math.max(1, Math.round(+window.autosaveKeep || 1));
  }

  // real: seconds of unpaused galaxy-map play since the last frame
  step(real) {
    const minutes = this.minutes;
    if (!minutes) {
      this.waited = 0;
      return;
    }
    this.waited += real;
    if (this.waited < minutes * 60 || this.writing || !allowed(this.game)) return;
    // nothing moved since the last one (a story pause that still counts as running, say): no new save
    if (this.lastTime === this.game.galaxy.time) {
      this.waited = 0;
      return;
    }
    this.save();
  }

  save() {
    const g = this.game;
    let snap;
    try {
      // the game text is "[Auto Save]" (some mods drop a bracket); it leads the name here, so without the brackets
      const label = String(db.t('TEXT_GUI_AUTO_SAVE') || '').replace(/^[\s[\]]+|[\s[\]]+$/g, '') || 'Auto Save';
      snap = snapshot(g, label + ' - ' + g.saveName());
    } catch (e) {
      // the story scripts can refuse for a moment; try again shortly
      console.warn('autosave', e?.message || e);
      this.waited = this.minutes * 60 - RETRY;
      return;
    }
    this.waited = 0;
    this.lastTime = g.galaxy.time;
    this.writing = true;
    this.write(snap)
      .catch(e => console.warn('autosave', e?.message || e))
      .finally(() => {
        this.writing = false;
      });
  }

  async write(snap) {
    const keep = this.keep,
      saves = await listSaves().catch(() => []),
      slots = saves.filter(s => slotOf(s.id));
    for (const s of slots) if (slotOf(s.id) > keep) await deleteSave(s.id).catch(() => {});
    const used = new Map(slots.filter(s => slotOf(s.id) <= keep).map(s => [slotOf(s.id), s.saved || '']));
    let slot = 0;
    for (let i = 1; i <= keep && !slot; i++) if (!used.has(i)) slot = i;
    if (!slot) slot = [...used].sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] - b[0]))[0][0];
    await putSave(snap, PREFIX + slot);
    return slot;
  }
}
