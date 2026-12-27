// What a person in the seat of a craft or ship does the same way wherever the battle runs: volleys, orders for the ships
// nearby and the power split. The pilot of a page (spaceshooter.js) and the one that stands in for a pilot of another page
// (remotepilot.js) build on it. Nothing here needs a page: the battle thread loads it too.
import { addStatus, refreshMods } from './abilities.js';
import { modeAllows } from './firemodes.js';
import { ownText } from '../ownlabels.js';

// settle: seconds after a volley until its guns recharge
export const VOLLEY = { settle: 1.5 };
const FLEET = { reach: 4000, hold: 60 };

export const COL = {
  hud: '#eef3f8',
  text: '#eef3f8',
  dim: 'rgba(225,234,244,0.62)',
  faint: 'rgba(255,255,255,0.14)',
  glass: 'rgba(6,10,16,0.62)',
  foe: '#ff7a64',
  foeHot: '#ff5040',
  foeDim: 'rgba(255,122,100,0.5)',
  ally: '#7cc7ff',
  own: '#7cc7ff',
  warn: '#ffd76a',
  shield: '#6cc8ff',
  hull: '#eef3f8',
  hullLow: '#ff5040'
};

export const isMissile = proj => /MISSILE|TORPEDO|ROCKET|BOMB/i.test(proj.str('Projectile_Category'));
export const isBomb = proj => /BOMB/i.test(proj.str('Projectile_Category'));
export const isHoming = proj => /MISSILE|TORPEDO/i.test(proj.str('Projectile_Category'));

// Who builds on it has: me, ent, world, game.human, control, target, sub, focus, cam, pow, sys, status, volleyAt, volleyOwed,
// fleet, fleetKind and fleetUntil, and say, tone, sound and voice for the player.
export class CraftCommander {
  volley() {
    const u = this.me,
      w = this.world,
      T = this.target && !this.target.dead ? this.target : null;
    const left = this.volleyAt + this.control.Volley_Delay - w.time;
    if (left > 0) {
      this.say(ownText('Volley recharging \u2014 {left} s', { left: Math.ceil(left) }), COL.dim, 1);
      this.tone('empty');
      return;
    }
    if (!T) {
      this.say('No target', COL.warn, 1);
      this.tone('empty');
      return;
    }
    let n = 0;
    this.volleyOwed.length = 0;
    for (const hp of u.hardpoints) {
      if (!hp.isWeapon || !hp.alive || hp.pulsesLeft > 0 || !(hp.cooldown > 0) || !modeAllows(hp.modes, u.abilities)) continue;
      if (!w.canBear(u, hp, T) || w.restricted(hp, T)) continue;
      this.volleyOwed.push([hp, hp.cooldown]);
      hp.cooldown = 0;
      n++;
    }
    if (!n) {
      this.say('No weapons bear on the target', COL.warn, 1.2);
      this.tone('empty');
      return;
    }
    this.volleyAt = w.time;
    this.focus = true;
    this.say(ownText('Volley \u2014 {count} weapons', { count: n }), COL.own, 1.2);
    this.sound('GUI_Weapon_Boost_SFX');
    this.cam.shake = Math.max(this.cam.shake, 0.35);
  }

