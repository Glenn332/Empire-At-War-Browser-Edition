// How a mod's shots look in the Starfighter modes (ours). Some mods draw their shots as particle effects alone, made for
// the RTS's distance and speed: at a pilot's distance, and as fast as these modes fly them, they fall behind the shot or
// are specks. Such a source describes its shots instead (sffactions.js shotStyles and hitFlashes), and they are drawn here
// from the renderer's own glow and bolt batches: a streak, a glow at its head, a flash at the gun, a trail that stays
// behind it, the line a shell leaves from gun to target, and a flash where it lands.
//
// A style: color [r, g, b]; len and width of the streak (world units; len 0 draws none); glow, the size of the light at
// its head, with glowColor and core (the white-hot middle's size); muzzle { size, secs, color }; trail { secs, width,
// color, wave }: wave is how far it wanders, for plasma; wake, the seconds the whole line from gun to target stays lit.
// A bullet has a tracer instead of all that: tracer { wide, long, rounds, apart, stray }, a white-hot thread in the style's
// color with a tail that thins out behind it (sfbolts.js), `wide` its half width. A gun faster than the battle counts its
// shots one by one (each stands for a burst) shows `rounds` of them to a shot, `apart` units behind each other and up to
// `stray` off its line. Those are only seen: the one in front is the shot.
// A style's `EMPIRE` (or another side's name) takes its place for that side's shots.
import { SF_SOURCES, sfSource } from './sffactions.js';

const TRAIL_POINTS = 22;
// how many trails there can be: past this a new missile flies without one
const TRAILS = 220;
const FLASHES = 400;
// how many shots at once can have more rounds than one, and the sparks of a bullet's hit
const BURSTS = 900,
  // (a bullet's: how far its color is driven, and its least half width and length by its distance)
  HOT = 1.45,
  LEAST_WIDE = 0.0026,
  LEAST_LONG = 0.013;
const SPARKS = 5;
// further from the camera than this a trail is drawn from every other of its points
const TRAIL_FAR = 5000;
// each piece of a trail reaches this much past its ends, over the next piece's faded tip
const LAP = 0.16;

export class ShotStyles {
  constructor() {
    this.clock = 0;
    this.trails = [];
    this.flashes = [];
    this.bursts = [];
    this.world = null;
    this.hits = null;
  }

