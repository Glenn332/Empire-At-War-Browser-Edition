// The HUD's Starfighter methods (UI, ui.js): flying, targeting, the Hangar, cutscenes and squadron orders.
import { activePad } from './padcursor.js';
import { displayName } from './sfnotices.js';
import { craftVoice } from './sfvoice.js';
import { db } from '../gamedata.js';
import { directState } from './sim.js';
import { showLiveScoreboard, hideLiveScoreboard } from './sfscoreboard.js';
import { AcademyLessons } from './sfacademyui.js';
import { ChaseView } from './chaseview.js';
import { PlayerFlightInput } from './sfplayerflight.js';
import { gunsLocked } from './sfheat.js';
import { CHARGE_TIME, sfAltFire } from './sfaltfire.js';
import { starfighterCapabilities } from './sfdefs.js';
import { SF_HERO_RULES, heroAbilityView, heroAbilityBlock } from './sfheroabilities.js';
import { FlightFeel } from './sfflightfeel.js';
import { playerZLeash } from './sfflight.js';
import { floorAt } from './sffloor.js';
import { BattlefrontHUD } from './sfhud.js';
import { actionNear, directShots, followUp, frameShot, openingShots, seen, startNow } from './sfcinema.js';
import { BattleWatch, FleetScene } from './sfscene.js';
import { FLEET_ENDING } from './sfshots.js';
import { HangarPicker } from './sfhangar.js';
import { activeLoadScreen } from './loadscreen.js';
import { sbfLog } from './sflog.js';
import { officerForFaction } from './sffactions.js';
import { hardcoreOn } from './sfhardcore.js';
import { HitSound } from './sfreticle.js';
import { slipHides, slipOut } from './sfslip.js';

// Seconds left on a battle clock that are called out; how often (ms) a tail and leaving the battle sound at most, and
// how long a craft must sit on the pilot's tail first.
const SF_CLOCK_CALLS = [60, 10];

const SF_TAIL_ALARM_EVERY = 15000;

const SF_TAIL_HOLD = 1500;

// How many of the craft that hit the pilot's own are kept for Target My Attacker.
const ATTACKERS_KEPT = 6;

// Target Ahead (ui.js aimedAt): how far along the nose it looks, how near the aim line a hardpoint counts as aimed at,
// and how much of a unit's drawn radius counts as its body.
const AIM_REACH = 6000,
  AIM_HP_REACH = 45,
  AIM_BODY = 0.75;

// How long (ms) the ceiling or floor warning stays after the craft leaves the limit.
const ZEDGE_SHOW = 1600;

// A Starfighter cutscene cannot be skipped for this long after it starts (seconds).
const SF_SKIP_AFTER = 1.5;

// (seconds left of the Hangar countdown from which the picked craft's cockpit is made: the whole countdown, so the
// pick the Hangar opens on is made in its first frame, as the load screen lifts, and a new pick when it is made)
const SF_COCKPIT_WARM_AT = 60;

