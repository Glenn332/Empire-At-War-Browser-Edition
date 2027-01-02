import { showPlayers, watchingSides } from './campaignview.js';
import { db } from '../gamedata.js';
import { setComponentText } from './componenttext.js';
import { snapNativeText } from '../nativefont.js';
import { fillSummary, openSummary, battleTime } from './summary.js';
import { typeIcon } from './nativepanel.js';
import { battleHostile } from './galacticbattles.js';
import { openDialog } from './dialogs.js';
import { intelligence, VIS } from './galacticfog.js';
import { fleetsVisibleAt } from './orbitpanes.js';
import { allied } from './galacticrelation.js';
import { ownText } from '../ownlabels.js';

const key = x => String(x || '').toUpperCase();
export const PENDING_SHELLS = ['PENDING_BATTLE_SHELL', 'STORY_PENDING_BATTLE_SHELL'];
const SHELLS = PENDING_SHELLS;
const color = s => {
  const v = String(s || '')
    .split(/[\s,]+/)
    .map(parseFloat)
    .filter(Number.isFinite);
  return v.length >= 3 ? [v[0], v[1], v[2], v[3] ?? 255] : [255, 255, 255, 255];
};
const pendingTimeout = () => db.constants.num('Battle_Pending_Timeout_Seconds', 10);
const nameOf = type => type && (db.t(type.str('Text_ID')) || type.name);

// the auto-resolve result line, "<faction> major space victory at <planet>. Ships lost: n", seen from side me;
// recent events use it for battles that were fought out too
export function battleLine(me, won, space, planetName, mineLost, theirsLost) {
  const a = mineLost,
    b = theirsLost,
    verdict = won ? (b > a * 3 ? 'WIN_MAJOR' : b > a ? 'WIN_REGULAR' : 'WIN_MINOR') : b * 3 < a ? 'LOSS_MAJOR' : a > b ? 'LOSS_REGULAR' : 'LOSS_MINOR';
  return [nameOf(db.faction(me)) || me, planetName, String(a)].reduce(
    (s, v, i) => s.replace('##' + i, v),
    String(db.t(`TEXT_AR_${space ? 'SPACE' : 'LAND'}_${verdict}`))
  );
}

export class PendingBattle {
  constructor(game) {
    this.game = game;
    this.request = null;
    this.resolution = null;
    this.disabled = new Set();
    this.overlay = new Map();
    this.generation = 0;
    this.music = false;
  }

  get busy() {
    return !!(this.request || this.resolution || this.deferred);
  }

  // The same arrival can trigger a story mission and an ordinary battle.
  replaceConflict(mission) {
    const matches = battle => battle && !battle.linked && battle.p === mission.planet && battle.mode === mission.mode;
    if (matches(this.deferred)) this.deferred = null;
    if (matches(this.request)) this.close();
  }

