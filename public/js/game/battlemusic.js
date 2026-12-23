// The music of a mode's battles, chosen by a Lua script on every player's own page, for a mode with <Battle_Music>. The
// script only says which of the game's and the mods' own files to play. Update_Music() runs twice a second. The game's own
// music gives way while the script runs, and is back if the script has an error.
import { db } from '../gamedata.js';
import { loadPageScripts, PageScripts } from './pagescripts.js';
import { moduleName } from './scriptfiles.js';

const EVERY = 500;
const REMEMBERED = 'swr.mode-music.';
const absent = () => undefined;
const EVENTS = { win: 'Music_Event_Tactical_Win', lose: 'Music_Event_Tactical_Lose' };
const LISTS = { battle: 'Music_Event_List_Battle', ambient: 'Music_Event_List_Ambient' };

const filesOf = name => db.music.get(String(name || '').toUpperCase())?.list('Files') || [];

// The files a faction's XML gives it in space.
export function factionMusic(name, kind) {
  const faction = db.faction(String(name)),
    key = String(kind).toLowerCase();
  if (!faction) return [];
  if (EVENTS[key]) return filesOf(faction.str(EVENTS[key]));
  if (!LISTS[key]) throw new Error(`${kind} is no kind of music (Battle, Ambient, Win, Lose)`);
  return filesOf(faction.tuples(LISTS[key]).find(([where]) => where.toUpperCase() === 'SPACE')?.[1]);
}

export class BattleMusic {
  static async create(game, shooter, mode) {
    const script = moduleName(mode.battleMusic),
      music = new BattleMusic(game, shooter, script, ...(await loadPageScripts([script])));
    return music.runs ? music : null;
  }

  constructor(game, shooter, script, fengari, sources) {
    this.game = game;
    this.shooter = shooter;
    this.script = script;
    this.next = 0;
    this.scripts = new PageScripts('Battle music', [script], fengari, sources, () => ({ Music: this.object() }));
  }

  get runs() {
    return this.scripts.has(this.script);
  }

  object() {
    return {
      __wrap: true,
      __name: 'Music',
      Play: (files, options) => this.play(files, options),
      Stop: () => void this.game.audio.stopMusic(),
      Is_Playing: () => !!this.game.audio.music,
      Get_Files: (faction, kind) => factionMusic(faction, kind),
      Get_State: () => this.state(),
      Get_Value: name => this.game.modeDisplay?.values.get(String(name)),
      Remember: (name, text) => remember(name, text),
      Recall: name => recall(name),
      __missing: absent
    };
  }

  // Plays the files in turn from the first one, or the first of them once. Files nobody has are left out.
  play(files, options) {
    const { audio } = this.game,
      missing = audio.missingMusic,
      list = valuesOf(files).map(String).filter(file => !missing?.has(file.toUpperCase()));
    if (!list.length) return false;
    audio.setPlaylist(list, true, options?.Once === true, options?.Fade ?? 1.5, 0);
    return true;
  }

  state() {
    const { game, shooter } = this,
      { world, human } = game,
      fought = world.lastViewerCombat;
    return {
      Time: world.time,
      Faction: human?.factionName || '',
      Is_Choosing: shooter.state === 'deploy' || shooter.state === 'intro',
      Is_Flying: shooter.flying,
      Fought: Number.isFinite(fought) ? Math.max(0, world.time - fought) : undefined,
      Is_Over: !!game.over || !!game.victoryNotified
    };
  }

  // Once a frame. False when the game is to choose the music itself.
  step(now) {
    if (this.runs && now >= this.next) {
      this.next = now + EVERY;
      this.call('Update_Music');
    }
    return this.runs;
  }

  // After something else stopped the music: a pause or a movie.
  resume() {
    if (this.runs) this.call('On_Resume');
    return this.runs;
  }

  call(name) {
    if (this.scripts.defines(this.script, name)) this.scripts.call(this.script, name);
    if (!this.runs) this.game.resumeModeMusic();
  }
}

function valuesOf(list) {
  if (list == null) return [];
  if (typeof list === 'string') return [list];
  if (Array.isArray(list)) return list.filter(value => value != null);
  return Object.values(list);
}

function remember(name, text) {
  try {
    sessionStorage.setItem(REMEMBERED + name, String(text));
  } catch {}
}

function recall(name) {
  try {
    return sessionStorage.getItem(REMEMBERED + name) ?? undefined;
  } catch {
    return undefined;
  }
}
