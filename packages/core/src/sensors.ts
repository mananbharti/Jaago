/**
 * Motion missions (shake, steps, squats) from accelerometer samples.
 * Samples are total acceleration in m/s² including gravity (DeviceMotionEvent
 * accelerationIncludingGravity on the web, TYPE_ACCELEROMETER on Android).
 * These are heuristics, tuned for a phone held in the hand.
 */
export const G = 9.81;

export interface MotionSample { t: number; x: number; y: number; z: number }

export function magnitude(s: MotionSample): number {
  return Math.hypot(s.x, s.y, s.z);
}

/** Shake threshold in m/s² above gravity for difficulty 1..4. */
export function shakeThreshold(difficulty: number): number {
  return [8, 11, 14, 17][Math.min(4, Math.max(1, difficulty)) - 1]!;
}

/** Counts strong jolts, at most one every 180 ms. */
export class ShakeCounter {
  count = 0;
  private last = -Infinity;
  constructor(private readonly threshold: number) {}
  push(s: MotionSample): boolean {
    if (Math.abs(magnitude(s) - G) >= this.threshold && s.t - this.last >= 180) {
      this.last = s.t;
      this.count++;
      return true;
    }
    return false;
  }
}

/** Step counter: low-pass the magnitude and count peaks above 1.12 g, at least 280 ms apart. */
export class StepCounter {
  count = 0;
  private f = G;
  private prev = G;
  private rising = false;
  private lastStep = -Infinity;
  push(s: MotionSample): boolean {
    this.f = this.f * 0.75 + magnitude(s) * 0.25;
    let stepped = false;
    if (this.f > this.prev) this.rising = true;
    else if (this.rising && this.f < this.prev) {
      this.rising = false;
      if (this.prev > G * 1.12 && this.prev < G * 2.5 && s.t - this.lastStep >= 280) {
        this.lastStep = s.t;
        this.count++;
        stepped = true;
      }
    }
    this.prev = this.f;
    return stepped;
  }
}

/**
 * Squat counter: a squat is a dip below 0.82 g (going down) followed within
 * 0.4–3 s by a push above 1.15 g (standing up), then a calm moment.
 */
export class SquatCounter {
  count = 0;
  private f = G;
  private dipAt: number | null = null;
  private lastSquat = -Infinity;
  push(s: MotionSample): boolean {
    this.f = this.f * 0.8 + magnitude(s) * 0.2;
    if (this.dipAt === null && this.f < G * 0.82 && s.t - this.lastSquat > 700) this.dipAt = s.t;
    if (this.dipAt !== null) {
      const dt = s.t - this.dipAt;
      if (dt > 3000) this.dipAt = null;
      else if (dt >= 400 && this.f > G * 1.15) {
        this.dipAt = null;
        this.lastSquat = s.t;
        this.count++;
        return true;
      }
    }
    return false;
  }
}