  disable(planet, on) {
    if (on) this.disabled.add(planet);
    else this.disabled.delete(planet);
  }
  restricted(p) {
    return this.disabled.has(p);
  }
  forbidden(request) {
    const campaign = this.game.galaxy?.campaign;
    if (!campaign) return false;
    if (!campaign.bool('Is_Autoresolve_Allowed', true)) return true;
    if (!campaign.bool('Is_Story_Campaign')) return false;
    const name = key(this.game.galaxy.planets[request.p]?.type?.name),
      mode = request.mode === 'land' ? 'LAND' : 'SPACE',
      list = campaign.list('Autoresolve_Exclusion_Locations');
    for (let i = 0; i + 1 < list.length; i += 2) if (key(list[i]) === name && key(list[i + 1]) === mode) return true;
    return mode === 'SPACE' && this.storyLocked(request);
  }
  storyLocked(request) {
    const g = this.game.galaxy,
      p = g?.planets[request.p];
    if (!p) return false;
    const sides = new Set([key(request.attacker), key(request.defender)]),
      flagged = t => !!t?.bool?.('Prevents_Story_Campaign_Autoresolve');
    for (const f of g.fleets || [])
      if (f.planet === p.index && !f.leg && sides.has(key(f.owner)))
        for (const u of f.units) if (!u.dead && (flagged(u.type) || flagged(u.carries))) return true;
    for (const u of p.orbitalStructures || []) if (!u.dead && sides.has(key(u.owner)) && flagged(u.type)) return true;
    return !!p.station && sides.has(key(p.owner)) && flagged(p.station);
  }
  allowed(request) {
    return !this.restricted(request.p) && !this.forbidden(request);
  }
  single(request) {
    return (
      db.constants.bool('AlwaysBypassAutoResolve') ||
      this.restricted(request.p) ||
      this.forbidden(request) ||
      this.tutorial(request) ||
      !!this.game.pendingLinkedTactical
    );
  }
  // the shared "auto-resolve all ground battles" option: land battles settle without the prompt unless a script or
  // the campaign rules out auto-resolve there
  groundAuto(request) {
    return request.mode === 'land' && !!this.game.galaxy?.groundAutoResolve && !this.single(request);
  }
  tutorial(request) {
    const players = this.game.galaxy?.players;
    if (!this.game.net) return !!players?.find(player => key(player.faction) === key(this.game.me))?.tutorial;
    // A spectator must make the same auto-resolve decision as both participants.
    return !!players?.some(
      player => player.tutorial && (key(player.faction) === key(request.attacker) || key(player.faction) === key(request.defender))
    );
  }

  begin(request) {
    const game = this.game;
    if (this.busy) return false;
    if (game.net) return this.netBegin(request);
    if (game.controlsLocked || game.storyMovie?.active) {
      this.deferred = request;
      return true;
    }
    if (!db.constants.bool('Strategic_Queue_Tactical_Battles', true)) return this.fight(request);
    if (game.autoResolveOption || game.galaxy.campaignAutoResolve === 0 || this.groundAuto(request)) return this.resolve(request);
    if (!this.restricted(request.p) && game.battles.overrun(request)) return this.resolve(request, false, true);
    return this.show(request);
  }

  netBegin(request) {
    const game = this.game,
      C = db.constants,
      humans = [request.attacker, request.defender].filter(f => game.isHuman(f));
    if (!game.playable(humans) || (game.setup.options?.autoResolve ?? 2) === 0 || this.groundAuto(request)) return this.resolve(request);
    request.id = this.netCount = (this.netCount || 0) + 1;
    const sides = [request.attacker, request.defender].map(key);
    request.voters = (game.setup.players || [])
      .map((p, i) => (p.human && !p.left && sides.includes(key(p.faction)) ? i : -1))
      .filter(i => i >= 0);
    request.humans = humans;
    // the campaign or a story script can rule out auto-resolve here: the vote only offers the tactical battle
    request.locked = !this.allowed(request);
    request.answers = new Map();
    request.steps = 0;
    request.timeout = Math.max(1, C.num('AutoResolveVoteDefaultTimeOut', 10)) * 30;
    request.fallback = request.locked || C.bool('AutoResolveVoteDefaultToTactical') ? 'fight' : 'resolve';
    this.request = request;
    if (request.voters.includes(game.localPid)) this.openVote(request).catch(error => console.error(error));
    return true;
  }

  tick() {
    if (this.deferred && !this.game.controlsLocked && !this.game.storyMovie?.active) {
      const waiting = this.deferred;
      this.deferred = null;
      this.begin(waiting);
    }
    const r = this.request;
    if (!r?.voters) return;
    if (this.game.held) return;
    r.steps++;
    if (this.vote) this.paintVote();
    if (r.steps >= r.timeout) {
      for (const v of r.voters) if (!r.answers.has(v)) r.answers.set(v, r.fallback);
      this.tally();
    }
  }

  secondsLeft(r) {
    return Math.max(0, Math.ceil((r.deadline - (this.game.now?.() ?? performance.now())) / 1000));
  }