export const uiMethods = ({ rideFrac }) => ({
  togglePossession(forceEntity = null) {
    if (this.direct && !forceEntity) {
      if (this.world?.starfighterMode) return; // Cockpit-only Starfighter Space Battle mode: no RTS exit
      return this.releaseDirect();
    }
    if (!forceEntity && !this.game.setup?.spaceBattlefront) {
      this.game.message('Turn on Squadron piloting in Skirmish Advanced Settings to pilot fighters', 'bad');
      return;
    }
    const e =
      forceEntity ||
      this.selection.find(s => !s.dead && s.player === this.player && (s.isSquad ? s.fighters.length > 0 : s.isFighter));
    if (!e) {
      this.game.message('Select one of your starfighter squadrons to pilot', 'bad');
      return;
    }
    this.cancelPlacing();
    this.arm(null);
    const D = directState();
    D.battlefront = true;
    if (this.game.lock) {
      // The battle takes control (and makes this craft ours to fly) when our first bfSteer lands; see applyDirect.
      this.lockDirect = D;
      this.mpSteerKey = '';
      this.mpSteerAt = 0;
    } else {
      e.setOrder({ kind: 'idle' });
      e.direct = D;
    }
    const fi = (this.flightInput ||= new PlayerFlightInput());
    fi.reset();
    const leadInit = e.isSquad ? e.fighters.find(f => !f.dead) : e;
    const lockedInRts = !!leadInit?.abilities?.some(a => a.active && a.def.kind === 'SPOILER_LOCK');
    fi.sFoils = !lockedInRts;
    D.sFoils = fi.sFoils;
    this.endTrack();
    this.direct = e;
    this.following = e;
    this.select([]);
    const lead = e.isSquad ? e.fighters.find(f => !f.dead) : e;
    if (lead) {
      // Smooth takeover: keep the ship's current pitch/roll for 1.0s, then gently auto-right over 1.6s
      // (cancelled immediately if the player moves mouse, A/D, or controller stick).
      this.takeoverGrace = 1.0;
      this.takeoverAutoRight = 1.6;
      if (!this.game.lock) {
        lead.sfPiloted = true;
        this.world.setPossessed ? this.world.setPossessed(this.player, lead.id) : (this.world.possessedEntityId = lead.id);
      }
      const C = (this.r.chase ||= new ChaseView(this.r.dom));
      C.onLost = () => {
        if (this.world?.starfighterMode) return;
        if (this.ctl?.battlefront) this.releaseDirect();
        else C.exit();
      };
      C.mode = fi.cameraMode;
      // If the fighter is currently in hyperspace (scale 1e-4 until shown), defer full C.enter until hyperspace finishes.
      this.sfNeedChaseEnter = !!lead.hyper;
      if (!lead.hyper) C.enter(lead.x, lead.y, lead.z, lead.hitRadius, lead.heading, 55, lead.obj, lead.scale);
      C.prewarmCockpit(lead.type?.name || '');
      const caps = starfighterCapabilities(lead);
      this.torpAmmo = caps.torpMax;
      this.battlefrontTarget = null;
      this.battlefrontTargetHp = null;
      this.torpedoLockTimer = 0;
      this.torpReloadTimer = 0;
      this.fireTorpPulse = 0;
      this.altCharge = null;
      this.wingmanDirective = 'ENGAGE AT WILL';
      this.wingmanSpacingLabel = 'REGULAR';
      this.wingmanFormationLabel = 'DAGGERS';
      this.possessedLeadId = lead.id;
      this.spottedHostileIds = new Set();
      this.lastSpotAlertAt = 0;
      this.showBattlefrontControls = false;
      const initMfd = {
        fighter: lead,
        target: null,
        world: this.world,
        throttle: fi.throttle,
        afterburner: fi.afterburner,
        sFoils: fi.sFoils,
        hasSFoils: caps.hasSFoils,
        hasAutoTurret: caps.hasAutoTurret,
        canTorp: caps.canTorp,
        ordnanceKind: caps.ordnanceKind,
        torpedoLock: 0,
        torpAmmo: this.torpAmmo,
        wingmanMode: 0,
        wingmanOrder: this.wingmanDirective,
        wingmanFormation: this.wingmanFormationLabel,
        wingmanSpacing: this.wingmanSpacingLabel
      };
      // Seed initial flight pose & HUD state immediately so entering 1st-person while PAUSED renders cockpit + HUD right away.
      C.setFlightPose(
        lead.x,
        lead.y,
        lead.z,
        lead.heading,
        lead.pitch || 0,
        lead.roll || 0,
        fi.cameraMode,
        fi.throttle,
        0,
        0,
        0,
        0,
        lead.type?.name || '',
        lead.speed || 0,
        initMfd
      );
      this.lastHudState = {
        width: this.r.width,
        height: this.r.height,
        camera: this.r.camera,
        world: this.world,
        fighter: lead,
        flightInput: fi,
        target: null,
        targetHp: null,
        torpedoLock: 0,
        torpAmmo: this.torpAmmo,
        torpReload: 0,
        canTorp: caps.canTorp,
        hasSFoils: caps.hasSFoils,
        hasAutoTurret: caps.hasAutoTurret,
        wingmanMode: 0,
        wingmanOrder: this.wingmanDirective,
        wingmanFormation: this.wingmanFormationLabel,
        wingmanSpacing: this.wingmanSpacingLabel,
        paused: !!this.game.paused,
        showControls: false,
        hideHud: false
      };
      if (typeof document !== 'undefined') document.body.classList.add('sbf-flight');
      (this.battlefrontHud ||= new BattlefrontHUD()).show(true);
      sbfLog('Possession', `possessed ${lead.type?.name || 'fighter'} (id=${lead.id})`, { squadId: e.id, mode: fi.cameraMode });
    }
  },

  lockNearestBattlefrontTarget() {
    const e = this.direct;
    const lead = e && (e.isSquad ? e.fighters.find(f => !f.dead) : e);
    if (!lead) return;
    const cone = (15 * Math.PI) / 180;
    let best = null,
      bestDist = Infinity;
    const consider = u => {
      if (!u || u.dead || u.player.id < 0 || u.player.team === this.player.team) return;
      if (this.world.viewerSees && !this.world.viewerSees(u)) return;
      if (!this.world.inCone(lead, u.x, u.y, u.z || 0, cone, cone, Infinity)) return;
      const d = (u.x - lead.x) ** 2 + (u.y - lead.y) ** 2 + ((u.z || 0) - (lead.z || 0)) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = u;
      }
    };
    for (const u of this.world.units) consider(u);
    for (const q of this.world.squads) for (const f of q.fighters) consider(f);
    this.battlefrontTarget = best;
    this.battlefrontTargetHp = null;
    this.torpedoLockTimer = 0;
    sbfLog('Target', best ? `locked ${best.type?.name || 'unit'} (id=${best.id})` : 'no enemy in 15-deg forward cone');
  },

  targetableHardpointsOf(t) {
    // A Fleet Battle ship's hardpoints are no target (sfNoHp): it is aimed at, and hit, as one hull.
    if (!t || t.dead || t.isFighter || t.sfNoHp || !t.hardpoints || !t.hardpoints.length) return [];
    const dest = t.hardpoints.filter(hp => hp.alive && hp.targetable && hp.destroyable);
    return dest.length ? dest : t.hardpoints.filter(hp => hp.alive && hp.targetable);
  },

  // Target Ahead (T, a controller's LT): what the nose is on is locked, every time. A hardpoint the aim is on, with its
  // ship; else a ship whose hull the aim crosses, the nearest; else what is ahead or the nearest enemy, as before.
  targetAhead(lead) {
    const on = this.aimedAt(lead);
    const picked = on?.u || this.findTargetInFront(lead) || this.findNearestEnemyFighter(lead);
    if (!picked) return;
    this.battlefrontTarget = picked;
    this.battlefrontTargetHp = on ? on.hp : this.pickHardpointNearAim(lead, picked);
    this.torpedoLockTimer = 0;
    sbfLog('Targeting', `locked target ${picked.type?.name || picked.id}`, { hp: this.battlefrontTargetHp?.kind || null, aimed: !!on });
  },

  // What the nose points at: { u, hp } for a lockable unit's hardpoint within AIM_HP_REACH of the aim line, or { u, hp:
  // null } for a unit whose body (AIM_BODY of its drawn radius) the line crosses; the nearest along the line wins.
  aimedAt(lead) {
    const cp = Math.cos(lead.pitch || 0),
      fx = Math.cos(lead.heading) * cp,
      fy = Math.sin(lead.heading) * cp,
      fz = Math.sin(lead.pitch || 0),
      wp = { x: 0, y: 0, z: 0 };
    // (how far from the aim line a point is, and how far along it; null behind or out of reach)
    const line = (x, y, z) => {
      const dx = x - lead.x,
        dy = y - lead.y,
        dz = z - (lead.z || 0),
        along = dx * fx + dy * fy + dz * fz;
      if (along < 1 || along > AIM_REACH) return null;
      return { along, off: Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along)) };
    };
    let best = null;
    for (const u of this.world.units) {
      if (!this.canLockTarget(u, lead)) continue;
      const r = Math.max(u.visualRadius || 0, u.hitRadius || 0);
      const c = line(u.x, u.y, u.z || 0);
      if (!c || c.off > r + AIM_HP_REACH) continue;
      // (on one unit, the hardpoint nearest the aim line; else its body, if the line crosses it)
      let mine = null;
      for (const hp of this.targetableHardpointsOf(u)) {
        if (typeof hp.worldPos !== 'function') continue;
        hp.worldPos(wp);
        const h = line(wp.x, wp.y, wp.z || 0);
        if (h && h.off <= AIM_HP_REACH && (!mine || h.off < mine.off)) mine = { u, hp, along: h.along, off: h.off };
      }
      if (!mine && c.off <= r * AIM_BODY) mine = { u, hp: null, along: c.along };
      if (mine && (!best || mine.along < best.along)) best = mine;
    }
    return best;
  },

  pickHardpointNearAim(lead, t, maxDeg = 24) {
    const list = this.targetableHardpointsOf(t);
    if (!list.length || !lead) return null;
    const cp = Math.cos(lead.pitch || 0);
    const fx = Math.cos(lead.heading) * cp,
      fy = Math.sin(lead.heading) * cp,
      fz = Math.sin(lead.pitch || 0);
    const minDot = Math.cos((maxDeg * Math.PI) / 180);
    let best = null,
      bestDot = minDot;
    const wp = { x: 0, y: 0, z: 0 };
    for (const hp of list) {
      if (typeof hp.worldPos !== 'function') continue;
      hp.worldPos(wp);
      const dx = wp.x - lead.x,
        dy = wp.y - lead.y,
        dz = (wp.z || 0) - (lead.z || 0);
      const d = Math.hypot(dx, dy, dz);
      if (d < 1) continue;
      const dot = (dx * fx + dy * fy + dz * fz) / d;
      if (dot > bestDot) {
        bestDot = dot;
        best = hp;
      }
    }
    return best;
  },

  cycleBattlefrontHardpoint() {
    const lead = this.direct && (this.direct.isSquad ? this.direct.fighters.find(f => !f.dead) : this.direct);
    let t = this.battlefrontTarget;
    let list = this.targetableHardpointsOf(t);
    if (!list.length && lead) {
      // If nothing (or a fighter) is locked, auto-lock the capital ship / structure in front of the nose.
      const cand = this.findTargetInFront(lead);
      const candList = this.targetableHardpointsOf(cand);
      if (cand && candList.length) {
        t = this.battlefrontTarget = cand;
        list = candList;
        this.battlefrontTargetHp = null;
        this.torpedoLockTimer = 0;
      }
    }
    if (!list.length) {
      this.battlefrontTargetHp = null;
      sbfLog('Target', 'no hardpoints on current target');
      return;
    }
    if (!this.battlefrontTargetHp) {
      // First press: lock the hardpoint closest to the player's crosshairs if pointing near one, otherwise the first hardpoint.
      this.battlefrontTargetHp = this.pickHardpointNearAim(lead, t, 35) || list[0];
    } else {
      const idx = list.indexOf(this.battlefrontTargetHp);
      this.battlefrontTargetHp = list[(idx + 1) % list.length];
    }
    this.game.audio?.play?.('GUI_Button_Press_2_SFX');
    sbfLog('Target', `sub-targeted hardpoint: ${this.battlefrontTargetHp.kind || this.battlefrontTargetHp.def?.name}`, { unitId: t.id });
  },

  onBattlefrontHit(d) {
    if (!this.ctl?.battlefront) return;
    this.battlefrontHud?.noteHit(d);
    if (this.world?.starfighterMode && !hardcoreOn(this.world)) (this.hitSound ||= new HitSound(this.game.audio)).play(d?.kill ? 'kill' : d?.shield ? 'shield' : 'hull');
  },

  onBattlefrontDamaged(d) {
    if (!this.ctl?.battlefront) return;
    this.battlefrontHud?.noteDamaged(d);
    this.feel().damaged(d, this.r.chase);
  },

  feel() {
    return (this.flightFeel ||= new FlightFeel(this.game.audio));
  },

  // An alarm when an enemy craft has sat on the pilot's tail for SF_TAIL_HOLD (ms), at most every SF_TAIL_ALARM_EVERY,
  // heard with the HUD off too. Returns `tailed`.
  tailAlarm(tailed, nowMs) {
    if (!tailed || !this.world?.starfighterMode || this.world.winner) {
      this.sfTailedAt = 0;
      return tailed;
    }
    this.sfTailedAt ||= nowMs;
    const audio = this.game.audio;
    if (audio?.play && nowMs - this.sfTailedAt >= SF_TAIL_HOLD && nowMs - (this.lastTailAlarmAt || 0) > SF_TAIL_ALARM_EVERY) {
      this.lastTailAlarmAt = nowMs;
      audio.boostNext = 0.5;
      audio.play('GUI_Enemy_Fleet_Alarm');
    }
    return tailed;
  },

  // 'ceiling' or 'floor' for a moment after the pilot's craft reaches the top or bottom of the battle (its altitude
  // limit, or a planet below), so the push back is understood; '' otherwise. (sfhud.js draws it.)
  zEdgeWarn(lead, nowMs) {
    if (!lead || lead.hyper || !this.world?.starfighterMode) return '';
    const [lo, hi] = playerZLeash(),
      z = lead.z || 0,
      floor = Math.max(lo, floorAt(this.world, lead.x, lead.y));
    if (z >= hi - 8) this.zEdgeHit = { at: nowMs, side: 'ceiling' };
    else if (z <= floor + 8) this.zEdgeHit = { at: nowMs, side: 'floor' };
    const h = this.zEdgeHit;
    return h && nowMs - h.at < ZEDGE_SHOW ? h.side : '';
  },

  // The craft the player is flying in a starfighter mode (or riding out of hyperspace), if any.
  flownLead() {
    const e = this.direct;
    if (!e || this.sfCutscene || !this.world?.starfighterMode) return null;
    return (e.isSquad ? e.fighters.find(f => !f.dead) : e) || null;
  },

  updateFlightFeel() {
    if (!this.world?.starfighterMode) return this.flightFeel?.rush(0);
    const lead = this.flownLead();
    if (this.sfArrival && lead && !lead.hyper) {
      this.game.audio?.play?.(this.sfArrival);
      this.sfArrival = null;
    }
    if (this.game.audio?.ear && !this.game.paused) this.feel().update(this.world, lead, this.flightInput, this.r.chase);
    else this.flightFeel?.rush(0);
  },

  flightLoops(list) {
    if (this.world?.starfighterMode && this.game.audio?.ear) this.feel().loops(this.world, this.flownLead(), this.flightInput, list);
  },

  playFactionSfx(tag, fallback = null) {
    const a = this.game?.audio;
    if (!a?.play) return;
    const ev = this.player?.faction?.str?.(tag);
    if (ev) {
      a.play(ev);
    } else if (fallback) {
      a.play(fallback);
    }
  },

  // The faction's announcer, as the prefix of its announcements' sound events (RHD, EHD or UHD), from the first of
  // them it has. A mod's faction may lack the base game's: in a Starfighter battle it then has its row's officer.
  announcer() {
    const f = this.player?.faction;
    for (const tag of ['Reinforcements_Enroute_SFXEvent', 'SFXEvent_Mission_Added', 'SFXEvent_Space_Base_Under_Attack_Announcement']) {
      const m = /^([A-Z0-9]+HD)_/i.exec(f?.str?.(tag) || '');
      if (m) return m[1].toUpperCase();
    }
    return this.world?.starfighterMode ? officerForFaction(this.player?.team?.faction || this.player?.factionName) || '' : '';
  },

  // A call heard with the HUD off too: the first of the faction's `tags` that this game has, else the first of
  // `lines` it has (`*` is the faction's announcer). Lines every game has stand in for a mod's missing announcements.
  playCall(tags, lines = []) {
    const a = this.game?.audio;
    if (!a?.play) return;
    const own = tags.map(t => this.player?.faction?.str?.(t)).find(ev => this.ownCall(ev));
    if (own) return a.play(own);
    const has = ev => !!ev && db.sfx.has(ev.toUpperCase());
    const who = this.announcer(),
      line = lines.map(l => (l.includes('*') ? (who ? l.replace('*', who) : '') : l)).find(has);
    if (line) a.play(line);
  },

  // The spoken call for a bomber strike, heard with the HUD off too. An enemy strike is the faction's own officer
  // warning of a bombardment; a friendly one, a bomber pilot starting a run, else the officer's word that it has begun.
  playStrikeVoice(friendly) {
    const pilot = { RHD: 'Unit_Bombing_Run_Y_Wing', EHD: 'Unit_Bombing_Run_TIE_Bomber', UHD: 'Unit_Attack_Skipray' }[this.announcer()];
    const urgent = [this.player?.faction?.str?.('SFXEvent_HUD_Advisor_Urgent')].find(ev => this.ownCall(ev)) || '';
    if (friendly) this.playCall([], [pilot, '*_Bombing_Run_Start', ...this.hintLines()].filter(Boolean));
    else this.playCall([], ['*_Bombard_Incoming', urgent, 'GUI_Button_Press_2_SFX'].filter(Boolean));
  },

  // What a faction without the base game's advisor hint hears for news that helps its side.
  hintLines() {
    const hint = this.player?.faction?.str?.('SFXEvent_HUD_Advisor_Hint');
    return [this.ownCall(hint) ? hint : '', '*_Mission_Updated', 'GUI_Button_Press_2_SFX'].filter(Boolean);
  },

  // Whether the faction's own sound event `ev` is one to play for a call: one this game has, and not R2's beeps for a
  // side whose officer is not a Rebel's (the base game gives the Empire and Zann's Underworld R2's too).
  ownCall(ev) {
    if (!ev || !db.sfx.has(ev.toUpperCase())) return false;
    return !(/DROID|R2/i.test(ev) && this.announcer() && this.announcer() !== 'RHD');
  },

  onStarfighterEvent(kind, d) {
    if (!this.world?.starfighterMode) return;
    if (kind === 'sfPlayerSpawned' && d?.player === this.player && d.squad) {
      this.hangarPicker?.hide();
      if (this.direct) this.releaseDirect();
      this.togglePossession(d.squad);
      // (the pilot speaks as their craft drops out of hyperspace, which is heard then too: updateFlightFeel)
      const lead = d.squad.isSquad ? d.squad.fighters?.find(f => !f.dead) : d.squad;
      this.sfArrival = craftVoice(lead?.type, 'SFXEvent_Select') || craftVoice(d.squad?.type, 'SFXEvent_Select') || null;
      return;
    }
    if (kind === 'sfSquadWiped' && d?.player === this.player) {
      const deadLead = this.direct?.isSquad ? this.direct.fighters?.[0] : this.direct;
      const lostVoice = craftVoice(deadLead?.type, 'SFXEvent_Unit_Lost') || craftVoice(this.direct?.type, 'SFXEvent_Unit_Lost');
      this.sfArrival = null;
      if (lostVoice) this.game.audio?.play?.(lostVoice);
      else this.playCall([], ['*_Unit_Destroyed', 'GUI_Button_Press_2_SFX']);
      if (this.direct) this.releaseDirect();
      if (d.killer && !d.killer.dead) {
        this.sfDeathCam = {
          killer: d.killer,
          killerName: d.killerName || displayName(d.killer.type),
          left: 2.8
        };
        this.sfNotices.show('banner', { title: 'SQUADRON DESTROYED', subtitle: `BY ${this.sfDeathCam.killerName}` }, 2800);
      } else {
        this.openHangarPicker();
      }
      return;
    }
    if (kind === 'sfEndCutscene' && d) {
      const flown = this.flownLead(),
        lead = flown && !flown.hyper ? flown : null,
        inCockpit = this.r?.chase?.mode === 'cockpit';
      if (this.direct) this.releaseDirect();
      this.sfCutscene?.scene?.end();
      this.hangarPicker?.hide();
      this.sfDeathCam = null;
      this.sfCutscene = null;
      if (this.r?.chase?.cockpit?.root) this.r.chase.cockpit.root.visible = false;
      this.select([]);
      const dur = d.duration || 4.5;
      // (the battle chose what to watch; sfcinema.js chooses the angles, and cuts to a fight nearby in a long shot)
      const won = d.winnerTeamId === this.player?.team?.id;
      this.sfEndCutscene = {
        ...d,
        scene: d.acts ? FleetScene.ending(this.world, this.r.camera, this.player?.team, won, d.acts, dur, lead, inCockpit) : null,
        shots: directShots(this.world, d.shots || [], dur),
        elapsed: 0,
        cutsceneDur: dur
      };
      return;
    }
    if (kind === 'sfOpening' && d) {
      // The battle's opening: the fleets come in, as this pilot's side sees it (sfcinema.js); their own jump follows.
      const mode = this.world?.starfighterMode;
      if (!mode || this.game.observer) return;
      this.endWatch();
      const dur = d.duration || 7,
        mine = mode.teamState?.get(this.player?.team?.id),
        theirs = mine && mode.otherTeam(mine);
      const ds = d.kind === 'deep_strike',
        scene = d.kind === 'bf2_fleet_battle' ? FleetScene.opening(this.world, this.r.camera, this.player?.team, dur, d.commandIds) : null;
      this.sfDeathCam = null;
      this.sfCutscene = {
        opening: true,
        duration: dur,
        left: dur,
        playing: false,
        scene,
        // (Deep Strike's orders come as its own banner, and a Fleet Battle's scene has its own captions)
        title: ds || scene ? '' : mode.academyPart ? mode.academyPart.label.toUpperCase() : d.kind === 'bf2_fleet_battle' ? 'FLEET BATTLE' : 'FLASH ACTION',
        subtitle: ds || scene || !mine || !theirs ? '' : `${mode.sideName(mine).toUpperCase()} · ${mode.sideName(theirs).toUpperCase()}`,
        shots: scene ? [] : openingShots(this.world, mode, this.player?.team, dur)
      };
      this.hangarPicker?.hide();
      if (this.r?.chase?.cockpit?.root) this.r.chase.cockpit.root.visible = false;
      return;
    }
    if (kind === 'sfCutscene' && d) {
      const dur = d.duration || 6.5;
      this.sfDeathCam = null; // Never let killer cam delay the phase cutscene
      const foe = d.foeTitle && d.teamId !== undefined && d.teamId !== this.player?.team?.id;
      const title = foe ? d.foeTitle : d.title,
        subtitle = foe ? d.foeSubtitle : d.subtitle;
      this.sfCutscene = { ...d, title, subtitle, duration: dur, left: dur, playing: false };
      this.sfNotices.show('banner', { title, subtitle }, dur * 1000);
      // Hide Hangar Picker & cockpit for all players during cinematic phase transitions
      this.hangarPicker?.hide();
      if (this.r?.chase?.cockpit?.root) this.r.chase.cockpit.root.visible = false;
      this.playFactionSfx('SFXEvent_Arrive_From_Hyperspace', 'GUI_TOGGLE_ROCKET_ATTACK_ON');
      if (d.teamId !== undefined && d.teamId === this.player?.team?.id) this.playCall(['Reinforcements_Enroute_SFXEvent'], ['*_Reinforcements_En_Route']);
      else this.playCall([], ['*_Enemy_Fleet', 'GUI_Enemy_Fleet_Alarm']);
      return;
    }
    if (kind === 'sfPhaseBanner' && d) {
      const isAtk = d.attackerTeamId !== undefined && d.attackerTeamId === this.player?.team?.id;
      const title = d.attackerTeamId !== undefined ? (isAtk ? d.atkTitle : d.defTitle) : d.title;
      const subtitle = d.attackerTeamId !== undefined ? (isAtk ? d.atkSubtitle : d.defSubtitle) : d.subtitle;
      // (a pilot bringing in a Hero knows it: the others hear of it)
      if (d.kind === 'hero_arrival' && d.pilotId !== undefined && d.pilotId === this.player?.id) return;
      // A Hero's arrival and a clock running low change nothing a pilot has to do: news. The rest are orders.
      if (d.kind === 'hero_arrival' || d.kind === 'deep_strike_alert') this.sfNotices.show('news', { text: [title, subtitle].filter(Boolean).join(' · ') });
      else this.sfNotices.show('banner', { title, subtitle });
      if (d.kind === 'bomber_raid') {
        this.playStrikeVoice(isAtk);
      } else if (d.kind === 'hero_arrival') {
        if (isAtk) this.playCall(['Reinforcements_Enroute_SFXEvent'], ['*_Reinforcements_En_Route', ...this.hintLines()]);
        else this.playCall(['SFXEvent_HUD_Advisor_Urgent'], ['*_Enemy_Hero_Detected', '*_Enemy_Fleet']);
      } else if (d.kind === 'corvettes') {
        if (isAtk) this.playCall(['SFXEvent_HUD_Advisor_Urgent'], ['*_Enemy_Fleet']);
        else this.playCall(['Reinforcements_Enroute_SFXEvent'], ['*_Reinforcements_En_Route', ...this.hintLines()]);
      } else if (d.kind === 'capital_lost' || d.kind === 'deep_strike_alert' || (d.kind === 'deep_strike_missed' && isAtk)) {
        this.playCall(['SFXEvent_HUD_Advisor_Urgent'], ['*_Mission_Updated', 'GUI_Button_Press_2_SFX']);
      } else if (d.attackerTeamId !== undefined) {
        this.playCall([isAtk ? 'SFXEvent_HUD_Advisor_Hint' : 'SFXEvent_HUD_Advisor_Urgent'], ['*_Mission_Updated', 'GUI_Button_Press_2_SFX']);
      } else {
        this.playCall(['SFXEvent_HUD_Advisor_Hint'], ['*_Mission_Updated', 'GUI_Button_Press_2_SFX']);
      }
      return;
    }
    if (kind === 'sfVictoryNear' && d) {
      const mode = this.world.starfighterMode,
        side = mode.teamState?.get(this.player?.team?.id);
      if (d.teamId === this.player?.team?.id) {
        this.playCall(['SFXEvent_HUD_Advisor_Hint'], ['GUI_Text_Hint_SFX', '*_Mission_Updated', 'GUI_Button_Press_2_SFX']);
      } else if (mode.kind === 'deep_strike' && mode.variant === 'station' && side && side.index !== mode.attackerTeamIdx) {
        // (the defenders' own Starbase is about to fall)
        this.playCall(['SFXEvent_Space_Base_Under_Attack_Announcement', 'SFXEvent_HUD_Advisor_Urgent'], ['*_Mission_Updated']);
      } else {
        this.playCall(['SFXEvent_HUD_Advisor_Urgent'], ['*_Mission_Updated', 'GUI_Button_Press_2_SFX']);
      }
      return;
    }
    if (kind === 'sfKillNote' && d?.player === this.player) {
      const text = `${d.kind === 'assist' ? 'ASSIST' : 'KILL'} · ${d.name}${d.bp ? `  +${d.bp} BP` : ''}`;
      this.sfNotices.show('feed', { text, assist: d.kind === 'assist' });
      // (a quiet tick for a kill, heard with the HUD off too)
      if (d.kind !== 'assist' && this.game.audio?.play) {
        this.game.audio.boostNext = 0.5;
        this.game.audio.play('GUI_Ability_Recharge_SFX');
      }
      return;
    }
    if (kind === 'sfScore' && d?.player === this.player && d.reason) {
      this.sfNotices.show('reward', { text: `${d.reason}  +${d.bp} BP` });
      if (/HARDPOINT|FRIGATE|CORVETTE|ESCORT|TRANSPORT|FLAGSHIP/i.test(d.reason)) {
        this.game.audio?.play?.('GUI_Button_Press_2_SFX');
      }
    }
  },

  // The shots of a reinforcement cutscene: the place they arrive, wide, as they drop out of hyperspace; then the biggest
  // of them up close; then a starfighter nearby with it beyond (else the next biggest going by).
  arrivalShots(c) {
    const at = { x: c.focusX, y: c.focusY },
      ships = this.world.units
        .filter(u => !u.dead && !u.isFighter && u.player?.team?.id === c.teamId && u.hyper && !u.hyper.out && Math.hypot(u.x - at.x, u.y - at.y) < 6000)
        .sort((a, b) => (b.hitA || 0) - (a.hitA || 0));
    const total = c.duration || 6.5,
      big = ships[0],
      spread = Math.max(900, ...ships.map(u => Math.hypot(u.x - at.x, u.y - at.y) + (u.hitA || 200)));
    // (the wide shot looks at where the biggest will come out, from off its bow, to see it drop in)
    const wide = big
      ? { x: big.hyper?.tx ?? big.x, y: big.hyper?.ty ?? big.y, z: big.z || 0, heading: big.hyper?.h ?? big.heading, radius: (big.hitA || 400) * 1.4, side: 0.3, style: 'orbit' }
      : { x: at.x, y: at.y, z: c.focusZ || 30, heading: c.heading || 0, radius: spread * 0.8, side: 0.68, style: 'orbit' };
    if (!big) return [{ ...wide, at: 0, dur: total }];
    const near = actionNear(this.world, at, null, 5000);
    const third = near ? { unit: near[0], other: big, style: 'pair', side: -0.6 } : ships[1] ? { unit: ships[1], style: 'flyby', side: -0.7 } : { unit: big, style: 'orbit', side: -0.7 };
    return [
      { ...wide, at: 0, dur: total * 0.32 },
      { at: total * 0.32, unit: big, style: (big.hitA || 0) > 900 ? 'belly' : 'crane', side: 0.6, dur: total * 0.36 },
      { ...third, at: total * 0.68, dur: total * 0.32 }
    ];
  },

  // A phase cutscene can be skipped only when no one else is watching it with this pilot.
  canSkipSfCutscene() {
    return !this.game.sfNet && !this.game.lock;
  },

  // Whether a press now skips the cutscene. Not in its first moments: the same buttons pick a craft in the Hangar and
  // fly it, and a press meant for those would skip a cutscene nobody had seen start.
  sfSkipReady() {
    const c = this.sfCutscene;
    return !!(c && c.left > 0 && this.canSkipSfCutscene() && (c.duration || 6.5) - c.left > SF_SKIP_AFTER);
  },

  openHangarPicker() {
    if (!this.world?.starfighterMode || this.world.winner || this.game.observer || this.sfCutscene) return;
    if (!this.hangarPicker) {
      this.hangarPicker = new HangarPicker(shipKey => {
        if (this.game.lock) this.game.command({ c: 'sfSpawn', ship: shipKey });
        else this.world.starfighterMode?.spawnPlayerSquadron(this.player, shipKey);
      });
    }
    const hud = this.world.starfighterMode.getHudState(this.player);
    // (until the pilot first has a craft in this battle, the Hangar hides it: their first look is their own jump in)
    this.hangarPicker.show(this.player?.team?.faction || this.player?.factionName, hud, this.sfFlownIn !== this.world);
    this.playCall(['Reinforcements_Selection_SFXEvent'], ['*_Choose_Reinforcements']);
  },

  // Stops the view of the battle behind the Hangar and gives the camera its lens back.
  endWatch() {
    this.sfWatch?.end();
    this.sfWatch = null;
  },

  tickStarfighterMode(dt) {
    const sf = this.world?.starfighterMode;
    if (!sf) return;
    // Wait until the user clicks "Begin" on the loading screen before showing the Hangar Picker.
    if (activeLoadScreen()) return;
    if (typeof document !== 'undefined' && !document.body.classList.contains('sbf-flight')) document.body.classList.add('sbf-flight');
    const hud = sf.getHudState(this.player);
    if (sf.kind === 'flight_academy') (this.academy ||= new AcademyLessons(this)).update(dt);
    // The battle clock's last minute and last ten seconds, heard with the HUD off too.
    const left = hud?.matchTimeLeft;
    if (left != null && !this.world.winner)
      for (const at of SF_CLOCK_CALLS)
        if (left <= at && left > 0 && (this.sfClockCalled ?? Infinity) > at) {
          this.sfClockCalled = at;
          this.playCall(['SFXEvent_HUD_Advisor_Urgent'], ['*_Mission_Updated', 'GUI_Button_Press_2_SFX']);
        }
    // Every piece of page UI (RTS HUD, minimap, messages, reticle, objectives) is off for a cutscene and for the end of the
    // battle; the letterbox and title are drawn by the Battlefront HUD and the scoreboard sits on top of the rest.
    const cinematic = !!this.world.winner || (!!this.sfCutscene && this.sfCutscene.left > 0);
    if (typeof document !== 'undefined' && document.body.classList.contains('sbf-cinematic') !== cinematic)
      document.body.classList.toggle('sbf-cinematic', cinematic);
    if (this.world.winner) {
      if (this.r.chase) this.r.chase.hyperFrac = 0;
      if (this.liveScoreHeld?.size) {
        this.liveScoreHeld.clear();
        hideLiveScoreboard();
      }
      this.hangarPicker?.hide();
      this.sfDeathCam = null;
      this.endWatch();
      // A pilot who joins as the battle ends was not sent the ending: they get one with no events in it.
      if (!this.sfEndCutscene && sf.kind === 'bf2_fleet_battle') {
        this.sfLateFor = (this.sfLateFor || 0) + dt;
        if (this.sfLateFor > 1) this.onStarfighterEvent('sfEndCutscene', { winnerTeamId: this.world.winner.id, acts: [], duration: FLEET_ENDING, winText: 'THE BATTLE IS OVER', loseText: 'THE BATTLE IS OVER' });
      }
      if (this.sfEndCutscene) {
        const ec = this.sfEndCutscene;
        ec.elapsed += dt;
        if (ec.scene) {
          ec.scene.tick(ec.elapsed);
          this.r.cameraOverride = () => ec.scene.frame(ec.elapsed);
        }
        // One shot after another (sfending.js, framed by sfcinema.js).
        const shots = ec.shots || [];
        let shot = shots[0],
          i = 0;
        shots.forEach((q, k) => ec.elapsed >= q.at && ((shot = q), (i = k)));
        if (shot && shot.unit && !seen(shot.unit)) {
          // Its subject is gone: after its jump flash, or its blast (a starfighter's is short), a fight nearby for the
          // rest of the shot.
          shot.goneAt ??= ec.elapsed;
          const end = i + 1 < shots.length ? shots[i + 1].at : ec.cutsceneDur,
            over = ec.elapsed - shot.goneAt > (shot.unit.dead && !shot.unit.isFighter ? 3.2 : 1.2),
            look = !shot.insert && over && end - ec.elapsed > 1.5 && !(ec.elapsed < shot.lookAt),
            next = look && followUp(this.world, shot, end - ec.elapsed);
          if (look && !next) shot.lookAt = ec.elapsed + 0.25; // (a scan of the field, four times a second at most)
          if (next) {
            next.at = ec.elapsed;
            shots.splice(i + 1, 0, next);
            shot = next;
          } else if (over && startNow(shots[i + 1], ec.elapsed)) {
            shot = shots[i + 1]; // (nothing near: the next shot, rather than empty space)
          } else if (ec.elapsed - shot.goneAt > 3.2) shot.insert = true; // (nothing to cut to: it holds, and stops looking)
        }
        if (shot) {
          const into = ec.elapsed - shot.at;
          this.r.cameraOverride = () => frameShot(this.r.camera, shot, into);
        }
        if (ec.elapsed < ec.cutsceneDur) {
          const won = ec.winnerTeamId === this.player?.team?.id;
          (this.battlefrontHud ||= new BattlefrontHUD()).show(true);
          this.pendingHudState = {
            width: this.r.width,
            height: this.r.height,
            cutsceneOnly: true,
            scene: ec.scene && { ...ec.scene.over(ec.elapsed), title: ec.scene.titleAt(ec.elapsed) },
            sfBanner: {
              title: won ? 'VICTORY' : 'DEFEAT',
              subtitle: (won ? ec.winText : ec.loseText) || (won ? 'ENEMY FLEET DESTROYED' : 'OUR FLEET WAS DESTROYED')
            }
          };
        } else {
          this.battlefrontHud?.show(false);
        }
      }
      return;
    }
    if (this.sfDeathCam) {
      this.sfDeathCam.left = Math.max(0, this.sfDeathCam.left - dt);
      const k = this.sfDeathCam.killer;
      if (k && !k.dead && this.sfDeathCam.left > 0) {
        this.r.cameraOverride = () => {
          const cam = this.r.camera;
          const h = k.heading || 0;
          const dist = Math.max(48, (k.visualRadius || k.hitRadius || 16) * 2.8);
          cam.position.set(k.x - Math.cos(h) * dist, k.y - Math.sin(h) * dist, (k.z || 0) + dist * 0.32);
          cam.up.set(0, 0, 1);
          cam.lookAt(k.x, k.y, k.z || 0);
        };
        return;
      }
      this.sfDeathCam = null;
    }
    if (!this.direct && hud?.needsPick && !this.hangarPicker?.visible && !this.game.observer) {
      this.openHangarPicker();
    }
    if (this.hangarPicker?.visible) {
      this.hangarPicker.update(hud);
      // The picked craft's cockpit and the flight view's speed streaks are made in the Hangar, for the craft picked:
      // made as the pilot takes the craft, they cost the frame the battle goes live (togglePossession) about 80 ms more.
      if (!sf.matchLive && (hud?.preMatchTimer ?? 0) > 0.05 && hud.preMatchTimer < SF_COCKPIT_WARM_AT) {
        const t = db.type(hud.queuedShip || this.hangarPicker.roster?.[this.hangarPicker.selectedIdx]?.key || ''),
          craft = t && (t.has('Squadron_Units') ? t.list('Squadron_Units')[0] : t.name);
        if (craft && craft !== this.sfCockpitWarm) {
          this.sfCockpitWarm = craft;
          const C = (this.r.chase ||= new ChaseView(this.r.dom));
          C.prewarmCockpit(craft);
          C.initSpeedStreaks(this.r.scene);
          // (and their shaders and textures readied on the card, without drawing them: their first draw otherwise
          // costs the first flown frame 100-200 ms)
          const gl = this.r.renderer;
          for (const g of [C.cockpit?.root, C.speedLines])
            if (g && gl?.compile) {
              const was = g.visible;
              g.visible = true;
              try {
                g.updateMatrixWorld(true);
                gl.compile(g, this.r.camera);
              } catch (e) {
                console.warn('cockpit warm-up', e);
              } finally {
                g.visible = was;
              }
            }
        }
      }
    }
    // Camera ownership in Starfighter Mode: never show the top-down RTS camera.
    const lead = this.direct && (this.direct.isSquad ? this.direct.fighters.find(f => !f.dead) : this.direct);
    if (this.direct) this.endWatch();
    // (the pilot has had a craft in this battle, however it was launched: the Hangar shows the battle behind it from now on)
    if (lead) this.sfFlownIn = this.world;
    if (this.sfCutscene && this.sfCutscene.left > 0) {
      if (this.r.chase) this.r.chase.hyperFrac = 0;
      // Extended Hyperspace Reinforcement Cutscene (6.5s-7.5s wide sweeping look at arriving frigates/flagship, ALL UI OFF for all players)
      this.sfCutscene.playing = true;
      // The controller is not read during a cutscene, so a held Menu button cannot be seen let go: drop its scoreboard.
      if (this.liveScoreHeld?.has('pad')) this.holdLiveScoreboard('pad', false);
      this.sfCutscene.left = Math.max(0, this.sfCutscene.left - dt);
      // A on a controller skips it too (once let go of: a held A from flying does not)
      if (this.canSkipSfCutscene() && typeof navigator !== 'undefined' && navigator.getGamepads) {
        const pad = activePad();
        const a = !!pad?.buttons?.[0]?.pressed;
        if (a && this.sfCutscene.padAUp && this.sfSkipReady()) this.sfCutscene.left = 0.001;
        this.sfCutscene.padAUp = !a;
      }
      this.hangarPicker?.hide();
      if (this.r?.chase?.cockpit?.root) this.r.chase.cockpit.root.visible = false;
      const c = this.sfCutscene;
      const total = c.duration || 6.5;
      const elapsed = Math.max(0, total - c.left);
      // (on a joined pilot's page the ships may come a moment after the news of them)
      if (!c.opening && (!c.shots || (c.shots.length === 1 && elapsed < 1.5 && !(elapsed < c.lookAt)))) {
        c.shots = this.arrivalShots(c);
        c.lookAt = elapsed + 0.2;
      }
      if (c.scene) c.scene.tick(elapsed);
      let shot = c.shots[0],
        prev = null;
      for (const q of c.shots) if (elapsed >= q.at) (prev = shot), (shot = q);
      // (a shot that picks its subject as it starts: what has arrived by then)
      if (shot?.pick && !shot.picked) {
        const p = shot.pick();
        shot.picked = true;
        if (p && (p.unit || p.x !== undefined)) Object.assign(shot, p, { radius: p.radius || 0 });
        else if (prev && prev !== shot) Object.assign(shot, { ...prev, at: shot.at, dur: shot.dur, style: 'orbit', side: -(prev.side || 0.65), _at: prev._at });
      }
      this.r.cameraOverride = () => (c.scene ? c.scene.frame(elapsed) : frameShot(this.r.camera, shot, elapsed - shot.at));
      // Render only clean cinematic letterbox bars + phase title (suppresses all flight UI, crosshairs, radar, Hangar, & RTS HUD)
      (this.battlefrontHud ||= new BattlefrontHUD()).show(true);
      this.pendingHudState = {
        width: this.r.width,
        height: this.r.height,
        cutsceneOnly: true,
        scene: c.scene?.over(elapsed),
        skipHint: this.sfSkipReady() ? 'SKIP: SPACE OR A BUTTON' : null,
        sfBanner: { title: c.title, subtitle: c.subtitle }
      };
      if (this.sfCutscene.left <= 0) {
        // An opening skipped (a battle of one's own only): the pilot's jump need not wait for it any more.
        const m = this.world.starfighterMode;
        if (c.opening && m && this.canSkipSfCutscene() && m.openingUntil > this.world.time) {
          this.game.sfThread?.skipOpening();
          m.openingUntil = this.world.time;
          for (const u of this.world.units) if (u.player === this.player && u.hyper && !u.hyper.out && u.hyper.holdUntil > this.world.time) u.hyper.holdUntil = this.world.time;
        }
        c.scene?.end();
        this.sfCutscene = null;
        // (the pilot's own jump takes the view on the next frame: the battle must not be seen from above for one frame)
        if (!lead?.hyper) this.r.cameraOverride = null;
      }
    } else if (lead && lead.hyper) {
      const isCockpit = (this.flightInput?.cameraMode || 'chase') === 'cockpit';
      this.sfWasHyper = true;
      // (through a slipspace portal: the view is out of it before the craft is at its place)
      const slipped = slipOut(lead);
      if (slipped && !this.sfSlipped && this.r.chase) this.r.chase.hyperShake = 0.48;
      this.sfSlipped = slipped;
      if (this.r.chase) this.r.chase.hyperFrac = rideFrac(lead.hyper, lead);
      if (isCockpit && this.r.chase) {
        // Ride hyperspace arrival RIGHT inside the 3D cockpit instead of staring at the back of the ship.
        if (this.r.cameraOverride) this.r.cameraOverride = null;
        if (this.sfNeedChaseEnter) {
          this.sfNeedChaseEnter = false;
          this.r.chase.mode = 'cockpit';
          this.r.chase.enter(lead.x, lead.y, lead.z || 0, lead.hitRadius, lead.heading, 55, lead.obj, lead.scale);
          this.r.chase.k = 1;
          this.r.chase.yaw = lead.heading || 0;
          this.r.chase.pitch = 0;
          this.r.chase.roll = 0;
        }
        this.r.chase.boosting = 1.0;
        if (this.r.chase.cockpit?.root) this.r.chase.cockpit.root.visible = true;
      } else {
        // 3rd-person chase: smoothly follow our squadron out of hyperspace into exact chase distance (zero jump on exit.)
        const endDist = Math.max(24, (lead.hitRadius || 8) * 3.8);
        const endHeight = Math.max(7, (lead.hitRadius || 8) * 0.95);
        if (this.r.chase) {
          this.r.chase.boosting = 1.0;
          // (this camera drives the view, and the chase view's own blend stands still: one changed to from the cockpit
          // mid-jump, even while paused, leaves the cockpit at once, or the pilot's craft stays hidden as in the cockpit)
          if (this.r.chase.mode === 'cockpit' || this.r.chase.cockpitBlend > 0) {
            this.r.chase.mode = this.flightInput?.cameraMode || 'chase';
            this.r.chase.cockpitBlend = 0;
            if (this.r.chase.cockpit?.root) this.r.chase.cockpit.root.visible = false;
          }
        }
        this.r.cameraOverride = () => {
          const cam = this.r.camera;
          const h = lead.hyper?.h ?? lead.heading ?? 0;
          const frac = Math.max(0, Math.min(1, (lead.hyper?.f || 0) / 38));
          const ease = 1 - (1 - frac) * (1 - frac);
          const dist = 105 + (endDist - 105) * ease;
          const ht = 26 + (endHeight - 26) * ease;
          const px = Number.isFinite(lead.x) ? lead.x : lead.hyper?.tx || 0;
          const py = Number.isFinite(lead.y) ? lead.y : lead.hyper?.ty || 0;
          const pz = lead.z || 0;
          cam.position.set(px - Math.cos(h) * dist, py - Math.sin(h) * dist, pz + ht);
          cam.up.set(0, 0, 1);
          cam.lookAt(px + Math.cos(h) * 45, py + Math.sin(h) * 45, pz + 2);
        };
      }
    } else if (!this.direct) {
      if (this.r.chase) this.r.chase.hyperFrac = 0;
      // Hangar Picker orbital backdrop looking at your Flagship / fleet staging area
      const mySt = sf.teamState?.get(this.player?.team?.id);
      const home = mySt?.flagship && !mySt.flagship.dead ? mySt.flagship : mySt?.stageAnchor || { x: 0, y: 0, heading: 0 };
      const watch = sf.kind === 'bf2_fleet_battle' && sf.matchLive && this.sfFlownIn === this.world ? (this.sfWatch ||= new BattleWatch(this.world, this.r.camera, this.player?.team)) : null;
      this.r.cameraOverride = () => {
        // (a Fleet Battle has no Flagship to look at, so it shows its ships in turn)
        if (watch?.frame(this.world.time)) return;
        const cam = this.r.camera;
        const ang = (home.heading || 0) + Math.PI * 0.78 + Math.sin(performance.now() * 0.00015) * 0.18;
        // (well clear of a Flagship's hull)
        const back = Math.max(440, (home.hitA || 0) * 1.6);
        cam.position.set(home.x + Math.cos(ang) * back, home.y + Math.sin(ang) * back, back * 0.33);
        cam.up.set(0, 0, 1);
        cam.lookAt(home.x, home.y, 18);
      };
    } else if (this.leadLost?.at && this.direct?.handoverAt > this.world.time) {
      // The pilot's craft is gone: the view backs off from where it was and watches it go (steerDirect).
      const L = this.leadLost;
      if (this.r.chase?.cockpit) this.r.chase.cockpit.root.visible = false;
      this.r.cameraOverride = dt => {
        const cam = this.r.camera,
          [x, y, z] = L.at;
        if (L.from) {
          const dx = L.from.x - x,
            dy = L.from.y - y,
            dz = L.from.z - z,
            d = Math.hypot(dx, dy, dz) || 1,
            to = Math.max(d, L.back),
            r = d + (to - d) * Math.min(1, (dt || 0) * 4);
          cam.position.set(x + (dx / d) * r, y + (dy / d) * r, z + (dz / d) * r);
          L.from.copy(cam.position);
        }
        cam.up.set(0, 0, 1);
        cam.lookAt(x, y, z);
      };
    } else {
      if (this.r.cameraOverride) this.r.cameraOverride = null;
      if (this.sfWasHyper && lead && !lead.hyper) {
        this.sfWasHyper = false;
        // (what is left of a slipspace portal's parting goes on into the flight)
        this.sfHyperExitUntil = performance.now() + (this.sfSlipped ? ((this.r.chase?.hyperFrac || 0) / 0.64) * 720 : 720);
        if (this.r.chase && !this.sfSlipped) this.r.chase.hyperShake = 0.48;
        // (the chase view was entered before the jump and its blend stood still while the arrival camera drove the
        // view; it is whole again here, or it would swoop in from the battle view's place)
        if (this.r.chase?.on && this.r.chase.k < 1) {
          this.r.chase.k = 1;
          this.r.chase.chaseHead = lead.heading || 0;
          this.r.chase.chasePitch = lead.pitch || 0;
        }
      }
      if (this.sfNeedChaseEnter && lead && !lead.hyper && this.r.chase) {
        this.sfNeedChaseEnter = false;
        this.r.chase.mode = this.flightInput?.cameraMode || 'chase';
        this.r.chase.enter(lead.x, lead.y, lead.z, lead.hitRadius, lead.heading, 55, lead.obj, lead.scale);
        // Snap ChaseView blend k=1 and heading/pitch immediately so hyperspace hands off smoothly with zero jump.
        this.r.chase.k = 1;
        this.r.chase.dist = Math.max(this.r.chase.min, Math.min(this.r.chase.max, (lead.hitRadius || 8) * 3.8));
        this.r.chase.yaw = lead.heading || 0;
        this.r.chase.chaseHead = lead.heading || 0;
        this.r.chase.chasePitch = lead.pitch || 0;
      }
    }
  },

  hopBattlefrontSquadron(dir = 1) {
    if (!this.ctl?.battlefront || !this.world || !this.player) return;
    const pool = [];
    for (const q of this.world.squads || []) {
      if (!q.dead && q.player === this.player && q.fighters?.some(f => !f.dead && !f.hyper)) pool.push(q);
    }
    for (const u of this.world.units || []) {
      if (!u.dead && !u.hyper && !u.squad && u.isFighter && u.player === this.player) pool.push(u);
    }
    if (pool.length <= 1) return;
    const curIdx = pool.indexOf(this.direct);
    const next = pool[(curIdx + dir + pool.length) % pool.length];
    if (!next || next === this.direct) return;
    const prevPos = this.r.camera ? this.r.camera.position.clone() : null;
    const prevQuat = this.r.camera ? this.r.camera.quaternion.clone() : null;
    this.releaseDirect();
    this.select([next]);
    this.togglePossession();
    if (this.r.chase && prevPos && prevQuat) {
      this.r.chase.transferFromPos.copy(prevPos);
      this.r.chase.transferFromQuat.copy(prevQuat);
      this.r.chase.transferT = 0;
      this.r.chase.k = 1;
    }
  },

  // The alternate fire of the craft flown that is not torpedoes or missiles, in a Starfighter battle (sfaltfire.js).
  altFire(lead) {
    return this.world?.starfighterMode ? sfAltFire(lead) : null;
  },

  // Fires it, charged `charge` (0 to 1). Returns false when it is not ready, or the guns are too hot or stowed.
  askAltFire(lead, charge = 1) {
    if (lead.fstate?.altCd > 0.1 || this.flightInput?.sFoils === false || gunsLocked(lead, this.world.time)) return false;
    this.fireTorpPulse = 0.25;
    this.fireTorpDumbfire = true;
    this.altShot = charge;
    return true;
  },

  // The alternate fire is charged: held (right mouse, or RB: `by`), it fires when let go (releaseAlt), the stronger the
  // longer it was held, up to CHARGE_TIME (sfaltfire.js). Begins only when it is ready; false when it is not.
  chargeAlt(lead, by) {
    if (lead.fstate?.altCd > 0.1 || this.flightInput?.sFoils === false || gunsLocked(lead, this.world.time)) return false;
    this.altCharge = { from: this.world.time, by };
    return true;
  },

  // How far charged it is (0 to 1), or null when it is not being charged.
  altCharged() {
    return this.altCharge ? Math.min(1, Math.max(0, (this.world.time - this.altCharge.from) / CHARGE_TIME)) : null;
  },

  releaseAlt() {
    const charge = this.altCharged();
    this.altCharge = null;
    const lead = this.direct?.isSquad ? this.direct.fighters.find(f => !f.dead) : this.direct;
    if (charge == null || !lead || !this.altFire(lead)) return;
    if (!this.askAltFire(lead, charge)) this.game.audio?.play?.('GUI_Button_Press_2_SFX');
  },

  onBattlefrontTorp(d) {
    if (d && typeof d.ammo === 'number') this.torpAmmo = d.ammo;
    if (d && typeof d.reload === 'number') this.torpReloadTimer = d.reload;
    this.fireTorpPulse = 0;
    this.torpedoLockTimer = 0;
  },

  // Whether a menu is open over a Starfighter battle: the keys and the mouse are the menu's, not the craft's.
  sfMenuUp() {
    return !!this.world?.starfighterMode && !!this.game.menus?.open;
  },

  // Shows the live scoreboard while the keyboard pause key or the controller Menu button is held (either one keeps it up).
  holdLiveScoreboard(source, on) {
    const held = (this.liveScoreHeld ||= new Set());
    if (on) held.add(source);
    else held.delete(source);
    if (held.size && !this.world?.winner) showLiveScoreboard(this.game);
    else hideLiveScoreboard();
  },

  // Wingman orders: 1 attack my target, 2 cover me, 3 form up. Giving the order already in force again returns the
  // wingmen to 0, engaging at will (in the starfighter modes the first wingman covers you and the rest fly free).
  // A cinematic camera (hold the cinematic key, then `n`): 1 chase, 2 cockpit, 3 hull, the rest chaseview.js CINE_SHOTS.
  // The view cuts to it.
  cinemaShot(n) {
    const fi = (this.flightInput ||= new PlayerFlightInput());
    fi.setCameraMode(n === 1 ? 'chase' : n === 2 ? 'cockpit' : n === 3 ? 'hull' : 'cine' + n);
    const C = this.r.chase;
    if (C) {
      C.mode = fi.cameraMode;
      C.cut();
    }
  },

  // The controller's way through the cinematic cameras: the next (`dir` 1) or previous one, in the order of their keys
  // (1-9, then 0), from the view now.
  cinemaStep(dir) {
    const order = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0],
      m = this.flightInput?.cameraMode || 'chase',
      now = m === 'chase' ? 1 : m === 'cockpit' ? 2 : m === 'hull' ? 3 : +m.slice(4),
      i = order.indexOf(now);
    this.cinemaShot(order[(i + dir + order.length) % order.length]);
  },

  setWingmanDirective(dir, mode = 0) {
    if (mode !== 0 && (this.ctl?.wingmanMode || 0) === mode) {
      mode = 0;
      dir = 'ENGAGE AT WILL';
    }
    this.wingmanDirective = dir;
    if (this.ctl) this.ctl.wingmanMode = mode;
    sbfLog('Wingman', `directive issued: ${dir}`, { mode });
    this.game.message(`WINGMEN · ${dir}`, 'good');
    const lead = this.direct?.isSquad ? this.direct.fighters.find(f => !f.dead) : this.direct;
    const tag = mode === 1 ? 'SFXEvent_Attack' : mode === 2 ? 'SFXEvent_Guard' : 'SFXEvent_Move';
    const sfx = craftVoice(lead?.type, tag);
    if (sfx) this.game.audio?.play?.(sfx);
  },

  cycleWingmanSpacing() {
    const labels = ['CLOSE', 'REGULAR', 'LOOSE'];
    const D = this.ctl;
    const next = ((D?.wingmanSpacing ?? 1) + 1) % 3;
    if (D) D.wingmanSpacing = next;
    this.wingmanSpacingLabel = labels[next];
    sbfLog('Wingman', `formation spacing: ${labels[next]}`, { spacing: next });
    this.game.message(`WING SPACING · ${labels[next]}`, 'good');
  },

  cycleWingmanFormation() {
    const labels = ['SWORD', 'DAGGERS', 'SHIELD'];
    const D = this.ctl;
    const next = ((D?.wingmanFormation ?? 1) + 1) % 3;
    if (D) D.wingmanFormation = next;
    this.wingmanFormationLabel = labels[next];
    sbfLog('Wingman', `formation shape: ${labels[next]}`, { formation: next });
    this.game.message(`WING FORMATION · ${labels[next]}`, 'good');
  },

  // The Hero Ability key, in the Starfighter modes: a Hero craft fires its first ability ready (sfheroabilities.js).
  heroAbilityKey() {
    if (!this.world?.starfighterMode) return;
    const shown = this.heroAbilityShown();
    if (!shown.length) return;
    if (!shown.some(a => (a[3] <= 0 && a[2] <= 0 && !a[5]) || (a[0] === 'STEALTH' && a[2] > 0))) {
      this.game.audio?.play?.('GUI_Bad_Sound');
      return;
    }
    this.heroAbilityPulse = 0.3;
  },

  // What the pilot's HUD shows of the flown craft's Hero abilities (sfheroabilities.js heroAbilityView): its own, or on a
  // page that shows another's battle (a joined pilot, or a battle on its own thread) the host's word, counted down.
  heroAbilityShown() {
    const lead = this.flownLead?.();
    if (!lead || lead.dead) return [];
    // (a new craft starts with nothing on)
    if (this.heroModsLead !== lead) {
      this.heroModsLead = lead;
      this.heroTurboOn = this.heroRapidOn = false;
    }
    const copy = !!(this.world.netCopy || this.game.sfNet?.role === 'client' || this.game.sfThread);
    let list;
    if (copy) {
      const note = this.heroAbilityNote;
      if (!note) return [];
      const gone = Math.max(0, this.world.time - note.at);
      list = note.list.map(([k, label, on, wait, whole]) => [k, label, on > 0 ? Math.max(0, on - gone) : 0, on > 0 ? 0 : Math.max(0, wait - gone), whole]);
    } else list = heroAbilityView(lead);
    const turbo = list.some(a => a[0] === 'TURBO' && a[2] > 0),
      rapid = list.some(a => a[0] === 'POWER_TO_WEAPONS' && a[2] > 0);
    // (SLAM fills the afterburner as it starts)
    if (turbo && !this.heroTurboOn && this.flightInput) this.flightInput.afterburner = 1;
    // (a page that flies a copy of its craft fires its guns and sets its pace itself: Rapid Fire and SLAM there too)
    if (copy && lead.mods) {
      const R = SF_HERO_RULES;
      if (rapid !== !!this.heroRapidOn) lead.mods.gunRate = rapid ? R.POWER_TO_WEAPONS.gunRate : 1;
      if (turbo !== !!this.heroTurboOn) lead.mods.speed = turbo ? lead.mods.speed * R.TURBO.speed : lead.mods.speed / R.TURBO.speed;
    }
    this.heroTurboOn = turbo;
    this.heroRapidOn = rapid;
    // (and, for one aimed at a target, why it cannot go off at the pilot's locked target now)
    const D = this.ctl,
      at = D?.target && D.target !== D.spot ? D.target : null;
    return list.map(a => [...a.slice(0, 5), heroAbilityBlock(lead, a[0], at)]);
  },

  // Whether `u` is something the pilot flying `lead` can lock: an enemy they can see, not scenery (a Fleet Battle set
  // piece, a nebula), not invincible or just arrived.
  canLockTarget(u, lead) {
    if (!u || u.dead || u.sfInvincible || u.sfSetPiece || !u.player || u.player.id < 0 || u.player.team === lead.player.team || !this.world.viewerSees(u)) return false;
    if ((u.spawnProtectUntil || 0) > this.world.time || slipHides(u, u.x, u.y)) return false;
    if (u.isPad && !(u.maxHealth > 0)) return false;
    return !(u.type && (u.type.bool('Is_Nebula') || u.type.bool('Is_Ion_Storm')));
  },

  // Who has hit the craft the pilot is flying, the latest first (a few of them, for Target My Attacker): the same craft
  // again moves to the front. A new craft starts a new list.
  noteAttacker(lead) {
    if (this.attackersOf !== lead) {
      this.attackersOf = lead;
      this.attackers.length = 0;
    }
    let a = lead.hitFrom || lead.lastAttacker;
    if (a?.isSquad) a = a.fighters.find(f => !f.dead);
    if (!a || a.dead || a === this.attackers[0]) return;
    const i = this.attackers.indexOf(a);
    if (i >= 0) this.attackers.splice(i, 1);
    this.attackers.unshift(a);
    if (this.attackers.length > ATTACKERS_KEPT) this.attackers.length = ATTACKERS_KEPT;
  },

  // Cycle Targets: each press takes the next of the nearest enemy, the nearest enemy starfighter, the nearest objective
  // and the nearest hardpoint, passing over one that is what an earlier press of the round took, then starts again. A
  // target picked any other way starts a new round.
  cycleTarget(lead) {
    const d2 = (x, y, z) => (x - lead.x) ** 2 + (y - lead.y) ** 2 + ((z || 0) - (lead.z || 0)) ** 2;
    const nearest = list => {
      let best = null,
        bestD = Infinity;
      for (const u of list) {
        const d = d2(u.x, u.y, u.z);
        if (d < bestD) {
          bestD = d;
          best = u;
        }
      }
      return best;
    };
    const lockable = this.world.units.filter(u => this.canLockTarget(u, lead));
    const hardpoint = () => {
      const wp = { x: 0, y: 0, z: 0 };
      let best = null,
        bestD = Infinity;
      for (const u of lockable)
        for (const hp of this.targetableHardpointsOf(u)) {
          if (typeof hp.worldPos !== 'function') continue;
          hp.worldPos(wp);
          const d = d2(wp.x, wp.y, wp.z);
          if (d < bestD) {
            bestD = d;
            best = { u, hp };
          }
        }
      return best;
    };
    const ship = u => u && { u, hp: this.pickHardpointNearAim(lead, u) };
    const steps = [
      () => ship(nearest(lockable)),
      () => ship(nearest(lockable.filter(u => u.isFighter))),
      () => ship(nearest((this.world.starfighterMode?.objectiveUnits?.(this.player) || []).filter(u => this.canLockTarget(u, lead)))),
      hardpoint
    ];
    const R = this.targetRound;
    const fresh = !R || R.lead !== lead || this.battlefrontTarget !== R.last;
    const round = fresh ? { lead, step: 0, picks: [], last: null } : R;
    for (let tries = 0; tries < 2 * steps.length; tries++) {
      if (round.step >= steps.length) Object.assign(round, { step: 0, picks: [] });
      const pick = steps[round.step++]();
      if (!pick || round.picks.some(p => p.u === pick.u && (round.step < steps.length || p.hp === pick.hp))) continue;
      round.picks.push(pick);
      round.last = pick.u;
      this.targetRound = round;
      this.battlefrontTarget = pick.u;
      this.battlefrontTargetHp = pick.hp;
      this.torpedoLockTimer = 0;
      sbfLog('Targeting', `cycled to ${pick.u.type?.name || pick.u.id}`, { step: round.step, hp: pick.hp?.kind || null });
      return;
    }
  },

  findTargetInFront(lead) {
    const cp = Math.cos(lead.pitch || 0);
    const fx = Math.cos(lead.heading) * cp,
      fy = Math.sin(lead.heading) * cp,
      fz = Math.sin(lead.pitch || 0);
    const pick = minDot => {
      let best = null,
        bestScore = Infinity;
      for (const u of this.world.units) {
        if (!this.canLockTarget(u, lead)) continue;
        const dx = u.x - lead.x,
          dy = u.y - lead.y,
          dz = (u.z || 0) - (lead.z || 0);
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 1 || dist > 3800) continue;
        const dot = (dx * fx + dy * fy + dz * fz) / dist;
        if (dot < minDot) continue;
        const score = (1 - dot) * 2200 + dist * 0.25;
        if (score < bestScore) {
          bestScore = score;
          best = u;
        }
      }
      return best;
    };
    return pick(0.95) || pick(0.72);
  },

  findNearestEnemyFighter(lead) {
    let bestFighter = null,
      bestFighterD2 = Infinity;
    let bestOther = null,
      bestOtherD2 = Infinity;
    for (const u of this.world.units) {
      if (u.dead || u.player.id < 0 || u.player.team === lead.player.team || !this.world.viewerSees(u)) continue;
      const d2 = (u.x - lead.x) ** 2 + (u.y - lead.y) ** 2 + ((u.z || 0) - (lead.z || 0)) ** 2;
      if (u.isFighter) {
        if (d2 < bestFighterD2) {
          bestFighterD2 = d2;
          bestFighter = u;
        }
      } else if (d2 < bestOtherD2) {
        bestOtherD2 = d2;
        bestOther = u;
      }
    }
    return bestFighter || bestOther;
  }
});
