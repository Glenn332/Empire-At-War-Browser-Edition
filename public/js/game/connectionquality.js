import { ownText } from '../ownlabels.js';
// Local observations only. A missing echo can mean loss in either direction.
const labels = ['Connected', 'Unstable connection', 'Poor connection', 'Reconnecting…'];

export class ConnectionQuality {
  constructor(now) {
    this.started = this.heard = now;
    this.samples = [];
    this.level = 0;
    this.holdUntil = now;
  }

  sent(now) {
    this.samples.push({ sent: now });
    if (this.samples.length > 10) this.samples.shift();
  }

  echo(sent, now) {
    const sample = this.samples.find(entry => entry.sent === sent);
    if (!sample || sample.delay !== undefined) return;
    sample.delay = now - sent;
    this.heard = now;
    if (sent > (this.latest ?? -Infinity)) {
      this.latest = sent;
      this.delay = sample.delay;
    }
  }

  recentPing(now) {
    return this.latest !== undefined && now - this.latest < 3000 ? this.delay : undefined;
  }

  update(now, behind) {
    const misses = this.samples.filter(sample => sample.delay === undefined && now - sample.sent >= 2000).length;
    const silence = now - this.heard;
    const delay = this.recentPing(now) ?? 0;
    let level = 0;
    if (silence >= 5000) level = 3;
    else if (delay >= 700 || silence >= 2400 || behind >= 1700 || misses >= 3) level = 2;
    else if (delay >= 300 || silence >= 1500 || behind >= 850 || misses) level = 1;
    // Ignore brief fluctuations during recovery, but end reconnection on contact.
    if (level && level >= this.level) this.holdUntil = now + 2500;
    if (level >= this.level || this.level === 3 || now >= this.holdUntil) this.level = level;
    return this.level;
  }
}

export function monitorConnection(lock) {
  const panel = document.createElement('div');
  panel.id = 'connection-quality';
  const status = document.createElement('span');
  const warning = document.createElement('div');
  warning.setAttribute('role', 'status');
  panel.append(status, warning);
  document.body.appendChild(panel);
  let quality, nextProbe, warningUntil, nextWarning = 0;
  const refresh = () => {
    const { game, session } = lock;
    if (lock.closed || lock.lost || game.over) return close();
    const subscriber = (lock.tacticalStream || lock.campaignStream)?.subscriber;
    const now = performance.now();
    // A campaign stays mounted underneath its battle. Only the visible
    // session should issue probes and warnings.
    const covered = globalThis.orbitalHidden || game.shooter?.link?.spaceShown || game.mpBattles?.current?.frame;
    if (!subscriber?.sequence || document.hidden || covered || lock.resyncing) {
      panel.hidden = true;
      quality = null;
      return;
    }
    if (!quality) {
      quality = new ConnectionQuality(now);
      nextProbe = now;
      warningUntil = 0;
    }
    // Mods can add a second row of hero portraits.
    let bottom = 0;
    for (const slot of document.querySelectorAll('#hero_good .heroslot'))
      bottom = Math.max(bottom, slot.getBoundingClientRect().bottom);
    panel.style.setProperty('--portrait-bottom', Math.ceil(bottom + 8) + 'px');
    panel.hidden = false;
    if (now >= nextProbe) {
      quality.sent(now);
      const message = { k: 'ping', probe: true, t: now };
      if (session.sendFast) session.sendFast(0, message);
      else session.send(0, message);
      nextProbe = now + 1000;
    }
    const age = now - Math.max(subscriber.appliedAt ?? now, quality.started);
    const behind = game.paused || game.battle || game.mpBattles?.current ? 0 : age;
    const level = quality.update(now, behind);
    const recent = quality.recentPing(now);
    const ping = recent === undefined || level === 3 ? '' : ' · ' + Math.round(recent) + ' ms';
    panel.dataset.level = level;
    status.textContent = '● ' + ownText(labels[level]) + ping;
    if (level === 2 && now >= nextWarning) {
      warningUntil = now + 5000;
      nextWarning = now + 30000;
    }
    const text = level === 2 && now < warningUntil ? ownText('Commands and movement may be delayed.') : '';
    if (warning.textContent !== text) warning.textContent = text;
  };
  const timer = setInterval(refresh, 500);
  function close() {
    clearInterval(timer);
    panel.remove();
  }
  refresh();
  return {
    heard(now) { if (quality) quality.heard = now; },
    echo(sent, now) { quality?.echo(sent, now); },
    close
  };
}