  cast(choice) {
    const r = this.request;
    if (!r?.voters || r.sent || (r.locked && choice !== 'fight')) return;
    r.sent = choice;
    this.game.order({ c: 'battle', id: r.id, choice });
    const ui = this.game.scriptUI;
    for (const id of ['choice_button_left', 'choice_button_right', 'attack_button_single']) ui?.visibility(id, false);
    this.paint();
  }

  answer(faction, id, choice) {
    const r = this.request,
      who = this.game.actingPid;
    if (!r?.voters || r.id !== id || !r.voters.includes(who) || r.answers.has(who) || !['fight', 'resolve'].includes(choice)) return;
    if (r.locked && choice !== 'fight') return;
    r.answers.set(who, choice);
    if (this.vote) this.paintVote();
    this.tally();
  }

  tally() {
    const r = this.request;
    if (!r?.voters || !r.voters.every(v => r.answers.has(v))) return;
    const fight = r.locked || !this.allowed(r) || [...r.answers.values()].includes('fight');
    this.closeVote();
    this.request = null;
    if (fight) this.fight(r);
    else this.resolve(r, true);
  }

  left(pid, faction, gone) {
    const r = this.request;
    if (!r?.voters) return;
    r.voters = r.voters.filter(v => v !== pid);
    if (gone) r.humans = r.humans.filter(f => key(f) !== key(faction));
    if (!this.game.playable(r.humans)) {
      this.closeVote();
      this.request = null;
      this.resolve(r, true);
      return;
    }
    this.tally();
  }

  async openVote(request) {
    const game = this.game,
      dlg = await openDialog('IDD_MP_VOTE_DIALOG', { modal: false });
    if (!dlg) {
      game.order({ c: 'battle', id: request.id, choice: request.fallback });
      return;
    }
    if (this.request !== request) {
      dlg.close();
      return;
    }
    this.vote = dlg;
    const planet = game.galaxy.planets[request.p];
    dlg.setText(
      'IDC_TEXT_MP_VOTE_PLANET_NAME',
      db.t(request.mode === 'land' ? 'TEXT_MP_TACTICAL_LAND_BATTLE_IS_PENDING' : 'TEXT_MP_TACTICAL_SPACE_BATTLE_IS_PENDING') +
        ' ' +
        (db.t(planet.type.str('Text_ID')) || planet.name)
    );
    dlg.setText('IDC_CAPTION', db.t('TEXT_ASK_AUTO_RESOLVE'));
    dlg.setText('IDC_DIALOG_BOX_BUTTON_LEFT', db.t('TEXT_ASK_BUTTON_TACTICAL'));
    dlg.setText('IDC_DIALOG_BOX_BUTTON_RIGHT', db.t('TEXT_ASK_BUTTON_AUTO_RESOLVE'));
    if (request.locked) dlg.enable('IDC_DIALOG_BOX_BUTTON_RIGHT', false);
    const cast = choice => {
      if (request.sent || this.request !== request || (request.locked && choice !== 'fight')) return;
      request.sent = choice;
      game.order({ c: 'battle', id: request.id, choice });
      dlg.enable('IDC_DIALOG_BOX_BUTTON_LEFT', false);
      dlg.enable('IDC_DIALOG_BOX_BUTTON_RIGHT', false);
    };
    dlg.on('IDC_DIALOG_BOX_BUTTON_LEFT', () => cast('fight'));
    dlg.on('IDC_DIALOG_BOX_BUTTON_RIGHT', () => cast('resolve'));
    this.sound(request);
    this.paintVote();
  }
  paintVote() {
    const r = this.request,
      dlg = this.vote;
    if (!r || !dlg) return;
    dlg.setText('IDC_COUNTDOWN_TIMER', String(Math.max(0, Math.ceil((r.timeout - r.steps) / 30))));
    for (let i = 0; i < 9; i++) {
      const v = r.voters[i],
        here = v !== undefined;
      dlg.show(`IDC_NAME_PLAYER_${i}`, here);
      dlg.show(`IDC_RESULT_PLAYER_${i}`, here);
      if (!here) continue;
      const a = r.answers.get(v);
      dlg.setText(`IDC_NAME_PLAYER_${i}`, this.game.setup.players?.[v]?.name || ownText('Player'));
      dlg.setText(
        `IDC_RESULT_PLAYER_${i}`,
        a ? db.t(a === 'fight' ? 'TEXT_ASK_BUTTON_TACTICAL' : 'TEXT_ASK_BUTTON_AUTO_RESOLVE') : db.t('TEXT_WAITING')
      );
    }
  }
  closeVote() {
    if (!this.vote) return;
    this.vote.close();
    this.vote = null;
    if (this.music) {
      this.game.audio?.stopMusic?.();
      this.music = false;
    }
  }

