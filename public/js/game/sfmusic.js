// Music of a Starfighter battle. Each page chooses its own, from what is happening in the battle:
//   theme   in the Hangar, one of your own faction's themes (the two sides hear different ones); from the opening
//           cutscene on, one of your faction's battle pieces instead (SF_OPENING)
//   battle  the rest of the battle: battle music that belongs to no faction or Hero
//   hero    a Hero has arrived on either side for the first time: everyone hears the Hero's theme, or one of the
//           Hero's faction's if the Hero has none, and then the battle music again. One that arrives while the
//           theme plays waits for it to end.
//   end     the battle is won: everyone hears the winning faction's theme
// Only files the game or the mod already has are named here. One that is missing is skipped (audio.js nextTrack). A
// faction with no list of its own uses what its XML gives it.
// This is a page's own business: nothing here is part of the simulation, so it may use Math.random.

import { db } from '../gamedata.js';
import { sfIdentity, sfOwn, sfSource } from './sffactions.js';
import { activeLoadScreen } from './loadscreen.js';
import { sfSound } from './sfvoice.js';

const FOTR = '1976399102',
  TR = '1125571106',
  CWH = '2794270450',
  HR = '1886416517';

// The opening theme lasts at least this long once the battle is live, and no longer than THEME_MOST (in seconds of
// battle): in between, it gives way when the pilot's side first fights.
const THEME_LEAST = 30;
const THEME_MOST = 80;
// A Hero's theme plays for this long at most, and for this long before another Hero's may cut it short.
const HERO_MOST = 60;
const HERO_HOLD = 20;
// Seconds a new piece takes to come up, while the one before it fades out.
const FADE_IN = 1.5;
// Seconds a piece's own ending fades out over, while the next in the list comes up.
const END_FADE = 4;

const IMPERIAL = {
  start: ['Imperial_March.MP3', 'ESB_The_Imperial_Probe.MP3', 'ANH_Imperial_Attack_2.MP3', 'ROTJ_Approaching_The_Death_Star.MP3'],
  win: ['Imperial_March_Edit.MP3', 'Imperial_March.MP3']
};
const warlord = (...first) => ({ start: [...first, 'FA_The_Might_Of_The_Empire.MP3', 'ANH_Imperial_Attack_2.MP3'], win: ['FA_The_Might_Of_The_Empire.MP3', 'Imperial_March_Edit.MP3'] });