  fleetOrder(kind) {
    const u = this.me,
      w = this.world,
      T = this.target && !this.target.dead ? this.target : null;
    if (kind === 'free') {
      const n = this.fleet.size;
      this.freeFleet();
      this.say(n ? 'Fleet back under AI command' : 'No fleet', COL.dim, 1.2);
      return;
    }
    if (kind === 'attack' && !T) {
      this.say('Select a target first', COL.warn, 1.2);
      this.tone('empty');
      return;
    }
    const me = this.game.human,
      R = FLEET.reach * FLEET.reach;
    const list = [];
    for (const s of w.squads) {
      const f = s.fighters[0];
      if (s.dead || s === this.ent || s.player !== me || !f || s.hyper || f.hyper || (f.x - u.x) ** 2 + (f.y - u.y) ** 2 > R) continue;
      list.push(s);
    }
    for (const o of w.units) {
      if (o.dead || o === u || o.squad || o.player !== me || !o.isMobile || o.hyper || o.suspended || o.isSpecialWeapon || !o.hasWeapons) continue;
      if ((o.x - u.x) ** 2 + (o.y - u.y) ** 2 > R) continue;
      list.push(o);
    }
    for (const e of this.fleet.keys()) if (!list.includes(e) && !e.dead) list.push(e);
    if (!list.length) {
      this.say('No ships of yours nearby', COL.warn, 1.2);
      this.tone('empty');
      return;
    }
    for (const e of list) {
      if (!this.fleet.has(e)) {
        this.fleet.set(e, e.noAI);
        e.noAI = true;
        e.aiPlan = null;
        e.held = true;
      }
      if (kind === 'attack') {
        const sub = this.subHp();
        e.setOrder({ kind: 'attack', target: T, held: true, now: true, ...(sub && e.isSquad ? { hp: sub } : {}) });
        if (!e.isSquad && sub) e.targetHp = sub;
      } else e.setOrder({ kind: 'guard', target: this.ent, held: true, now: true });
    }
    this.fleetKind = kind;
    this.fleetUntil = w.time + FLEET.hold;
    const lead = list.find(e => !e.isSquad) || list[0],
      lt = lead && (lead.isSquad ? lead.type || (lead.fighters[0] && lead.fighters[0].type) : lead.type);
    if (lt) this.voice(kind === 'attack' ? lt.str('SFXEvent_Attack') : lt.str('SFXEvent_Guard') || lt.str('SFXEvent_Move'));
    this.say(kind === 'attack' ? ownText('Fleet: {count} ships engaging {name}', { count: list.length, name: T.name }) : ownText('Fleet: {count} ships forming up', { count: list.length }), COL.own, 1.6);
    this.sound('GUI_Button_Press_2_SFX');
  }

  freeFleet() {
    for (const [e, was] of this.fleet) {
      e.held = undefined;
      e.noAI = was;
      if (!e.dead) e.setOrder({ kind: 'idle', now: true });
    }
    this.fleet.clear();
    this.fleetKind = '';
  }

  fleetStep() {
    if (!this.fleet.size) return;
    const w = this.world;
    for (const e of [...this.fleet.keys()])
      if (e.dead || (e.isSquad && !e.fighters.length)) {
        e.held = undefined;
        this.fleet.delete(e);
      }
    if (!this.fleet.size) {
      this.fleetKind = '';
      return;
    }
    if (w.time > this.fleetUntil || !this.me) {
      this.freeFleet();
      return;
    }
    if (this.fleetKind === 'attack') {
      let hold = false;
      for (const e of this.fleet.keys()) if (e.order.kind === 'attack' && e.order.target && !e.order.target.dead) hold = true;
      if (!hold) {
        for (const e of this.fleet.keys()) e.setOrder({ kind: 'guard', target: this.ent, held: true, now: true });
        this.fleetKind = 'follow';
        this.say('Fleet: target destroyed, forming up', COL.own, 1.6);
      }
    }
  }

  subHp() {
    const t = this.target;
    if (!t || this.sub < 0) return null;
    const h = t.hardpoints[this.sub];
    if (!h || !h.alive) {
      this.sub = -1;
      return null;
    }
    return h;
  }

  applyPower() {
    const u = this.me;
    if (!u) return;
    const P = this.pow,
      ke = P[0] / 2,
      kw = P[1] / 2,
      ks = this.sys === 3 ? P[2] / 2 : 1;
    let st = this.status;
    const fresh = !st;
    if (!st) st = this.status = { kind: 'SPACE_SHOOTER_POWER', source: this, dur: 1e9 };
    st.speed = 0.85 + 0.15 * ke;
    st.weaponDelay = 1 / (0.8 + 0.2 * kw);
    st.damageDealt = 1 + 0.08 * (kw - 1);
    st.shieldRegen = 0.35 + 0.65 * ks;
    if (fresh) addStatus(this.world, u, st);
    else refreshMods(u);
  }
}