  fight(request) {
    this.game.startBattle(request.p, request.attacker, request.defender, request.mode, request.options);
    if (request.linked && this.game.battle) this.game.battle.linked = request.linked;
    return true;
  }

  async show(request) {
    const game = this.game,
      ui = game.scriptUI,
      generation = ++this.generation;
    const unasked = () => {
      if (!game.net) return this.fight(request);
      this.request = request;
      this.cast('fight');
      return true;
    };
    if (!ui) return unasked();
    this.request = request;
    this.name = this.single(request) ? SHELLS[1] : SHELLS[0];
    game.pauseGalactic(true);
    game.keys?.clear();
    game.dragFleet = game.drag = null;
    game.dragGround = undefined;
    game.dragReach = null;
    game.radar?.flash(request.p);
    game.planetFlash?.(request.p, true);
    for (const n of SHELLS) ui.visibility(n, n === this.name);
    if (this.name === SHELLS[0]) {
      // The stack canvases include the frame. The default buttons would add an empty hexagon over each portrait.
      ui.visibility('graph_left', false);
      ui.visibility('graph_right', false);
      ui.text('choice_button_left', 'TEXT_BUTTON_BEGIN');
      ui.text('choice_button_right', 'TEXT_BUTTON_RESOLVE_BATTLE');
      ui.visibility('choice_button_left', true);
      ui.visibility('choice_button_right', true);
    } else {
      ui.text('attack_button_single', 'TEXT_BUTTON_BEGIN');
      ui.visibility('attack_button_single', true);
    }
    this.sound(request);
    // A command bar part that fails to load must not leave the map paused under the battle music with no prompt:
    // the prompt shows with the parts that did load, or the battle is fought when the prompt itself is missing.
    await ui.ready().catch(error => console.error('Galaxy panels failed to load before the battle prompt', error));
    if (generation !== this.generation || !this.request) return true;
    if (!ui.shells.get(this.name)) {
      if (!game.net) return this.fight(this.close());
      for (const n of SHELLS) ui.visibility(n, false);
      return unasked();
    }
    this.place();
    this.paint();
    ui.play(this.name);
    return true;
  }

  sound(request) {
    const audio = this.game.audio,
      faction = db.faction(this.game.me),
      kind = request.mode === 'land' ? 'Land' : 'Space';
    const sfx = faction?.str(`SFX_Event_Tactical_${kind}_Battle_Pending`);
    if (sfx) audio?.play(sfx);
    const event = db.music.get(key(faction?.str(`Music_Event_Tactical_${kind}_Battle_Pending`)));
    if (event && audio?.setPlaylist) {
      audio.setPlaylist(event.list('Files'), false);
      this.music = true;
    }
  }

  side(request, owner) {
    const g = this.game.galaxy,
      planet = g.planets[request.p],
      defender = key(owner) === key(request.defender);
    const units = g.fleets
      .filter(f => f.planet === request.p && !f.leg && key(f.owner) === key(owner))
      .flatMap(f => f.units.filter(u => !u.dead));
    if (request.mode !== 'land') return { units, count: units.length };
    const friendly = u => allied(request.defender, u.owner);
    const surface = [...planet.garrison, ...(planet.groundStructures || [])].filter(u => !u.dead && friendly(u) === defender);
    const landing = defender ? [] : (request.options.records || []).filter(u => !u.dead);
    const ground = [...surface.filter(u => planet.garrison.includes(u)), ...landing];
    return { units: ground, count: surface.length + landing.length };
  }