// A faction's themes, by its row in sffactions.js and where it comes from ('base' also serves a mod with none of its
// own): those that open a battle for its pilots, and those for a battle it has won.
export const SF_THEMES = {
  REBELLION: {
    base: {
      start: ['ROTJ_Alliance_Assembly.MP3', 'ANH_Tales_of_a_Jedi_Knight.MP3', 'Rebel_Victory.MP3', 'ROTJ_Shuttle_Tydirium_Appraches_Endor.MP3'],
      win: ['Rebel_Victory.MP3', 'ROTJ_Alliance_Assembly.MP3']
    }
  },
  EMPIRE: { base: IMPERIAL, [TR]: { start: ['FA_The_Might_Of_The_Empire.MP3', ...IMPERIAL.start], win: IMPERIAL.win } },
  ZANN: {
    base: {
      start: ['UND_Zann_Consortium_Theme.MP3', 'UND_Tybers_Plan.MP3', 'UND_Corruption_Has_Begun.MP3'],
      win: ['UND_Zann_Consortium_Theme_Edit.MP3', 'UND_Zann_Consortium_Theme.MP3']
    }
  },
  REPUBLIC: {
    [FOTR]: {
      start: ['Clone_Army_Theme.MP3', 'CW_RepublicFleet.MP3', 'RC_Vode_An.MP3', 'Clone_March.MP3', 'TCW_A_Galaxy_Divided.MP3'],
      win: ['CW_Victory_1.MP3', 'CW_Victory_2.MP3', 'CW_Knighthood.MP3', 'RC_Parjai.MP3']
    },
    [CWH]: { start: ['Space_Republic_P_1.MP3', 'Space_Republic_P_2.MP3'], win: ['Misc_Republic_Victory_2.MP3'] }
  },
  CIS: {
    [FOTR]: {
      start: ['Grievous_Theme.MP3', 'Trade_Federation.MP3', 'TPM_Droid_Invasion_Intro.MP3', 'E_The_Droid_Invasion.MP3'],
      win: ['CIS_Win.MP3', 'Trade_Federation.MP3']
    },
    [CWH]: { start: ['Space_CIS_P_1.MP3', 'E_The_Droid_Invasion.MP3'], win: ['Misc_CIS_Victory_2.MP3'] }
  },
  HUTTS: {
    base: {
      start: ['TOR_Nal_Hutta_Glorious_Jewel.MP3', 'UND_Luke_Confronts_Jabba.MP3', 'UND_Corruption_Has_Begun.MP3'],
      win: ['UND_Zann_Consortium_Theme_Edit.MP3', 'TOR_Nal_Hutta_Glorious_Jewel.MP3']
    }
  },
  NEWREPUBLIC: {
    [TR]: {
      start: ['ROTJ_Alliance_Assembly.MP3', 'Boscovich_Beyond_the_Stars.MP3', 'ANH_Tales_of_a_Jedi_Knight.MP3', 'TFU_General_Kota.MP3'],
      win: ['Rebel_Victory.MP3', 'ROTJ_Alliance_Assembly.MP3']
    }
  },
  ERIADU: { [TR]: warlord('ROTJ_Approaching_The_Death_Star.MP3') },
  MALDROOD: { [TR]: warlord('ESB_The_Imperial_Probe.MP3') },
  PENTASTAR: { [TR]: warlord('ROTJ_Emperors_Throne_Room.MP3') },
  ZSINJ: { [TR]: warlord('Imperial_March.MP3') },
  CSA: {
    [TR]: {
      start: ['ANH_The_Tractor_Beam.MP3', 'TOR_The_Occupation_Of_Balmorra_Chorus.MP3', 'BF2_Galactic_Conquest_Mix.MP3'],
      win: ['TOR_The_Occupation_Of_Balmorra_Chorus.MP3', 'BF2_Galactic_Conquest_Mix.MP3']
    }
  },
  EOTH: {
    [TR]: {
      start: ['Boscovich_Thrawn_Theme.MP3', 'Boscovich_Beyond_the_Stars.MP3', 'Fan_Dark_Side_Themes_Reimagined_by_Daniel_Ciurlizza.MP3'],
      win: ['Boscovich_Thrawn_Theme.MP3']
    }
  },
  MANDALORIANS: {
    base: {
      start: ['UND_Zann_Consortium_Theme.MP3', 'UND_Tybers_Plan.MP3', 'UND_Corruption_Has_Begun.MP3'],
      win: ['UND_Zann_Consortium_Theme_Edit.MP3', 'UND_Zann_Consortium_Theme.MP3']
    }
  },
  BLACK_SUN: {
    base: {
      start: ['UND_Zann_Consortium_Theme.MP3', 'UND_Tybers_Plan.MP3', 'UND_Corruption_Has_Begun.MP3'],
      win: ['UND_Zann_Consortium_Theme_Edit.MP3', 'UND_Zann_Consortium_Theme.MP3']
    }
  },
  // Humanity's Retaliation: the Halo 3 music it carries
  UNSC: {
    [HR]: {
      start: ['halo3battlemusicthebrave.mp3', 'MenuMusic_Brothers_In_Arms_Redux.mp3', 'halo3battlemusicfinishfight.mp3'],
      win: ['Halo3MenuMusic.mp3', 'halo3ambientmusictribute.mp3']
    }
  },
  COVENANT: {
    [HR]: {
      start: ['halo3battlemusicthreegates.mp3', "Halo 3 Soundtrack - (Crow's Nest) Brutes.mp3", 'halo3battlemusicthehour.mp3'],
      win: ['halo3battlemusicthreegates.mp3']
    }
  }
};

// The battle pieces that open a battle for a faction's pilots, from the opening cutscene on: its fleet going in, not its
// theme. A faction with none here has what its XML plays in a space battle.
const IMPERIAL_ATTACK = ['Imperial_Attack_1.MP3', 'ANH_Imperial_Attack_2.MP3', 'TIE_Fighter_Attack.MP3', 'Imperial_Cruiser_Pursuit.MP3'];
const REBEL_ATTACK = ['DS_The_Battle_of_Yavin.MP3', 'R_The_Battle_Rages_On.MP3', 'Rebellion_Advantage.MP3', 'Attacking_The_Blockade.MP3'];
const UNDERWORLD_ATTACK = ['UND_Unexpected_Forces.MP3', 'UND_Underhanded.MP3', 'Space_Pursuit.MP3'];
export const SF_OPENING = {
  REBELLION: REBEL_ATTACK,
  NEWREPUBLIC: REBEL_ATTACK,
  EMPIRE: IMPERIAL_ATTACK,
  ERIADU: IMPERIAL_ATTACK,
  MALDROOD: IMPERIAL_ATTACK,
  PENTASTAR: IMPERIAL_ATTACK,
  ZSINJ: IMPERIAL_ATTACK,
  ZANN: UNDERWORLD_ATTACK,
  HUTTS: [...UNDERWORLD_ATTACK, 'KOTOR2_Nar_Shaddaa_Battle.MP3', 'KOTOR2_Jek_Jek_Tarr_Battle.MP3'],
  CSA: ['KOTOR2_Nar_Shaddaa_Battle.MP3', 'KOTOR2_Jek_Jek_Tarr_Battle.MP3', 'Space_Pursuit.MP3'],
  EOTH: ['Imperial_Cruiser_Pursuit.MP3', 'TIE_Fighter_Attack.MP3'],
  // (the last of each are the Clone Wars Holdout Factions')
  CIS: ['TPM_Droid_Invasion_Intro.MP3', 'CW_Space_Battle_1.MP3', 'CW_Space_Battle_3.MP3', 'Space_Combat_CIS_P_1.MP3', 'Space_Combat_CIS_P_2.MP3'],
  REPUBLIC: ['Battle_of_Coruscant.MP3', 'CW_Space_Battle_2.MP3', 'CW_BattleOfQuell.MP3', 'Space_Combat_Republic_P_1.MP3', 'AOTC_Ambush_On_Coruscant.MP3'],
  MANDALORIANS: UNDERWORLD_ATTACK,
  BLACK_SUN: UNDERWORLD_ATTACK,
  UNSC: ['halo3battlemusicinfiltrate.mp3', 'halo3battlemusicjourney.mp3'],
  COVENANT: ['halo3battlemusicintrusion.mp3', 'halo3battlemusickillademon.mp3']
};

