// What pilots and officers say in the battles of a mode with <Voices> (battleeffects.js reads it): recordings of the game
// and the mods beside it, picked on each player's own page. Nothing of it is part of the battle.
import { db } from '../gamedata.js';

const isThere = event => !!event && !!db.sfx.get(event.trim().toUpperCase())?.list('Samples').length;

export class PilotVoices {
  constructor(shooter, voices) {
    this.shooter = shooter;
    this.voices = voices;
    this.isArriving = false;
    this.tailedSince = null;
    // when a row spoke last, for those that only speak now and then
    this.spoken = new Map();
  }

  // The officer of the player's faction: the one its own lines are named for, else the one the battle script names.
  get officer() {
    const { officers, officerLines } = this.voices,
      { human, modeDisplay } = this.shooter.game,
      named = [...officerLines.map(line => human?.faction?.str(line) || ''), String(modeDisplay?.values.get('Officer') ?? '')];
    for (const name of named) {
      const officer = officers.find(known => name.toUpperCase() === known || name.toUpperCase().startsWith(known + '_'));
      if (officer) return officer;
    }
    return '';
  }

  // The types whose lines the flown craft speaks: its own, its squadron's, and those of the craft that stands in for them.
  speakers() {
    const { me, sq } = this.shooter,
      own = [me?.type, sq?.type].filter(Boolean);
    return [...own, ...own.map(type => db.type(this.voices.speakers.get(type.name.toUpperCase()))).filter(Boolean)];
  }

  // A line is a tag in the XML of the craft or of the faction, or the name of a sound. * is the officer.
  soundOf(line, officer, not) {
    if (line.includes('*') && !officer) return '';
    const name = line.replace('*', officer),
      { human } = this.shooter.game,
      found = [...this.speakers().map(type => type.str(name)), human?.faction?.str(name), name];
    return found.find(event => isThere(event) && !not.some(word => event.toUpperCase().includes(word))) || '';
  }

  say(occasion) {
    const { game } = this.shooter,
      officer = this.officer,
      when = String(occasion).toUpperCase();
    for (const row of this.voices.lines) {
      if (!row.when.includes(when) || (row.officer.length && !row.officer.includes(officer))) continue;
      const sound = row.lines.map(line => this.soundOf(line, officer, row.not)).find(Boolean);
      if (!sound) continue;
      const now = performance.now() / 1000;
      if (now - (this.spoken.get(row) ?? -Infinity) < row.every) return;
      this.spoken.set(row, now);
      game.audio.boostNext = row.volume;
      game.audio.play(sound);
      return;
    }
  }

  // ---- what the battle tells ----

  took() {
    this.isArriving = this.shooter.kind === 'fighter' && this.voices.lines.some(({ when }) => when.includes('ARRIVAL'));
    this.tailedSince = null;
  }

  lost() {
    this.isArriving = false;
    this.say('Lost');
  }

  order(order) {
    this.say(order + '_Order');
  }

  // Once a frame.
  step() {
    const { shooter } = this;
    if (!shooter.flying) return;
    // the pilot speaks when the craft is out of hyperspace
    if (this.isArriving && !shooter.me.hyper) {
      this.isArriving = false;
      this.say('Arrival');
    }
    this.watchTail(shooter.warnings.six > 0);
  }

  // An enemy that stays behind the craft for as long as the row says.
  watchTail(isTailed) {
    if (!isTailed) {
      this.tailedSince = null;
      return;
    }
    const now = performance.now() / 1000,
      row = this.voices.lines.find(({ when }) => when.includes('TAILED'));
    this.tailedSince ??= now;
    if (row && now - this.tailedSince >= row.after) this.say('Tailed');
  }
}