  paint() {
    const game = this.game,
      request = this.request,
      ui = game.scriptUI,
      shell = ui?.shells.get(this.name);
    if (!request || !shell?.root) return;
    const comps = ui.comps,
      g = game.galaxy,
      planet = g.planets[request.p],
      scale = game.overlayScale();
    let layer = this.overlay.get(this.name);
    if (!layer) {
      layer = new Map();
      this.overlay.set(this.name, layer);
    }
    const element = (id, tag) => {
      const bone = shell.origins.get(id.toUpperCase());
      if (!bone) return null;
      let el = layer.get(id);
      if (!el) {
        el = document.createElement(tag);
        el.dataset.control = id.toUpperCase();
        layer.set(id, el);
        shell.root.appendChild(el);
        el.style.position = 'absolute';
        el.style.pointerEvents = 'none';
        const index = shell.model?.bones.findIndex(b => b.name.toUpperCase() === id.toUpperCase());
        if (index >= 0) el.dataset.bone = index;
      }
      return { el, bone, comp: comps.get(id.toUpperCase()) };
    };
    const textId = this.name === SHELLS[0] ? 'text_attack_choice' : 'text_attack_single',
      t = element(textId, 'div');
    if (t) {
      const off = (t.comp?.val('Text_Offset') || '').split(/[\s,]+/).map(Number);
      t.el.className = 'ht';
      t.el.style.left = t.bone.x + (off[0] || 0) + 'px';
      t.el.style.top = -t.bone.y - (off[1] || 0) + 'px';
      const kind = request.mode === 'land' ? 'LAND' : 'SPACE',
        body = request.sent
          ? db.t('TEXT_WAITING_FOR_OPPONENT')
          : (db.t(planet.type.str('Text_ID')) || planet.name) + db.t(`TEXT_${game.net ? 'MP_' : ''}TACTICAL_${kind}_BATTLE_IS_PENDING`),
        line = request.voters ? body + ' ' + this.secondsLeft(request) : body;
      t.line = line;
      t.tint = color(db.constants.str('Battle_Pending_Message_Color'));
      setComponentText(t.el, t.comp, line, { scale, tint: t.tint });
    }
    if (this.name === SHELLS[0]) {
      const me = game.me,
        mine = key(me) === key(request.defender) ? request.defender : request.attacker,
        other = mine === request.defender ? request.attacker : request.defender;
      const hostile = g.players.find(p => battleHostile(me, p.faction))?.faction || other;
      for (const [id, owner, tint] of [
        ['graph_left', mine, me],
        ['graph_right', other, hostile]
      ]) {
        const slot = element(id, 'canvas');
        if (!slot) continue;
        slot.el.style.zIndex = String(slot.comp?.num('Base_Layer', 0) ?? 0);
        const { units, count } = this.side(request, owner),
          space = request.mode !== 'land';
        const station = space && key(owner) === key(request.defender) && planet.station ? [{ type: planet.station }] : [];
        const fallback =
          units.length || station.length ? null : db.faction(owner)?.str(space ? 'Fighter_Icon_Name' : 'Infantry_Icon_Name') || null;
        const picture = game.stackPicture(units.length ? units : station, tint, game.graphComp, false, count, fallback);
        slot.el.hidden = !picture;
        if (!picture) continue;
        slot.el.width = picture.width;
        slot.el.height = picture.height;
        slot.el.getContext('2d').drawImage(picture, 0, 0);
        Object.assign(slot.el.style, { left: slot.bone.x + 'px', top: -slot.bone.y + 'px', transform: 'translate(-50%,-50%)' });
        slot.el.setAttribute('role', 'img');
        slot.el.setAttribute('aria-label', db.t(db.faction(tint)?.str('Text_ID')) || tint);
      }
    }
    snapNativeText(shell.root);
  }

