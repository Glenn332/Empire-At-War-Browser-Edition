import { iconUrl } from '../icons.js';
import { db } from '../gamedata.js';
import { edition } from '../edition.js';
import { activeLanguage } from '../language.js';
import { answerWorkerFile } from '../vfs.js';
import { scriptedLoadout, spaceLoadout } from './battleera.js';
import { createdTeam, isFighterFlight } from './sim.js';
import { labelOf } from './objectcatalogue.js';
import { ownText } from '../ownlabels.js';

export function fighterCounts(groups, resolveIcon = iconUrl) {
  const flights = new Map();
  for (const { type, start, remaining } of groups) {
    if (!type || !isFighterFlight(type) || start <= 0) continue;
    const flight = createdTeam(type) || type;
    if (!flights.has(flight)) {
      const members = flight.list('Squadron_Units').map(name => db.type(name)).filter(Boolean);
      let icon = resolveIcon(flight.str('Icon_Name'));
      for (const member of members) {
        if (icon) break;
        icon = resolveIcon(member.str('Icon_Name'));
      }
      flights.set(flight, { name: labelOf(flight), icon, size: members.length || 1, count: 0, reserve: 0 });
    }
    const row = flights.get(flight);
    row.count += start;
    row.reserve = remaining < 0 ? Infinity : row.reserve + remaining - start;
  }
  return [...flights.values()];
}

export class CarrierPreview {
  cache = new Map();
  queue = Promise.resolve();

  // Serialize script runs, dropping requests the pointer has already left.
  scripted(name, faction, era, signal) {
    const key = JSON.stringify([name, faction, era]);
    this.queue = this.queue.then(() => {
      if (signal.aborted || this.cache.has(key)) return this.cache.get(key);
      return new Promise(resolve => {
        clearTimeout(this.idle);
        const worker = this.worker ??= new Worker(new URL('./carrierworker.js?pathsync', import.meta.url), { type: 'module' });
        const timer = setTimeout(() => this.stopWorker(), 20000);
        this.cancel = () => {
          clearTimeout(timer);
          resolve(null);
        };
        worker.onerror = () => this.stopWorker();
        worker.onmessage = ({ data }) => {
          if (data.k === 'vfs') return answerWorkerFile(worker, data);
          if (!('flights' in data)) return;
          clearTimeout(timer);
          this.cancel = null;
          this.idle = setTimeout(() => this.stopWorker(), 60000);
          if (data.flights) this.cache.set(key, data.flights);
          resolve(data.flights);
        };
        worker.postMessage({ k: 'preview', name, faction, era, edition: edition(), language: activeLanguage,
          base: new URL('.', location.href).href });
      });
    }).catch(() => null);
    return this.queue;
  }

  stopWorker() {
    clearTimeout(this.idle);
    this.worker?.terminate();
    this.worker = null;
    this.cancel?.();
    this.cancel = null;
  }

  hide() {
    this.hover?.abort();
  }

  dispose() {
    this.hide();
    this.stopWorker();
  }

  bind(item, selection) {
    const enter = () => {
      this.hover?.abort();
      const hover = this.hover = new AbortController();
      const { signal } = hover;
      const leave = () => hover.abort();
      for (const event of ['mouseleave', 'focusout', 'pointerdown'])
        item.addEventListener(event, leave, { signal });
      const timer = setTimeout(() => {
        window.addEventListener('scroll', leave, { signal, capture: true });
        this.show(item, selection(), signal);
      }, 250);
      this.refresh = enter;
      signal.onabort = () => {
        this.refresh = null;
        clearTimeout(timer);
      };
    };
    item.addEventListener('mouseenter', enter);
    item.addEventListener('focusin', enter);
  }

  async show(item, { label, ships, player, era, enabled }, signal) {
    if (!item.isConnected) return;
    const groups = ships.flatMap(ship => spaceLoadout(ship, player, era));
    const scripts = ships.filter(ship => scriptedLoadout(ship, era));
    if (!scripts.length && !groups.some(group => isFighterFlight(group.type))) return;
    const hint = item.title;
    item.removeAttribute('title');
    const tip = document.createElement('div');
    tip.className = 'carrier-preview';
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
    signal.addEventListener('abort', () => {
      tip.remove();
      item.title = hint;
    });
    const line = (tag, text, parent = tip) => {
      const node = document.createElement(tag);
      node.textContent = text;
      parent.appendChild(node);
      return node;
    };
    const position = () => {
      const bounds = item.getBoundingClientRect();
      const left = innerWidth - bounds.right > bounds.left ? bounds.right + 10 : bounds.left - tip.offsetWidth - 10;
      tip.style.left = Math.max(6, Math.min(left, innerWidth - tip.offsetWidth - 6)) + 'px';
      tip.style.top = Math.max(6, Math.min(bounds.top, innerHeight - tip.offsetHeight - 6)) + 'px';
    };
    const heading = `${ownText('Carrier fighters')} · ${era == null ? ownText('Default') : ownText('Era {era}', { era })}`;
    let unavailable = false;
    if (scripts.length) {
      line('b', heading);
      line('small', ownText('Checking scripted loadout…'));
      position();
      for (const ship of scripts) {
        const flights = await this.scripted(ship.name, player.factionName, era, signal);
        if (signal.aborted) return;
        if (!flights) unavailable = true;
        else for (const name of flights) groups.push({ type: db.type(name), start: 1, remaining: 1 });
      }
      tip.replaceChildren();
    }
    const rows = fighterCounts(groups);
    if (!rows.length && !unavailable) return this.hover.abort();
    line('b', label);
    line('small', heading);
    if (!enabled) line('strong', ownText('Launches off · 0 craft launch automatically'));
    for (const row of rows) {
      const entry = line('div', row.name);
      if (row.icon) {
        const image = document.createElement('img');
        image.alt = '';
        image.src = row.icon;
        entry.prepend(image);
      }
      const count = ownText('Flights: {count}', { count: row.count });
      const reserve = row.reserve ? ' · ' + ownText('Reserve: {count}', { count: row.reserve === Infinity ? ownText('Unlimited') : row.reserve }) : '';
      line('small', count + ' · ' + ownText('Craft: {count}', { count: row.count * row.size }) + reserve, entry);
    }
    if (unavailable) line('small', ownText('Scripted loadout unavailable'));
    else if (scripts.length) line('footer', ownText('Estimated opening wave · Scripts may vary'));
    line('footer', hint);
    position();
  }
}
