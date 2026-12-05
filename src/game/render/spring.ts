// A damped spring, the one motion primitive of the gun view: x is pulled toward
// `target` with `stiffness` and slowed by `damping` (per unit mass). Pure: no
// three.js, no DOM, no clock.
//
// `step` integrates with semi-implicit Euler in substeps of at most 1/240 s, so
// it stays stable for any frame length and for the stiffest feel used (320/22).

const MAX_SUBSTEP_S = 1 / 240;
/** Frames longer than this are treated as this long (a tab coming back from the background). */
const MAX_STEP_S = 0.25;

export class Spring {
  x = 0;
  v = 0;
  target = 0;

  constructor(public stiffness: number, public damping: number) {}

  /** Adds `impulse` to the velocity (units of x per second). */
  kick(impulse: number): void {
    this.v += impulse;
  }

  step(dt: number): void {
    if (!(dt > 0)) return;
    const t = Math.min(dt, MAX_STEP_S);
    const n = Math.ceil(t / MAX_SUBSTEP_S);
    const h = t / n;
    const k = this.stiffness;
    const c = this.damping;
    for (let i = 0; i < n; i++) {
      this.v += (-k * (this.x - this.target) - c * this.v) * h;
      this.x += this.v * h;
    }
  }

  /** Jumps to `x` at rest, with the target there too. */
  reset(x = 0): void {
    this.x = x;
    this.v = 0;
    this.target = x;
  }
}