// Heroes (by their Hangar key) whose themes are among the music files. The others have their faction's.
export const SF_HERO_THEMES = {
  DARTH_VADER_TIE_FIGHTER_SQUADRON: ['Vaders_Presence.MP3', 'Imperial_March.MP3'],
  MILLENNIUM_FALCON: ['ANH_Millenium_Falcon.MP3'],
  RED_SQUADRON: ['DS_The_Battle_of_Yavin.MP3'],
  WEDGE_ANTILLES_ROGUE_XWING_MP: ['Rogue_Squadron_Main_Theme.MP3'],
  // the bounty hunters' own, where a mod has it (the base game does not)
  SLAVE_I: ['BH_Main_Theme.MP3'],
  KATH_SCARLET: ['BH_Main_Theme.MP3']
};

const up = f => String(f).toUpperCase();

export function shuffled(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const k = Math.floor(random() * (i + 1));
    [out[i], out[k]] = [out[k], out[i]];
  }
  return out;
}

const spaceTracks = (faction, tag) => {
  const t = faction?.tuples?.(tag).find(q => up(q[0]) === 'SPACE');
  return (t && db.music.get(up(t[1]))?.list('Files')) || [];
};

// A faction's themes: its row's, else what its XML plays in space and when it wins.
export function themesOf(factionName, source = sfSource()) {
  const id = sfIdentity(factionName, source),
    own = sfOwn(SF_THEMES[id], source) || SF_THEMES[id]?.base;
  const f = db.faction?.(factionName),
    open = SF_OPENING[id] || spaceTracks(f, 'Music_Event_List_Battle');
  if (own) return { id, open, ...own };
  return {
    id: id + ':' + factionName,
    open,
    start: spaceTracks(f, 'Music_Event_List_Ambient'),
    win: db.music.get(up(f?.str('Music_Event_Tactical_Win') || ''))?.list('Files') || []
  };
}

// Both sides' battle music, without any that is some faction's or Hero's theme.
export function battleTracks(factionNames, source = sfSource()) {
  const themes = new Set();
  for (const bySource of Object.values(SF_THEMES)) {
    const t = sfOwn(bySource, source) || bySource.base;
    for (const f of t ? [...t.start, ...t.win] : []) themes.add(up(f));
  }
  for (const l of Object.values(SF_HERO_THEMES)) for (const f of l) themes.add(up(f));
  const all = new Map();
  for (const n of factionNames) for (const f of spaceTracks(db.faction?.(n), 'Music_Event_List_Battle')) if (!all.has(up(f))) all.set(up(f), f);
  const plain = [...all].filter(([k]) => !themes.has(k)).map(([, f]) => f);
  return plain.length ? plain : [...all.values()];
}

export class SfMusic {
  constructor(game, audio) {
    this.game = game;
    this.audio = audio;
    this.state = '';
    this.since = 0;
    this.liveAt = null;
    // the Heroes whose theme has played (side and key), and one waiting for the opening's piece to end
    this.heard = new Set();
    this.later = null;
    const sides = game.world.teams.filter(t => t.id >= 0 && !t.mapSide);
    this.battle = shuffled(battleTracks(sides.map(t => t.factionName || t.faction)));
    this.mine = themesOf(game.human?.factionName || game.human?.team?.factionName);
    // music under voices and at the end as a Starfighter battle has it (audio.js)
    audio.sfMix = true;
    audio.standIn = sfSound;
    // (the theme starts once the loading screen is gone: update)
  }

