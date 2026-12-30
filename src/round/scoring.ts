import { KO_CREDIT_TICKS } from '../core/config';
import type { LastTouch } from '../actors/hamster/physics';

/**
 * Returns the ball id that earns the point for a KO of `ballId` at `tick`, or
 * null when nobody deserves it. Credit goes to the last *other* ball that
 * touched the victim within the credit window (inclusive, in fixed ticks).
 */
export function creditForKO(
  lastTouch: LastTouch | null,
  ballId: number,
  tick: number,
  windowTicks: number = KO_CREDIT_TICKS,
): number | null {
  if (!lastTouch) return null;
  if (lastTouch.by === ballId) return null;
  const age = tick - lastTouch.tick;
  if (age < 0 || age > windowTicks) return null;
  return lastTouch.by;
}

export interface StandingRow {
  ballId: number;
  name: string;
  score: number;
  roundScore: number;
  color: string;
  shape: string;
}

/**
 * Sort a standings table. `by: 'round'` orders by round score, then total;
 * `by: 'total'` orders by match total, then round score. Ties fall back to id.
 */
export function sortStandings<T extends { ballId: number; score: number; roundScore: number }>(
  rows: readonly T[],
  by: 'round' | 'total',
): T[] {
  return rows.slice().sort((a, b) => {
    const primary = by === 'round' ? b.roundScore - a.roundScore : b.score - a.score;
    if (primary !== 0) return primary;
    const secondary = by === 'round' ? b.score - a.score : b.roundScore - a.roundScore;
    if (secondary !== 0) return secondary;
    return a.ballId - b.ballId;
  });
}

/** Winner ball id, or null when the top total is shared (DRAW). */
export function matchWinner(rows: readonly { ballId: number; score: number }[]): number | null {
  let best = -Infinity;
  let winners: number[] = [];
  for (const r of rows) {
    if (r.score > best) {
      best = r.score;
      winners = [r.ballId];
    } else if (r.score === best) {
      winners.push(r.ballId);
    }
  }
  return winners.length === 1 ? winners[0] : null;
}
