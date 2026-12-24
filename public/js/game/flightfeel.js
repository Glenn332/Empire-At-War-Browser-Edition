// What a pilot goes through in the craft, for the HUD of a mod and the camera: the strain of hard turns and ion hits.
const EASY = 0.55; // of the hardest turn: below this nothing builds up
const BUILDS = 1.1; // seconds until a hard turn is felt in full
const PASSES = 0.4;
const SHAKE = 0.35;

export class FlightFeel {
  constructor(shooter) {
    this.shooter = shooter;
    this.reset();
  }

  reset() {
    // how hard the craft turns now, of the hardest it can (set by the flight itself), and what that has built up to
    this.turning = 0;
    this.strain = 0;
    this.ionUntil = 0;
    this.ionSince = 0;
  }

  step(real) {
    const { me, world, control, cam } = this.shooter,
      load = Math.max(0, (this.turning - EASY) / (1 - EASY));
    this.strain = load > this.strain ? Math.min(load, this.strain + real / BUILDS) : Math.max(load, this.strain - real / PASSES);
    if (control.Turn_Strain > 0) cam.shake = Math.max(cam.shake, this.strain * control.Turn_Strain * SHAKE);
    if (!(me.ionUntil > world.time)) this.ionUntil = 0;
    else if (me.ionUntil !== this.ionUntil) {
      if (!this.ionUntil || me.ionUntil > this.ionUntil + 0.05) this.ionSince = world.time;
      this.ionUntil = me.ionUntil;
    }
  }

  // Ion damage that slows the craft: seconds left, seconds since the last hit and how long that one lasts in all.
  ion() {
    const { time } = this.shooter.world;
    if (!(this.ionUntil > time)) return undefined;
    return { Left: this.ionUntil - time, Age: time - this.ionSince, Most: this.ionUntil - this.ionSince };
  }
}