  // At the top of the screen, which moves with the shape of the window.
  place() {
    this.game.scriptUI.place(this.name, [0, Math.max(768, (1024 * innerHeight) / innerWidth) / 2]);
  }

  resize() {
    if (!this.request || !this.game.scriptUI?.shells.get(this.name)) return;
    this.place();
    this.paint();
  }
  refreshLanguage() {
    if (this.request) this.paint();
  }

  close({ keepPause = false } = {}) {
    const game = this.game,
      request = this.request;
    this.generation++;
    if (request) {
      for (const n of SHELLS) game.scriptUI?.visibility(n, false);
      game.radar?.flash(request.p, false);
      game.planetFlash?.(request.p, false);
      if (this.music) {
        game.audio?.stopMusic?.();
        this.music = false;
      }
      this.request = null;
      if (!keepPause) game.pauseGalactic(false);
    }
    return request;
  }

  click(name) {
    if (!this.request) return;
    const k = key(name),
      shell = this.name;
    if (this.game.net) {
      if (shell === SHELLS[0] && k === 'CHOICE_BUTTON_RIGHT') this.cast('resolve');
      else if ((shell === SHELLS[0] && k === 'CHOICE_BUTTON_LEFT') || (shell === SHELLS[1] && k === 'ATTACK_BUTTON_SINGLE')) this.cast('fight');
      return;
    }
    if (shell === SHELLS[0] && k === 'CHOICE_BUTTON_RIGHT') this.resolve(this.close({ keepPause: true }), true);
    else if ((shell === SHELLS[0] && k === 'CHOICE_BUTTON_LEFT') || (shell === SHELLS[1] && k === 'ATTACK_BUTTON_SINGLE'))
      this.fight(this.close());
  }

  resolve(request, held = false, silent = false) {
    const game = this.game;
    if (game.net) {
      for (const p of game.galaxy.players) p.bounty = 0;
      const outcome = game.battles.resolveFor(request);
      if (!outcome) return this.fight(request);
      if (!silent && game.campaignEvents) {
        const { p, attacker, defender, mode } = request;
        const planet = game.galaxy.planets[p];
        const name = db.t(planet.type.str('Text_ID')) || planet.name;
        for (const [index, faction] of [attacker, defender].entries()) {
          if (!game.isHuman(faction)) continue;
          const { mine, theirs } = this.losses(outcome, attacker, defender, faction);
          const line = battleLine(faction, outcome.result.winner === index, mode === 'space', name, mine.length, theirs.length);
          game.campaignEvents.add('summary', [line], { faction });
        }
      }
      this.present(request, outcome, silent).catch(error => console.error(error));
      game.ui?.refresh();
      game.overview?.refresh();
      return true;
    }
    if (!held) game.pauseGalactic(true);
    for (const p of game.galaxy.players) p.bounty = 0;
    const outcome = game.battles.resolveFor(request);
    if (!outcome) {
      game.pauseGalactic(false);
      return this.fight(request);
    }
    this.resolution = { request, outcome };
    this.present(request, outcome, silent)
      .catch(error => console.error(error))
      .finally(() => this.finish());
    return true;
  }

  finish() {
    if (!this.resolution) return;
    this.resolution = null;
    this.game.pauseGalactic(false);
    this.game.ui?.refresh();
    this.game.overview?.refresh();
  }

  losses({ sides, result }, attacker, defender, me = this.game.localFaction ?? this.game.me) {
    const
      lost = [new Map(), new Map()],
      dead = [[], []];
    for (let i = 0; i < 2; i++)
      for (const u of sides[i]) {
        if (u.groundBase) continue;
        const kept = u.station ? result.sides[i].stations.has(u) && result.sides[i].stations.get(u) : result.sides[i].alive.has(u);
        if (kept) continue;
        const owner = u.owner ?? [attacker, defender][i],
          at = key(owner) === key(me) ? 0 : !allied(owner, me) ? 1 : -1;
        if (at < 0) continue;
        lost[at].set(u.original, (lost[at].get(u.original) || 0) + 1);
        dead[at].push(u.original);
      }
    return { yours: lost[0], enemy: lost[1], mine: dead[0], theirs: dead[1] };
  }

