import { installLinkedPresentation } from './linkedpresentation.js';
import { GalacticMovies } from './galacticmovies.js';
import { linkedParent } from './linktactical.js';
import { StoryPlots } from './storyplots.js';
import { StoryFlags } from './storyflags.js';
import { TacticalCampaign } from './tacticalcampaign.js';
import { aiPlayerTypes, difficultyAdjustment } from './landbrain.js';
import { db } from '../gamedata.js';
import { setRetreatDisabled } from './retreat.js';
import { loadTacticalCameraData } from './tacticalcameradata.js';
import { sandboxGate, sandboxPlot, setSandboxObjectives } from './tacticalsandbox.js';
import { openRetryDialog } from './retrydialog.js';
import { storyWorldReward } from './storyworldrewards.js';
import { installTacticalSpeech } from './tacticalspeech.js';
import { setBattlePower } from './battlepowers.js';
import { pollUnitMotion, pollGarrisons, recordMoveOrder } from './tacticalunitevents.js';
const key = s =>
  String(s || '')
    .replace(/\\/g, '/')
    .toUpperCase();
// a multiplayer battle, on the page (its lockstep session) or on the battle thread
export const lockstepBattle = game => !!(game?.setup?.net || game?.lockstepBattle);
const atoi = s => parseInt(String(s ?? '').trim(), 10) || 0;
const present = s => s !== undefined && s !== null && String(s).trim().length > 0;
export class TacticalStoryHost extends StoryPlots {
  // page: the parts that need a page (tacticalstorypage.js), given where there is one
  static async create(game, scripts, { restoring = false, page = null } = {}) {
    if (!game.tacticalCampaign && game.setup.campaign?.galaxy) game.tacticalCampaign = await TacticalCampaign.create(game);
    const host = (game.tacticalStory = new TacticalStoryHost(game, scripts));
    host.page = page;
    page?.installTacticalNotices(game);
    for (const request of game.setup.campaign?.storyPlots || []) await host.readPlot(request.name, '', request.owner);
    if (sandboxGate(game)) await host.readPlot(sandboxPlot(game), '', game.human?.factionName || game.factions?.[game.me]);
    if (game.setup.tacticalStoryPlot)
      await host.readPlot(game.setup.tacticalStoryPlot, '', host.storySide());
    if (host.galaxy || host.plots.size) await host.loadControlTypes();
    if (host.galaxy) await host.applyCampaignControl();
    await installTacticalSpeech(game, host);
    installLinkedPresentation(game, scripts);
    const at = game.ui?.bar?.movieAt;
    if (!game.movies && at && typeof document !== 'undefined')
      game.movies = new GalacticMovies(game, null, { anchor: [at.x, at.y], root: game.ui.bar.root });
    if (game.setup.linkedTactical) {
      game.tacticalCameraData = await loadTacticalCameraData();
      if (page) page.installTacticalMission(game, scripts);
      else game.installMissionScripts?.(scripts);
    }
    if (scripts) {
      scripts.story = host;
      for (const plot of host.plots.values()) if (plot.scriptName) plot.instance = scripts.addStoryScript(plot.scriptName, plot);
      if (scripts.storyInstances.length && !restoring) await scripts.warm();
    }
    if (!restoring) host.update();
    return host;
  }
  constructor(game, scripts) {
    super();
    this.game = game;
    this.scripts = scripts;
    this.plots = new Map();
    this.eventTypes = new Map();
    this.timedEvents = new Set();
    this.errors = new Map();
    this.missing = new Map();
    this.storyGoals = [];
    this.storyGoalId = 0;
    this.resetDepth = 0;
    this.time = 0;
    this.galaxy = game.tacticalCampaign?.galaxy;
    this.flags = new StoryFlags(this.galaxy?.storyFlagsSaved || game.setup.campaign?.galaxy?.storyFlags);
    if (this.galaxy) this.galaxy.storyFlagSnapshot = () => this.flags.snapshot();
    this.planets = new WeakMap();
    this.disableDepth = 0;
  }
  currentStoryPlot() {
    return this.scripts?.current?.plot;
  }
  absent(kind) {
    return name => (/^[A-Z]/.test(name) ? () => this.unsupported(kind + '.' + name) : undefined);
  }
  unsupported(name) {
    this.missing.set(name, (this.missing.get(name) || 0) + 1);
  }
  invokeStoryCallback(inst, name) {
    this.scripts?.storyCallback(inst, name);
  }
  planet(p) {
    if (!p) return undefined;
    let wrapper = this.planets.get(p);
    if (wrapper) return wrapper;
    const owner = () => this.scripts?.world.players.find(player => key(player.factionName) === key(p.owner));
    wrapper = {
      __wrap: true,
      __name: p.name,
      __planet: p,
      Is_Valid: () => true,
      Get_Type: () => this.scripts?.type(p.type),
      Get_Owner: () => this.scripts?.player(owner()),
      Is_Planet_Destroyed: () => !!p.destroyed,
      __missing: this.absent('Planet')
    };
    this.planets.set(p, wrapper);
    return wrapper;
  }
  reward(e) {
    if (this.commonReward(e)) return;
    const p = e.rewards,
      game = this.game,
      manager = game.world.tacticalSuperweapons || this;
    switch (e.reward) {
      case '':
        break;
      case 'CREDITS': {
        const owner = key(e.plot?.owner || this.storySide()),
          amount = parseFloat(p[0]) || 0,
          w = game.world;
        if (w.credits && game.factions) {
          const side = game.factions.findIndex(f => key(f) === owner);
          if (side >= 0) w.credits[side] = Math.max(0, w.credits[side] + amount);
        } else {
          const pl = (w.players || []).find(q => key(q.factionName) === owner);
          if (pl) pl.credits = Math.max(0, pl.credits + amount);
        }
        break;
      }
      case 'POSITION_CAMERA':
      case 'SCROLL_CAMERA': {
        const u = (game.world.units || []).find(x => !x.dead && key(x.type?.name) === key(p[0]));
        if (!u) break;
        const o =
          e.reward === 'POSITION_CAMERA'
            ? String(p[1] || '')
                .split(',')
                .map(n => parseFloat(n) || 0)
            : [0, 0];
        if (game.view && game.landBattle !== false && 'dist' in game.view) {
          game.view.x = u.x + (o[0] || 0);
          game.view.y = u.y + (o[1] || 0);
        } else if (game.renderer) {
          game.renderer.x = u.x + (o[0] || 0);
          game.renderer.y = u.y + (o[1] || 0);
        }
        break;
      }
      case 'USE_RETRY_DIALOG':
        game.useRetry = true;
        break;
      case 'ACTIVATE_RETRY_DIALOG':
        if (game.openRetryDialog) game.openRetryDialog();
        else openRetryDialog(game);
        break;
      case 'DISABLE_REINFORCEMENTS': {
        if (!String(p[0] ?? '').trim()) break;
        const on = (parseInt(p[0], 10) || 0) === 0,
          list = (game.reinforcementsEnabled ||= {});
        const off = (game.world.reinforcementsOff ||= new Set());
        for (const f of p[1] ? [p[1]] : game.factions || game.world.players?.map(q => q.factionName) || []) {
          list[key(f)] = on;
          if (on) off.delete(key(f));
          else off.add(key(f));
        }
        game.ui?.refresh?.();
        // the flag is the galaxy player's own too: the battles after this one start with it
        this.galaxyReward(e);
        break;
      }
      case 'SET_ADVISOR': {
        const owner = e.plot?.owner || this.storySide();
        (game.advisorEnabled ||= {})[key(owner)] = (parseInt(p[0], 10) || 0) !== 0;
        break;
      }
      case 'ENABLE_FOW': {
        const on = (parseInt(p[0], 10) || 0) !== 0;
        if (game.world) game.world.fog = on;
        if (game.setup) game.setup.fog = on;
        this.galaxyReward(e);
        break;
      }
      case 'SET_SANDBOX_OBJECTIVES':
        if (!setSandboxObjectives(this, game, e.plot, db.constants))
          this.errors.set(e.name, 'Unable to set sandbox objectives due to missing subplot');
        break;
      case 'LINK_TACTICAL':
        if (!linkedParent(game)?.queueLinkedTactical(p)) this.unsupported('Reward.LINK_TACTICAL');
        break;
      case 'ENABLE_VICTORY':
        if (parseInt(p[0], 10)) {
          if (manager.disableDepth > 0) manager.disableDepth--;
          if (!manager.disableDepth) game.tacticalVictory?.release();
        } else manager.disableDepth++;
        break;
      case 'VICTORY': {
        const quiet = !!parseInt(p[1], 10);
        if (game.storyTacticalVictory) {
          if (game.storyTacticalVictory(p[0], quiet) === false) this.unsupported('Reward.VICTORY:' + p[0]);
          break;
        }
        const team = (this.scripts?.world || game.world).teams.find(t => key(t.factionName) === key(p[0]));
        if (!team || !game.tacticalVictory) {
          this.unsupported('Reward.VICTORY:' + p[0]);
          break;
        }
        manager.disableDepth = 0;
        game.tacticalVictory.request(team, 16, quiet ? 30 : 210, 0, quiet);
        break;
      }
      case 'ENABLE_BOUNTY_COLLECTION':
        if (game.world.bounty) game.world.bounty.enabled = true;
        break;
      case 'DISABLE_BOUNTY_COLLECTION':
        if (game.world.bounty) game.world.bounty.enabled = false;
        break;
      case 'DISABLE_RETREAT':
        setRetreatDisabled(p[0], (parseInt(p[1], 10) || 0) !== 0);
        break;
      case 'FORCE_RETREAT': {
        const c = game.world?.retreat;
        if (c && !c.active) c.requestByFaction(p[0]);
        break;
      }
      case 'HIDE_AUTORESOLVE':
        break;
      case 'SPEECH':
        if (p[0]) game.audio?.speech?.replace(p[0]);
        break;
      case 'MULTIMEDIA':
        if (p[0])
          game.showScreenText?.({
            id: p[0],
            textId: p[0],
            text: db.t(p[0]),
            duration: p[1] ? +p[1] : 5,
            variable: p[2] || '',
            remove: !!p[3],
            teletype: !p[4] || +p[4] !== 0,
            color: p[5] || ''
          });
        if (p[7]) game.audio?.speech?.replace(p[7]);
        if (p[8]) game.movies?.play(p[8], String(p[9] ?? '').trim() !== '0');
        break;
      case 'COMMANDBAR_MOVIE':
        if (p[0]) game.movies?.play(p[0], String(p[1] ?? '').trim() !== '0');
        break;
      case 'STOP_COMMANDBAR_MOVIE':
        game.movies?.stop();
        break;
      case 'SCREEN_TEXT':
        game.showScreenText?.({
          id: p[0],
          textId: p[0],
          text: db.t(p[0]),
          duration: p[1] ? +p[1] : 5,
          variable: p[2] || '',
          remove: !!p[3],
          teletype: !p[4] || +p[4] !== 0,
          color: p[5] || ''
        });
        break;
      case 'DESTROY_OBJECT': {
        // the first object of the type takes a million damage, as the original does
        const target = this.scripts?.objectsOfType?.(p[0])[0];
        if (target) target.Take_Damage?.(1e6);
        else this.errors.set(e.name, 'Unable to find object ' + p[0] + ' to destroy');
        break;
      }
      case 'CHANGE_OWNER': {
        // the first object of the type, or as many as param 3 says ("0": all), as on the galaxy
        const faction = db.faction(p[1])?.name,
          scripts = this.scripts;
        if (!faction || !scripts?.objectsOfType) break;
        const player = scripts.findPlayer(faction),
          list = scripts.objectsOfType(p[0]),
          count = present(p[2]) ? (atoi(p[2]) === 0 ? list.length : Math.min(atoi(p[2]), list.length)) : Math.min(1, list.length);
        for (const o of list.slice(0, count)) o.Change_Owner?.(player);
        break;
      }
      case 'NEW_POWER_FOR_ALL':
      case 'REMOVE_POWER_FROM_ALL': {
        const type = db.type(p[0]),
          owner = e.plot?.owner || this.storySide();
        if (!type || !present(p[1])) break;
        if (setBattlePower(game.world, owner, type.name, p[1], e.reward === 'REMOVE_POWER_FROM_ALL')) game.world.refreshBonuses?.(type);
        break;
      }
      case 'TRIGGER_AI': {
        // read by that faction's AI scripts through Check_Story_Flag; a faction without a computer player here has
        // no AI to trigger, as in the original
        const faction = db.faction(p[1])?.name;
        if (!faction || !p[0] || !this.computerFaction(faction)) break;
        const flags = (this.aiFlags ||= new Map()),
          id = key(faction);
        if (!flags.has(id)) flags.set(id, new Set());
        flags.get(id).add(key(p[0]).trim() + '|' + (present(p[2]) ? key(p[2]).trim() : ''));
        break;
      }
      case 'START_MOVIE': {
        const name = String(p[0] || '').trim();
        if (!name || this.moviesOff) break;
        const done = () => (this.moviesDone ||= []).push(name);
        // in multiplayer the story moves on at once on every machine, as the galaxy does
        if (game.setup?.net || !game.playStoryMovie?.(name, done)) done();
        break;
      }
      case 'DISABLE_MOVIES':
        this.moviesOff = atoi(p[0]) !== 0;
        break;
      case 'ENABLE_EVENT':
      case 'DISABLE_EVENT': {
        const type = key(p[0]).trim();
        if (type === 'TUTORIAL_CLICK_GUI') {
          // the button itself is the page's
          if (!this.game.forwardStoryReward?.(e)) this.page?.tutorialReward(this, e);
          break;
        }
        if (!/^(TUTORIAL_|STORY_)/.test(type)) break;
        const blocked = (game.blockedEvents ||= new Set());
        if (e.reward === 'ENABLE_EVENT') blocked.delete(type);
        else blocked.add(type);
        break;
      }
      case 'GIVE_BLACK_MARKET': {
        const owner = e.plot?.owner || this.storySide(),
          w = game.world;
        if (!present(p[0]) || !w) break;
        if (Array.isArray(w.market)) {
          const side = (game.factions || []).findIndex(f => key(f) === key(owner));
          if (side >= 0 && !(w.market[side] ||= []).some(n => key(n) === key(p[0]))) w.market[side].push(p[0]);
        } else {
          const market = (w.market ||= {}),
            name = Object.keys(market).find(f => key(f) === key(owner)) || owner;
          if (!(market[name] ||= []).some(n => key(n) === key(p[0]))) market[name].push(p[0]);
        }
        this.galaxyReward(e);
        break;
      }
      case 'SET_TECH_LEVEL': {
        const player = this.scripts?.findPlayer?.(p[0])?.__player;
        // a land side's tech level is read-only (it follows the campaign): the galaxy's replay raises it there
        const level = Math.max(player?.techLevel || 0, Math.trunc(+p[1] || 0));
        if (player && level !== player.techLevel)
          try {
            player.techLevel = level;
          } catch {}
        this.galaxyReward(e);
        break;
      }
      case 'TUTORIAL_PLAYER':
      case 'LOAD_CAMPAIGN':
      // a player's build list and tech cap are the galaxy player's own: they change there, as in the original game
      case 'BUILDABLE_UNIT':
      case 'LOCK_UNIT':
      case 'ENABLE_BUILDABLE':
      case 'DISABLE_BUILDABLE':
      case 'SET_MAX_TECH_LEVEL':
        // the galaxy's share: it takes these when the battle hands back
        this.galaxyReward(e);
        break;
      case 'SWITCH_CONTROL':
        if (p[0] && p[1]) {
          this.switchControl(p[0], p[1]);
          if (this.galaxy?.players?.some(player => key(player.faction) === key(p[0]))) this.galaxyReward(e);
        }
        break;
      default:
        // On the battle thread the page's share goes to the page (forwardStoryReward).
        if (!(storyWorldReward(this, e) || this.page?.tutorialReward(this, e) || this.game.forwardStoryReward?.(e)))
          this.unsupported('Reward.' + e.reward);
    }
  }
  async loadControlTypes() {
    this.controlTypes = new Map((await aiPlayerTypes()).map(profile => [profile.name, profile]));
  }
  async applyCampaignControl() {
    const game = this.game;
    const land = this.scripts?.land || game.landBattle;
    if (land ? !game.switchLandControl : !game.addComputerPlayer) return;
    const players = land ? game.players : game.world.players;
    for (const [index, player] of players.entries()) {
      if (player.human) continue;
      const faction = land ? game.factions[index] : player.factionName;
      const campaignPlayer = this.galaxy.players.find(candidate => key(candidate.faction) === key(faction));
      if (campaignPlayer?.ai) this.switchControl(faction, campaignPlayer.ai);
    }
    await Promise.all(land ? game.ai.map(controller => controller?.ready) : game.ais.map(controller => controller.brainReady));
  }
  // The controller is independent of the player slot. Human removes the controller without transferring ownership.
  switchControl(faction, playerTypeName) {
    if (!faction || !playerTypeName) return;
    const game = this.game;
    const land = this.scripts?.land || game.landBattle;
    const side = land ? game.factions.findIndex(name => key(name) === key(faction)) : -1;
    const player = land ? game.world.sidePlayers[side] : game.world.players.find(candidate => key(candidate.factionName) === key(faction));
    const campaignPlayer = this.galaxy?.players?.find(candidate => key(candidate.faction) === key(faction));
    if (!player && !campaignPlayer) return;
    const controller = land ? game.ai[side] : game.ais?.find(candidate => candidate.player === player);
    const current = land ? controller?.playerType : player?.aiPlayerType;
    const active = land ? controller && !controller.disabled && (!game.players[side].human || controller.playerType) : controller;
    const previous = current || db.faction(faction)?.str('Basic_AI') || 'None';
    const human = key(playerTypeName) === 'HUMAN';
    if (!human && active && key(previous) === key(playerTypeName) && this.controlTypes?.has(previous)) return;
    const profile = human ? null : this.controlTypes?.get(playerTypeName);
    if (!human && !profile) this.errors.set('AI control ' + faction, 'Unrecognized AI player type: ' + playerTypeName);
    else this.errors.delete('AI control ' + faction);
    (this.pendingControl ||= new Map()).set(key(faction), profile?.name || 'Human');
    if (!player) return;

    const commander = land ? game.scripts?.commanders[side] : controller;
    if (commander) this.stopController(commander, player, land ? side : null);
    if (land) game.switchLandControl(side, profile);
    else this.switchSpaceControl(player, controller, profile);
  }
  stopController(commander, player, side) {
    const game = this.game;
    const land = side !== null;
    const plans = this.scripts?.plans;
    for (const plan of plans?.live || []) {
      if (plan.ai !== commander) continue;
      plan.gside = undefined;
      plans.stop(plan);
    }
    (land ? game.goals : game.world.goals)?.sides.delete(land ? side : commander);
    for (const instance of this.scripts?.instances || []) {
      if (!instance.fs || instance.player !== player) continue;
      this.scripts.drop(instance);
      instance.state = 'over';
    }
  }
  switchSpaceControl(player, controller, profile) {
    const game = this.game;
    const faction = player.factionName;
    if (controller) game.ais.splice(game.ais.indexOf(controller), 1);
    player.aiPlayerType = profile?.name || 'Human';
    const replacement = profile && game.addComputerPlayer(player);
    if (game.ai === controller && game.ais) game.ai = game.ais[0];
    if (!player.human) {
      this.applySpaceDifficulty(player, null);
      if (replacement) {
        const adjustment = difficultyAdjustment(faction, player.difficulty || game.setup.difficulty, profile).then(value => {
          if (game.ais.includes(replacement)) this.applySpaceDifficulty(player, value);
        });
        replacement.brainReady = Promise.all([replacement.brainReady, adjustment]).then(() => replacement.brain);
      }
    }
  }
  applySpaceDifficulty(player, adjustment) {
    if (player.adjust === adjustment) return;
    player.adjust = adjustment;
    for (const unit of this.game.world.units || []) {
      if (unit.player !== player || unit.dead) continue;
      const fraction = unit.maxShield ? unit.shield / unit.maxShield : 0;
      unit.applyBonuses();
      unit.shield = unit.maxShield * fraction;
    }
  }
  // Rewards whose effect is on the galaxy (tech, Black Market, campaign loads, the galactic pause): the galaxy replays
  // them when the battle hands back, since the original runs them on the one player and galaxy both modes share.
  galaxyReward(e) {
    (this.galaxyRewards ||= []).push({
      reward: e.reward,
      rewards: (e.rewards || []).map(v => String(v ?? '')),
      owner: e.plot?.owner || null,
      name: e.name || ''
    });
  }
  computerFaction(faction) {
    const game = this.game;
    if (this.scripts?.land || game.landBattle) {
      const side = (game.factions || []).findIndex(name => key(name) === key(faction));
      return side >= 0 && !!game.ai?.[side] && !game.ai[side].disabled && (!game.players?.[side]?.human || !!game.ai[side].playerType);
    }
    return (game.ais || []).some(controller => key(controller.player.factionName) === key(faction));
  }
  // Check_Story_Flag in a battle: a TRIGGER_AI flag of the player's faction, for the target the script names.
  checkAIFlag(player, name, target, clear) {
    const p = player?.__player,
      faction = p?.factionName ?? this.game.factions?.[p?.side],
      flags = this.aiFlags?.get(key(faction));
    if (!flags) return false;
    const of = this.scripts?.of(target),
      where = target?.__planet?.name || (of ? (of.scriptType || of.type)?.name : '') || '',
      id = key(name).trim() + '|' + key(where).trim();
    const result = flags.has(id);
    if (result && clear) flags.delete(id);
    return result;
  }
  // The local player plays at the level of its battle side, else the level the game was set up with.
  storyDifficulty() {
    const human = key(this.storySide()),
      player = (this.game.world?.players || []).find(candidate => key(candidate.factionName) === human),
      level = key(player?.difficulty || this.game.setup?.difficulty || 'normal');
    return level === 'EASY' || level === 'HARD' ? level : 'NORMAL';
  }
  controlFor(faction) {
    return this.pendingControl?.get(key(faction)) || null;
  }
  update() {
    this.time = this.game.world.time;
    while (this.moviesDone?.length) this.signal('STORY_MOVIE_DONE', this.moviesDone.shift());
    this.pollEvents();
    this.pollDestroyed();
    this.pollProximity();
    this.pollFogReveal();
    pollUnitMotion(this);
    pollGarrisons(this);
  }
  pollFogReveal() {
    const objects = (this.eventTypes.get('STORY_FOG_OBJECT_REVEAL') || []).filter(e => this.waiting(e)),
      points = (this.eventTypes.get('STORY_FOG_POSITION_REVEAL') || []).filter(e => this.waiting(e));
    if (!objects.length && !points.length) return;
    const game = this.game,
      w = this.scripts?.world || game.world;
    if (!w?.viewFogged) return;
    const me = key(this.storySide()),
      fogged = this.foggedFor(w, me),
      lead = u => (u?.isSquad ? u.fighters?.[0] : u) || u,
      typeName = u => key((u.scriptType || u.type || lead(u)?.type)?.name);
    for (const e of points) {
      if (e.plot?.owner && key(e.plot.owner) !== me) continue;
      if (!fogged(parseFloat(e.params[0]) || 0, parseFloat(e.params[1]) || 0)) this.fire(e);
    }
    if (!objects.length) return;
    const all = [...(w.selectables?.() || []), ...(w.units || [])].filter(u => u && !u.dead);
    for (const e of objects) {
      if (e.plot?.owner && key(e.plot.owner) !== me) continue;
      const wanted = String(e.params[0] || '')
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(key);
      if (all.some(u => wanted.includes(typeName(u)) && !fogged(lead(u).x, lead(u).y))) this.fire(e);
    }
  }
  // Whether a spot is in the fog for the story side. Alone that is what this machine shows; in multiplayer each machine
  // shows its own side's fog, so the story side's sight is worked out from where its units stand, alike everywhere.
  foggedFor(w, side) {
    const game = this.game;
    if (!lockstepBattle(game)) return (x, y) => w.viewFogged(x, y);
    if (game.setup.fog === false) return () => false;
    if (w.sightEyes) {
      const index = (game.factions || []).findIndex(f => key(f) === side);
      if (index < 0) return () => false;
      const { eyes, all } = w.sightEyes(index);
      return (x, y) => !all && !eyes.some(([ex, ey, r2]) => (x - ex) ** 2 + (y - ey) ** 2 <= r2);
    }
    const player = (w.players || []).find(p => key(p.factionName) === side);
    if (!w.fog || !player || (player.bit && w.fogLifted & player.bit)) return () => false;
    const eyes = (w.units || []).filter(o => !o.dead && o.player?.team === player.team && o.revealRange > 0);
    return (x, y) => !eyes.some(o => (x - o.x) ** 2 + (y - o.y) ** 2 <= o.revealRange ** 2);
  }
  selected(list) {
    for (const s of list || []) if (s?.type?.name) this.signal('STORY_SELECT_UNIT', s.type.name);
  }
  command(world, cmd) {
    if (cmd?.c === 'tutorialInput') {
      if (cmd.name === 'click' || cmd.name === 'drag_select') this.generic(cmd.name);
      return;
    }
    const all = [...(world?.units || []), ...(world?.squads || [])],
      find = id => (id ? all.find(u => u.id === id && !u.dead) : null),
      units = (Array.isArray(cmd?.u) ? cmd.u : []).map(find).filter(Boolean);
    if (cmd?.c === 'move' && !cmd.t && cmd.x !== undefined)
      for (const u of units) {
        const at = { x: +cmd.x || 0, y: +cmd.y || 0, z: +cmd.z || 0 };
        recordMoveOrder(this, u, at);
        this.commanded(u.type?.name, at);
      }
    else if (cmd?.c === 'formmove')
      for (const [id, x, y] of Array.isArray(cmd.p) ? cmd.p : []) {
        const unit = find(id),
          at = { x: +x || 0, y: +y || 0, z: 0 };
        recordMoveOrder(this, unit, at);
        this.commanded(unit?.type?.name, at);
      }
    else if (cmd?.c === 'guard' && cmd.t) {
      const target = find(cmd.t);
      if (target) for (const u of units) this.guarded(u.type?.name, target.type?.name);
    } else if (cmd?.c === 'attack' && cmd.t && cmd.hp >= 0) {
      const hardpoint = find(cmd.t)?.hardpoints?.[cmd.hp];
      if (hardpoint?.def?.name) this.signal('STORY_ATTACK_HARDPOINT', hardpoint.def.name);
    }
  }
  storyNames(s) {
    return String(s || '')
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(key);
  }
  storyObjects(names) {
    const w = this.scripts?.world || this.game.world,
      all = [...(w.selectables?.() || []), ...[...(this.game.world?.mapObjects?.values() || [])].flat()];
    return all.filter(u => u && !u.dead && names.includes(key((u.scriptType || u.type)?.name)));
  }
  commanded(type, at) {
    if (!type) return;
    for (const e of this.eventTypes.get('STORY_COMMAND_UNIT') || []) {
      if (!this.waiting(e) || !this.storyNames(e.params[0]).includes(key(type))) continue;
      const targets = this.storyNames(e.params[1]),
        range = parseFloat(e.params[2]) || 0;
      if (!targets.length || range === 0) {
        this.fire(e);
        continue;
      }
      if (this.storyObjects(targets).some(t => Math.hypot((t.x || 0) - at.x, (t.y || 0) - at.y, (t.z || 0) - at.z) < range)) this.fire(e);
    }
  }
  guarded(type, target) {
    if (!type || !target) return;
    for (const e of this.eventTypes.get('STORY_GUARD_UNIT') || []) {
      if (!this.waiting(e)) continue;
      const units = this.storyNames(e.params[0]),
        guards = this.storyNames(e.params[1]),
        i = units.indexOf(key(type));
      if (i >= 0 && guards[i] === key(target)) this.fire(e);
    }
  }
  pollProximity() {
    const list = (this.eventTypes.get('STORY_UNIT_PROXIMITY') || []).filter(e => this.waiting(e));
    if (!list.length) return;
    const game = this.game,
      w = this.scripts?.world || game.world,
      me = key(this.storySide()),
      lead = u => (u?.isSquad ? u.fighters?.[0] : u) || u,
      typeName = u => key((u.scriptType || u.type || lead(u)?.type)?.name),
      // a squadron answers to its team container's name too (Rogue_Squadron_Space_Story_Container)
      named = (list, u) => list.includes(typeName(u)) || (!!u.teamType && list.includes(key(u.teamType.name))),
      // a fighter is an object of its own, as in the original: a named one inside a squadron (AotR's Rogue_1_XWing_story
      // in Rogue Squadron) counts by its own type
      all = [...(w.selectables?.() || []), ...[...(game.world.mapObjects?.values() || [])].flat()]
        .filter(u => u && !u.dead)
        .flatMap(u => (u.isSquad && u.fighters?.length > 1 ? [u, ...u.fighters.filter(f => f && !f.dead)] : [u])),
      mine = all.filter(u => !u.mapMarker && key(this.factionOf(u)) === me && !u.container && !u.inside);
    const names = s =>
      String(s || '')
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(key);
    for (const e of list) {
      if (e.plot?.owner && key(e.plot.owner) !== me) continue;
      const want = names(e.params[0]),
        targets = all.filter(u => named(names(e.params[1]), u)),
        range = parseFloat(e.params[2]) || 0;
      if (!targets.length) continue;
      const near = mine.some(u => {
        if (want.length && !named(want, u)) return false;
        const a = lead(u);
        return targets.some(t => {
          const b = lead(t);
          return Math.hypot((b.x || 0) - (a.x || 0), (b.y || 0) - (a.y || 0), (b.z || 0) - (a.z || 0)) < range;
        });
      });
      if (near) this.fire(e);
    }
  }
  // The side the battle's story is told for. Alone that is this machine's player; in multiplayer every machine has to
  // agree, so it is the side whose campaign story asked for the battle (else the first side people play), whoever
  // this machine plays or watches.
  storySide() {
    const game = this.game;
    if (!lockstepBattle(game)) return game.human?.factionName || this.factionOf({ side: game.me });
    const asked = game.setup.linkedTactical?.player,
      people = (this.scripts?.world || game.world)?.players?.filter(p => p.human) || [];
    return asked || people[0]?.factionName || game.setup.players?.find(p => p.human)?.faction || '';
  }
  // Whether the story hears this player's orders: alone the local player's, in multiplayer the story side's.
  hearsOrdersOf(player) {
    if (!lockstepBattle(this.game)) return player === this.game.human;
    return !!player && key(player.factionName) === key(this.storySide());
  }
  reinforceOwner(e) {
    return e.plot?.owner || this.storySide();
  }
  factionOf(u) {
    return u?.player?.factionName ?? this.game.factions?.[u?.side] ?? '';
  }
  // The faction must still have a selectable combat object that counts toward
  // victory. A surviving build-pad turret or civilian need not be hunted down.
  countsForElimination(unit) {
    if (unit.arriving || unit.forming) return true;
    const type = unit.type;
    if (!type) return false;
    const cache = (this.eliminationTypes ||= new WeakMap());
    if (!cache.has(type)) {
      const land = this.scripts?.land ?? !!this.game.world.sidePlayers;
      const relevant = type.bool('Victory_Relevant') || type.bool(land ? 'Land_Victory_Relevant' : 'Space_Victory_Relevant');
      const selectable = land
        ? [...type.list('Behavior'), ...type.list('LandBehavior')].some(behavior => key(behavior) === 'SELECTABLE')
        : type.behaviors().has('SELECTABLE');
      cache.set(type, relevant && selectable);
    }
    return cache.get(type);
  }
  pollDestroyed() {
    const list = this.eventTypes.get('STORY_CHECK_DESTROYED');
    if (!list?.length) return;
    const w = this.game.world,
      all = [...(w.units || []), ...(w.squads || [])].filter(u => !u.dead);
    for (const e of list) {
      if (e.disabled || e.completed || !(e.active ?? this.prerequisites(e)) || e.plot?.active === false) continue;
      const mode = key(e.params[1]),
        faction = key(e.params[0]),
        mine = u => key(this.factionOf(u)) === faction;
      let done = false;
      if (mode === 'DESTROY_ALL_INDIGENOUS_SPAWNERS') {
        const t = key(e.params[2]);
        done = !!t && !all.some(u => key(u.type?.name) === t);
      } else if (mode === 'DESTROY_ALL' || mode === 'DESTROY_ALL_UNITS') {
        const includeStructures = mode === 'DESTROY_ALL';
        done = !!faction && !all.some(unit => mine(unit) && (includeStructures || !unit.structure) && this.countsForElimination(unit));
      } else if (mode === 'DESTROY_ALL_STRUCTURES') done = !!faction && !all.some(u => mine(u) && u.structure);
      if (done) this.fire(e);
    }
  }
  report() {
    return {
      plots: [...this.plots.values()].map(p => ({ name: p.name, owner: p.owner, script: p.scriptName, state: p.instance?.state })),
      errors: Object.fromEntries(this.errors),
      missing: Object.fromEntries(this.missing)
    };
  }
}
