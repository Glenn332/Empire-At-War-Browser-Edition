// How a mod's shots look in the Starfighter modes (ours). Some mods draw their shots as particle effects alone, made for
// the RTS's distance and speed: at a pilot's distance, and as fast as these modes fly them, they fall behind the shot or
// are specks. Such a source describes its shots instead (sffactions.js shotStyles and hitFlashes), and they are drawn here
// from the renderer's own glow and bolt batches: a streak, a glow at its head, a flash at the gun, a trail that stays
// behind it, the line a shell leaves from gun to target, and a flash where it lands.
//
// A style: color [r, g, b]; len and width of the streak (world units; len 0 draws none); glow, the size of the light at
// its head, with glowColor and core (the white-hot middle's size); muzzle { size, secs, color }; trail { secs, width,
// color, wave }: wave is how far it wanders, for plasma; wake, the seconds the whole line from gun to target stays lit.
// A style's `EMPIRE` (or another side's name) takes its place for that side's shots.
import { SF_SOURCES, sfSource } from './sffactions.js';

const TRAIL_POINTS = 22;
// how many trails there can be: past this a new missile flies without one
const TRAILS = 220;
const FLASHES = 400;
// further from the camera than this a trail is drawn from every other of its points
const TRAIL_FAR = 5000;
// each piece of a trail reaches this much past its ends, over the next piece's faded tip
const LAP = 0.16;

export class ShotStyles {
  constructor() {
    this.clock = 0;
    this.trails = [];
    this.flashes = [];
    this.world = null;
    this.hits = null;
  }

  // Starts a frame: `cam` is the camera's place, `cockpit` the id of the craft it sits in (none: -1).
  begin(world, dt, cam, cockpit) {
    if (this.world !== world) {
      this.world = world;
      this.trails.length = this.flashes.length = 0;
      this.hits = (world?.starfighterMode && SF_SOURCES[sfSource()]?.hitFlashes) || null;
    }
    this.clock += dt;
    this.cam = cam;
    this.cockpit = cockpit;
  }

  styleOf(def, from) {
    const s = def._sfStyle;
    return s[from?.player?.team?.factionName?.toUpperCase()] || s;
  }

  // A shot in flight.
  draw(p, sp, bolts, stamp) {
    const s = p.style || (p.style = this.styleOf(p.def, p.from));
    if (p.styled === undefined) {
      p.styled = null;
      const inside = p.from && p.from.id === this.cockpit;
      if (s.muzzle && !inside && p.age < 0.2) this.flash(p.sx, p.sy, p.sz, s.muzzle);
      if ((s.trail || s.wake) && this.trails.length < TRAILS) {
        const n = s.trail ? TRAIL_POINTS : 1;
        p.styled = { p, s, stamp, n: 0, at: 0, next: 0, ended: 0, xyzt: new Float32Array(n * 4), x: p.x, y: p.y, z: p.z, seed: Math.random() * 100 };
        this.trails.push(p.styled);
      }
    }
    const t = p.styled;
    if (t) {
      t.stamp = stamp;
      t.x = p.x;
      t.y = p.y;
      t.z = p.z;
      if (s.trail && this.clock >= t.next) {
        this.mark(t);
        t.next = this.clock + s.trail.secs / (TRAIL_POINTS - 2);
      }
    }
    const inv = p.speed > 0 ? 1 / p.speed : 0,
      gone = Math.hypot(p.x - p.sx, p.y - p.sy, p.z - p.sz);
    this.streak(s, p.x, p.y, p.z, p.vx * inv, p.vy * inv, p.vz * inv, gone, sp, bolts);
  }

  // The streak and the light at its head, for a shot that has flown `gone` units (the streak never reaches back past the
  // gun). Ships' bolts sent only to be seen (sffarbolts.js) have no more than this.
  streak(s, x, y, z, dx, dy, dz, gone, sp, bolts) {
    const c = s.color,
      l = Math.min(s.len, gone);
    if (l > 1) bolts.add(x - dx * l, y - dy * l, z - dz * l, x, y, z, s.width, c[0], c[1], c[2]);
    if (s.glow) {
      const g = s.glowColor || c;
      sp.add(x, y, z, s.glow, g[0], g[1], g[2], 1);
      if (s.core) sp.add(x, y, z, s.core, 1, 0.96, 1, 1.2);
    }
  }