  now() {
    return this.game.world.time;
  }

  // One of `list`, and the others after it in case it is missing: never the one that was played for `key` last time.
  choose(key, list) {
    const at = 'swr.sfmusic.' + key;
    let last = null;
    try {
      last = sessionStorage.getItem(at);
    } catch {}
    const missing = this.audio.missingMusic,
      have = list.filter(f => !missing?.has(up(f)));
    const order = shuffled(have);
    if (order.length > 1 && order[0] === last) order.push(order.shift());
    try {
      if (order[0]) sessionStorage.setItem(at, order[0]);
    } catch {}
    return order;
  }

  // Plays `files`: one of them once when `once`, else all of them in turn. False when there is nothing to play.
  play(state, files, once) {
    if (!files.length) return false;
    this.state = state;
    this.since = this.now();
    this.audio.setPlaylist(files, true, once, 0, FADE_IN, 0, END_FADE);
    return true;
  }

  theme() {
    if (!this.play('theme', this.choose('start.' + this.mine.id, this.mine.start), true)) this.fight();
  }

  fight() {
    // (goes on from a different track each time)
    if (this.battle.length > 1) this.battle.push(this.battle.shift());
    if (!this.play('battle', this.battle, false)) this.state = 'battle';
  }

  // A Hero's first arrival on a side; after the opening's piece, if that is still playing.
  hero(key, team) {
    if (this.state === 'end') return;
    const id = (team?.id ?? '') + ':' + up(key);
    if (this.heard.has(id)) return;
    this.heard.add(id);
    if (this.state === 'theme') {
      this.later = [key, team];
      return;
    }
    if (this.state === 'hero' && this.now() - this.since < HERO_HOLD) return;
    const own = SF_HERO_THEMES[up(key)];
    if (own && this.play('hero', this.choose('hero.' + key, own), true)) return;
    const name = team?.factionName || team?.faction;
    if (!name) return;
    const t = themesOf(name);
    this.play('hero', this.choose('start.' + t.id, t.start), true);
  }

  // The battle is won: the winning side's theme, for the losers too.
  end(team) {
    if (this.state === 'end') return;
    const t = themesOf(team?.factionName || team?.faction);
    if (!this.play('end', this.choose('win.' + t.id, t.win.length ? t.win : t.start), true)) this.state = 'end';
  }

  // Plays what suits the battle again, after something else (a pause, a movie) stopped the music.
  resume() {
    if (this.state && this.state !== 'end') this.fight();
  }

  // The opening cutscene: the pilot's side going into battle. (Its theme's time is counted from the battle going live.)
  opening() {
    if (this.state !== 'theme' || this.opened) return;
    this.opened = true;
    const files = this.choose('open.' + this.mine.id, this.mine.open || []);
    if (!files.length) return;
    this.play('theme', files, true);
    // (the battle music after it starts on another piece)
    const at = this.battle.findIndex(f => up(f) === up(files[0]));
    if (at === 0 && this.battle.length > 1) this.battle.push(this.battle.shift());
  }

  // The Hero theme that waited for the opening's piece.
  playLater() {
    const [key, team] = this.later;
    this.later = null;
    this.heard.delete((team?.id ?? '') + ':' + up(key));
    this.hero(key, team);
  }

  onEvent(kind, d) {
    if (kind === 'sfOpening') this.opening();
    else if (kind === 'sfPlayerSpawned' && d?.entry?.hero) this.hero(d.entry.key, d.player?.team);
    else if (kind === 'sfPhaseBanner' && d?.kind === 'hero_arrival' && d.heroKey) this.hero(d.heroKey, this.game.world.teams.find(q => q.id === d.attackerTeamId));
  }

  update() {
    const mode = this.game.world.starfighterMode,
      t = this.now();
    if (!mode || this.state === 'end') return;
    if (!this.state) {
      if (!activeLoadScreen()) this.theme();
      return;
    }
    if (mode.matchLive && this.liveAt === null) this.liveAt = t;
    // a theme that has played through
    const over = !this.audio.music;
    // (before the battle is live, the Hangar's theme gives way only to the opening's piece: another theme follows it)
    if (this.state === 'theme' && over && this.liveAt === null && !this.opened) this.theme();
    else if (this.state === 'theme') {
      const live = this.liveAt === null ? -1 : t - this.liveAt;
      const fought = this.liveAt !== null && (this.game.world.lastViewerCombat ?? -1e9) > this.liveAt;
      if (over || live >= THEME_MOST || (live >= THEME_LEAST && fought)) {
        this.fight();
        if (this.later) this.playLater();
      }
    } else if (this.state === 'hero' && (over || t - this.since >= HERO_MOST)) this.fight();
  }
}
