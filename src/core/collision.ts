/** Pure 2D (XZ plane) geometry helpers shared by stages and physics. */

/** Signed distance to a circle centred on the origin: negative inside. */
export function circleSdf(x: number, z: number, radius: number): number {
  return Math.hypot(x, z) - radius;
}

/**
 * Signed distance to a rounded square centred on the origin with half-size
 * `half` and corner radius `corner`: negative inside, positive outside.
 */
export function roundedRectSdf(x: number, z: number, half: number, corner: number): number {
  const ax = Math.abs(x) - (half - corner);
  const az = Math.abs(z) - (half - corner);
  const outside = Math.hypot(Math.max(ax, 0), Math.max(az, 0));
  const inside = Math.min(Math.max(ax, az), 0);
  return outside + inside - corner;
}

export interface SegmentResult {
  dist: number;
  /** Closest parameter along [a, b] in 0..1. */
  t: number;
  px: number;
  pz: number;
}

/** Closest point on segment a→b to point p. */
export function closestPointOnSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): SegmentResult {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  const t = lenSq < 1e-12 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const cx = ax + dx * t;
  const cz = az + dz * t;
  return { dist: Math.hypot(px - cx, pz - cz), t, px: cx, pz: cz };
}
