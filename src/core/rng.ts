/**
 * Seeded deterministic RNG (mulberry32). All gameplay randomness goes through
 * this type; Math.random is never used in the simulation.
 */
export class RNG {
  private a: number;

  constructor(seed: number) {
    this.a = (seed >>> 0) || 0x9e3779b9;
  }

  /** Current internal state; part of debug snapshots for reproducibility. */
  get state(): number {
    return this.a;
  }

  set state(value: number) {
    this.a = value >>> 0;
  }

  /** Uniform float in [0, 1). */
  next(): number {
    this.a = (this.a + 0x6d2b79f5) >>> 0;
    let t = this.a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Integer in [0, n). */
  int(n: number): number {
    return Math.floor(this.next() * n) % Math.max(1, n);
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    return items[this.int(items.length)];
  }

  /** Returns a new shuffled copy (Fisher-Yates). */
  shuffle<T>(items: readonly T[]): T[] {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  /** Uniform angle in [-PI, PI). */
  angle(): number {
    return this.next() * Math.PI * 2 - Math.PI;
  }

  /** Derive an independent stream from this rng's current state and a salt. */
  fork(salt: number | string): RNG {
    return new RNG(hashSeed(`${this.a}:${salt}`));
  }
}

/** Stable string hash (FNV-1a 32-bit) used to derive seeds from names. */
export function hashSeed(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Derive a per-stage, per-round seed from the match seed. */
export function deriveSeed(baseSeed: number, ...parts: Array<string | number>): number {
  return hashSeed([baseSeed, ...parts].join(':'));
}