  // Starts a frame: `cam` is the camera's place, `cockpit` the id of the craft it sits in (none: -1), `threads` the
  // batch tracers are drawn in.
  begin(world, dt, cam, cockpit, threads) {
    this.threads = threads;
    if (this.world !== world) {
      this.world = world;
      this.trails.length = this.flashes.length = this.bursts.length = 0;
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
      if (s.muzzle && !inside && p.age < 0.2) this.flash(p.sx, p.sy, p.sz, s.muzzle, s.tracer ? p : null);
      if ((s.trail || s.wake) && this.trails.length < TRAILS) {
        const n = s.trail ? TRAIL_POINTS : 1;
        p.styled = { p, s, stamp, n: 0, at: 0, next: 0, ended: 0, xyzt: new Float32Array(n * 4), x: p.x, y: p.y, z: p.z, seed: Math.random() * 100 };
        this.trails.push(p.styled);
      } else if (s.tracer?.rounds > 1 && this.bursts.length < BURSTS) {
        p.styled = { p, s, stamp, ended: 0, x: p.x, y: p.y, z: p.z, dx: 0, dy: 0, dz: 0, gone: 0, speed: p.speed, seed: Math.random() * 1000 };
        this.bursts.push(p.styled);
      }
    }
    const t = p.styled;
    if (t) {
      t.stamp = stamp;
      t.x = p.x;
      t.y = p.y;
      t.z = p.z;
      if (s.tracer) {
        const k = p.speed > 0 ? 1 / p.speed : 0;
        t.dx = p.vx * k;
        t.dy = p.vy * k;
        t.dz = p.vz * k;
        t.gone = Math.hypot(p.x - p.sx, p.y - p.sy, p.z - p.sz);
        t.speed = p.speed;
      }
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
    const c = s.color;
    if (s.tracer) {
      const l = Math.min(s.tracer.long, gone);
      if (l > 1) this.thread(x, y, z, dx, dy, dz, s, l, gone);
      return;
    }
    const l = Math.min(s.len, gone);
    if (l > 1) bolts.add(x - dx * l, y - dy * l, z - dz * l, x, y, z, s.width, c[0], c[1], c[2]);
    if (s.glow) {
      const g = s.glowColor || c;
      sp.add(x, y, z, s.glow, g[0], g[1], g[2], 1);
      if (s.core) sp.add(x, y, z, s.core, 1, 0.96, 1, 1.2);
    }
  }

  // One round, `back` units past the gun at most. Far off it keeps a least size in view, or its light would be lost.
  thread(x, y, z, dx, dy, dz, s, l, back) {
    if (!this.threads) return;
    const { wide, apart, long } = s.tracer,
      far = this.cam ? Math.hypot(x - this.cam.x, y - this.cam.y, z - this.cam.z) : 0,
      c = (s.hot ||= s.color.map(v => v * HOT));
    this.threads.add(x, y, z, dx, dy, dz, Math.max(wide, far * LEAST_WIDE), Math.max(l, Math.min(back, far * LEAST_LONG, (apart || long * 2) * 0.6)), c);
  }

  // The rounds behind a shot. Once it has landed (or run out) those still on their way fly on to where it did.
  burst(b) {
    const { long, rounds, apart, stray } = b.s.tracer,
      on = b.ended ? (this.clock - b.ended) * b.speed : 0,
      up = Math.hypot(b.dx, b.dy) || 1,
      sx = -b.dy / up,
      sy = b.dx / up;
    let left = false;
    for (let i = 1; i < rounds; i++) {
      const back = (i + 0.3 * Math.sin(b.seed + i * 5.3)) * apart - on;
      if (back <= 0) continue;
      left = true;
      const l = Math.min(long, b.gone - back);
      if (l <= 1) continue;
      const u = Math.sin(b.seed * 1.7 + i * 2.4) * stray,
        v = Math.cos(b.seed * 2.3 + i * 3.1) * stray;
      this.thread(b.x - b.dx * back + sx * u, b.y - b.dy * back + sy * u, b.z - b.dz * back + v, b.dx, b.dy, b.dz, b.s, l, b.gone - back);
    }
    return left;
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

  // (`shot`: a bullet's, whose flash is a tongue of fire along its way, and stays with the craft that fired it)
  flash(x, y, z, look, shot = null) {
    if (x === undefined || this.flashes.length >= FLASHES) return;
    this.flashes.push({ x, y, z: z || 0, look, from: this.clock, seed: Math.random() * 1000, u: null, d: null });
    if (!shot) return;
    const f = this.flashes[this.flashes.length - 1],
      k = shot.speed > 0 ? 1 / shot.speed : 0;
    f.d = [shot.vx * k, shot.vy * k, shot.vz * k];
    if (shot.from?.isFighter) f.u = shot.from;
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
    for (const b of this.bursts) {
      if (b.stamp !== stamp && !b.ended) b.ended = clock;
      if (this.threads && (this.burst(b) || !b.ended)) this.bursts[n++] = b;
    }
    this.bursts.length = n;
    n = 0;
    for (const f of flashes) {
      const L = f.look,
        k = (clock - f.from) / L.secs;
      if (k >= 1) continue;
      const fade = (1 - k) * (1 - k),
        c = L.color;
      if (f.u) {
        const go = (clock - f.from) * (f.u.speed || 0),
          cp = Math.cos(f.u.pitch || 0) * go;
        f.x += Math.cos(f.u.heading) * cp - (f.gx || 0);
        f.y += Math.sin(f.u.heading) * cp - (f.gy || 0);
        f.z += Math.sin(f.u.pitch || 0) * go - (f.gz || 0);
        f.gx = Math.cos(f.u.heading) * cp;
        f.gy = Math.sin(f.u.heading) * cp;
        f.gz = Math.sin(f.u.pitch || 0) * go;
      }
      if (f.d) this.threads?.add(f.x + f.d[0] * L.size * 1.6, f.y + f.d[1] * L.size * 1.6, f.z + f.d[2] * L.size * 1.6, f.d[0], f.d[1], f.d[2], L.size * 0.4 * fade, L.size * 1.7, c);
      sp.add(f.x, f.y, f.z, L.size * (0.55 + 0.45 * Math.sqrt(k)), c[0], c[1], c[2], fade * 1.2);
      if (L.sparks && this.threads)
        for (let i = 0; i < SPARKS; i++) {
          const a = f.seed + i * 2.4,
            h = Math.sin(f.seed * 3 + i * 1.9),
            w = Math.sqrt(1 - h * h),
            dx = Math.cos(a) * w,
            dy = Math.sin(a) * w,
            r = L.sparks * (0.25 + 0.75 * Math.sqrt(k)) * (0.6 + 0.4 * Math.sin(a * 7));
          this.threads.add(f.x + dx * r, f.y + dy * r, f.z + h * r, dx, dy, h, L.sparks * 0.022 * (1 - k), L.sparks * 0.45 * (1 - k), c);
        }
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