  mark(t) {
    const k = t.at * 4;
    t.xyzt[k] = t.x;
    t.xyzt[k + 1] = t.y;
    t.xyzt[k + 2] = t.z;
    t.xyzt[k + 3] = this.clock;
    t.at = (t.at + 1) % TRAIL_POINTS;
    if (t.n < TRAIL_POINTS) t.n++;
  }

  flash(x, y, z, look) {
    if (x === undefined || this.flashes.length >= FLASHES) return;
    this.flashes.push({ x, y, z: z || 0, look, from: this.clock });
  }

  // A hit whose effect is `file`: its flash, if the source gives that effect one. The mod's own effect plays as well.
  hit(file, x, y, z) {
    if (!this.hits || !file) return;
    const look = this.hits.find(([re]) => re.test(file))?.[1];
    if (look) this.flash(x, y, z, look);
  }

  // Ends a frame: the trails and flashes. `stamp` marks the shots drawn this frame: a trail whose shot is not among them
  // stays where it is and fades.
  end(sp, bolts, stamp) {
    const { trails, flashes, clock } = this;
    let n = 0;
    for (const t of trails) {
      if (t.stamp !== stamp && !t.ended) t.ended = clock;
      if (t.s.trail) {
        this.trail(t, sp, bolts);
        if (t.ended && clock - t.ended > t.s.trail.secs) continue;
      } else {
        const p = t.p,
          k = t.ended ? 1 - (clock - t.ended) / t.s.wake : 1;
        if (k <= 0) continue;
        const c = t.s.color;
        bolts.add(p.sx, p.sy, p.sz, t.x, t.y, t.z, t.s.width * 0.6 * k * k, c[0] * k, c[1] * k, c[2] * k);
      }
      trails[n++] = t;
    }
    trails.length = n;
    n = 0;
    for (const f of flashes) {
      const L = f.look,
        k = (clock - f.from) / L.secs;
      if (k >= 1) continue;
      const fade = (1 - k) * (1 - k),
        c = L.color;
      sp.add(f.x, f.y, f.z, L.size * (0.55 + 0.45 * Math.sqrt(k)), c[0], c[1], c[2], fade * 1.2);
      if (L.core !== 0) sp.add(f.x, f.y, f.z, L.size * (L.core || 0.35) * (1 - k * 0.5), 1, 0.97, 0.95, fade * 1.4);
      flashes[n++] = f;
    }
    flashes.length = n;
  }

  trail(t, sp, bolts) {
    const T = t.s.trail,
      c = T.color,
      P = t.xyzt,
      dx = t.x - this.cam.x,
      dy = t.y - this.cam.y,
      dz = t.z - this.cam.z,
      step = dx * dx + dy * dy + dz * dz > TRAIL_FAR * TRAIL_FAR ? 2 : 1;
    let ax = t.x,
      ay = t.y,
      az = t.z;
    for (let i = 0; i < t.n; i += step) {
      const k = ((t.at - 1 - i + TRAIL_POINTS * 2) % TRAIL_POINTS) * 4,
        old = (this.clock - P[k + 3]) / T.secs;
      if (old >= 1) break;
      let x = P[k],
        y = P[k + 1],
        z = P[k + 2];
      if (T.wave) {
        const w = T.wave * old,
          a = P[k + 3] * 23 + t.seed;
        x += Math.sin(a) * w;
        y += Math.sin(a * 1.7) * w;
        z += Math.cos(a * 1.3) * w;
      }
      const lx = (ax - x) * LAP,
        ly = (ay - y) * LAP,
        lz = (az - z) * LAP,
        fade = 1 - old;
      bolts.add(x - lx, y - ly, z - lz, ax + lx, ay + ly, az + lz, T.width * (0.35 + 0.65 * fade), c[0] * fade, c[1] * fade, c[2] * fade);
      ax = x;
      ay = y;
      az = z;
    }
  }
}