  sees(planet, viewer) {
    const g = this.game.galaxy,
      v = intelligence(g, planet);
    if (v && v.mask & VIS.FLEET_PRESENCE) return true;
    const fleets = g.fleets.filter(f => f.planet === planet.index && !f.leg);
    return fleetsVisibleAt(g, planet, viewer, fleets);
  }

  // A player who was not in the battle reads about it only if the planet is in view.
  logLines(planetIndex, fighting, lines) {
    const game = this.game;
    if (!fighting && !this.sees(game.galaxy.planets[planetIndex], game.localFaction ?? game.me)) return;
    for (const line of lines) game.galacticLog?.message(line, { color: [255, 24, 39], planet: planetIndex, kind: 'battle' });
  }

  async netResult(line) {
    const dlg = await openDialog('IDD_MP_AUTO_RESOLVE_RESULT_DIALOG', { modal: false }).catch(() => null);
    if (!dlg) return;
    dlg.setText('IDC_RESULTS_TEXT', line);
    dlg.setText('IDC_CANCEL_BUTTON', db.t('TEXT_BUTTON_CLOSE'));
    dlg.show('IDC_DIALOG_CLOSE_BUTTON', false);
    this.dialog = dlg;
    await new Promise(done =>
      dlg.on('IDC_CANCEL_BUTTON', () => {
        dlg.close();
        this.dialog = null;
        done();
      })
    );
  }

  async present(request, outcome, silent) {
    const game = this.game,
      { p, attacker, defender, mode } = request,
      planet = game.galaxy.planets[p];
    const space = mode === 'space',
      planetName = db.t(planet.type.str('Text_ID')) || planet.name;
    const token = (text, ...values) => values.reduce((s, v, i) => s.replace('##' + i, v), text);
    // the battle as a side that fought in it reads it, or as its attacker for one that only watched
    const report = viewer => {
      const fighting = [attacker, defender].some(f => key(f) === key(viewer)),
        me = fighting ? viewer : attacker,
        losses = this.losses(outcome, attacker, defender, me),
        won = allied(me, [attacker, defender][outcome.result.winner]),
        line = battleLine(me, won, space, planetName, losses.mine.length, losses.theirs.length);
      const heroes = [...losses.theirs, ...losses.mine].filter(
        type => type.bool('Is_Named_Hero') || [...type.categories()].some(c => c.includes('HERO'))
      );
      return { ...losses, fighting, won, line, lines: [...heroes.map(type => token(db.t('TEXT_AR_HERO_LOSS'), nameOf(type), planetName)), line] };
    };
    for (const viewer of watchingSides(game)) {
      const { fighting, lines } = report(viewer);
      showPlayers(game, viewer, 'battleLog', p, fighting, lines);
    }
    const local = game.localFaction ?? game.me,
      { yours, enemy, fighting, won, line } = report(local);
    if (silent || !fighting) return;
    if (game.net) return this.netResult(line);
    const dlg = await openSummary();
    if (!dlg) return;
    fillSummary(dlg, {
      title: db.t(won ? 'TEXT_WIN_BATTLE' : 'TEXT_LOST_BATTLE'),
      time: battleTime(0),
      planet: planetName,
      yours,
      enemy,
      icon: typeIcon,
      bounty: game.galaxy.players.find(p => key(p.faction) === key(me))?.bounty || 0,
      collects: !!db.faction(me)?.bool('Benefits_From_Corruption')
    });
    dlg.show('IDC_DIALOG_CLOSE_BUTTON', false);
    dlg.setText('IDC_CONTINUE_BUTTON', db.t('TEXT_BUTTON_RETURN_TO_GALACTIC'));
    this.dialog = dlg;
    await new Promise(done =>
      dlg.on('IDC_CONTINUE_BUTTON', () => {
        dlg.close();
        this.dialog = null;
        done();
      })
    );
  }
}
