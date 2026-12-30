import { db } from '../gamedata.js';
import { snapshot, putSave, listSaves, deleteSave } from './savegame.js';
import { ownText } from '../ownlabels.js';

// Timed autosaves on the galaxy map, set in Tweaks: every window.autosaveMinutes minutes of unpaused play the game is
// saved into one of window.autosaveKeep slots (gcauto1, gcauto2, ...). Each autosave writes the empty or oldest slot,
// so the list never holds more autosaves than the setting; slots past a lowered setting are removed at the next one.
// In multiplayer only the host saves, with its own settings, and tells every player through a lockstep command so the
// notice shows in each one's advisor tooltip. A multiplayer galaxy saves into slots of its own (gcmpauto1, ...): it
// runs in a frame, where saves skip the browser's cross-tab lock (see savegame.js), so no other tab may write them.
const PREFIX = 'gcauto',
  MP_PREFIX = 'gcmpauto',
  RETRY = 5;
const label = () => String(db.t('TEXT_GUI_AUTO_SAVE') || '').replace(/^[\s[\]]+|[\s[\]]+$/g, '') || 'Auto Save';
const slotOf = (id, prefix = PREFIX) => (id.startsWith(prefix) && /^\d+$/.test(id.slice(prefix.length)) ? +id.slice(prefix.length) : 0);

function allowed(game) {
  const s = game.setup || {};
  return !!(
    game.galaxy &&
    !game.over &&
    !game.noSave &&
    (!game.net || game.net.host) &&
    // the host saves alone, so it waits for the galactic AI to finish its choices instead of finishing them early
    !(game.net && game.ai?.goals?.selecting) &&
    !game.galaxy.observer &&
    !game.battle &&
    !game.mpBattles?.current &&
    !game.pendingBattle?.busy &&
    !game.pendingLinkedTactical &&
    !game.storyMovie?.pausesMode &&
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
    // no timed saves for now (a dedicated server nobody is on)
    this.held = false;
  }

  get minutes() {
    return Math.max(0, +window.autosaveMinutes || 0);
  }

  get keep() {
    return Math.max(1, Math.round(+window.autosaveKeep || 1));
  }

  // real: seconds of unpaused galaxy-map play since the last frame (in multiplayer, of lockstep ticks on the host)
  step(real) {
    const minutes = this.minutes;
    if (!minutes || this.held) {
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

  // A save outside the timer. Returns whether the game is saved: not while a battle or a choice holds the galaxy.
  async saveNow() {
    return !this.writing && allowed(this.game) ? this.save() : false;
  }

  // Returns a promise of whether it worked.
  save() {
    const g = this.game;
    let snap;
    try {
      // the game text is "[Auto Save]" (some mods drop a bracket); it leads the name here, so without the brackets
      snap = snapshot(g, label() + ' - ' + g.saveName());
    } catch (e) {
      // the story scripts can refuse for a moment; try again shortly
      console.warn('autosave', e?.message || e);
      this.waited = this.minutes * 60 - RETRY;
      return Promise.resolve(false);
    }
    this.waited = 0;
    this.lastTime = g.galaxy.time;
    this.writing = true;
    return this.write(snap)
      .then(
        () => {
          if (g.over) return true;
          // (a dedicated server has no seat to give an order from)
          if (g.net?.lock?.hostPlayer === -1) g.campaignEvents?.add('autosave', []);
          else if (g.net) g.order({ c: 'autosaved' });
          else announceAutosave(g);
          return true;
        },
        e => {
          console.warn('autosave', e?.message || e);
          g.message?.(label() + ': ' + (e?.message || db.t('TEXT_SAVE_FAILED')));
          return false;
        }
      )
      .finally(() => {
        this.writing = false;
      });
  }

  async write(snap) {
    const keep = this.keep,
      prefix = this.game.net ? MP_PREFIX : PREFIX,
      slotIn = id => slotOf(id, prefix),
      saves = await listSaves().catch(() => []),
      slots = saves.filter(s => slotIn(s.id));
    for (const s of slots) if (slotIn(s.id) > keep) await deleteSave(s.id).catch(() => {});
    const used = new Map(slots.filter(s => slotIn(s.id) <= keep).map(s => [slotIn(s.id), s.saved || '']));
    let slot = 0;
    for (let i = 1; i <= keep && !slot; i++) if (!used.has(i)) slot = i;
    if (!slot) slot = [...used].sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] - b[0]))[0][0];
    await putSave(snap, prefix + slot);
    return slot;
  }
}

// "Auto Save: Game Saved" in the advisor tooltip and the log; other players of a multiplayer game see whose machine
// holds the save
export function announceAutosave(game, from = null) {
  const host = from && !game.net?.host ? (game.setup?.players || []).find(p => p.human && p.peer === 0)?.name : '';
  game.galacticLog?.message(label() + ': ' + (db.t('TEXT_SAVED_OK') || ownText('Game Saved')) + (host ? ' (' + host + ')' : ''), {
    urgent: false,
    color: [0, 193, 91]
  });
}
