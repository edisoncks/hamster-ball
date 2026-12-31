import { ROUND, STAGE_IDS, STORAGE_KEYS, type StageId } from './config';

/** Per-match setup chosen by the player on the Match Setup sheet. */
export interface MatchSettings {
  /** Number of rounds in the match. */
  rounds: number;
  /** Length of each round in seconds. */
  roundLength: number;
  /** Selected stages in canonical STAGE_IDS order; never empty. */
  stages: StageId[];
}

export interface MatchSettingsInput {
  rounds?: unknown;
  roundLength?: unknown;
  stages?: unknown;
}

export const MATCH_LIMITS = {
  minRounds: 1,
  maxRounds: 10,
  minRoundLength: 30,
  maxRoundLength: 180,
  roundLengthStep: 15,
} as const;

export const DEFAULT_MATCH_SETTINGS: MatchSettings = {
  rounds: ROUND.roundsPerMatch,
  roundLength: ROUND.length,
  stages: [...STAGE_IDS],
};

function clampStepped(value: unknown, min: number, max: number, step: number, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  const stepped = Math.round(n / step) * step;
  return Math.max(min, Math.min(max, stepped));
}

/** Sanitise arbitrary input: clamp values to the allowed ranges and keep stages canonical, unique and non-empty. */
export function normalizeMatchSettings(input?: MatchSettingsInput | null): MatchSettings {
  const rawStages = Array.isArray(input?.stages) ? input.stages : [];
  const wanted = new Set<StageId>();
  for (const s of rawStages) {
    if (typeof s === 'string' && (STAGE_IDS as readonly string[]).includes(s)) wanted.add(s as StageId);
  }
  const stages = STAGE_IDS.filter((id) => wanted.has(id));
  return {
    rounds: clampStepped(input?.rounds, MATCH_LIMITS.minRounds, MATCH_LIMITS.maxRounds, 1, DEFAULT_MATCH_SETTINGS.rounds),
    roundLength: clampStepped(
      input?.roundLength,
      MATCH_LIMITS.minRoundLength,
      MATCH_LIMITS.maxRoundLength,
      MATCH_LIMITS.roundLengthStep,
      DEFAULT_MATCH_SETTINGS.roundLength,
    ),
    stages: stages.length > 0 ? stages : [...STAGE_IDS],
  };
}

/** Parse persisted JSON; corrupt or missing data falls back to defaults. */
export function parseMatchSettings(raw: string | null | undefined): MatchSettings {
  if (!raw) return normalizeMatchSettings(null);
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return normalizeMatchSettings(null);
    return normalizeMatchSettings(parsed as MatchSettingsInput);
  } catch {
    return normalizeMatchSettings(null);
  }
}

export function loadMatchSettings(): MatchSettings {
  try {
    return parseMatchSettings(localStorage.getItem(STORAGE_KEYS.matchSettings));
  } catch {
    return normalizeMatchSettings(null);
  }
}

export function saveMatchSettings(settings: MatchSettings): void {
  try {
    localStorage.setItem(STORAGE_KEYS.matchSettings, JSON.stringify(settings));
  } catch {
    /* storage may be unavailable */
  }
}

/**
 * Stage order for a match: the selected stages in canonical order, repeated
 * cyclically to fill `rounds`. When `startStage` is given the cycle starts
 * there; if it is not selected it is prepended so `?stage=` boot still works.
 */
export function buildStageOrder(settings: MatchSettings, startStage?: StageId): StageId[] {
  const selected = STAGE_IDS.filter((id) => settings.stages.includes(id));
  const pool = selected.length > 0 ? selected : [...STAGE_IDS];
  let order = pool;
  const rounds = Math.max(1, Math.round(settings.rounds));
  if (startStage && !pool.includes(startStage)) {
    // `?stage=` boot override: force round 1, then continue through the selected pool.
    const out: StageId[] = [startStage];
    for (let i = 1; i < rounds; i++) out.push(pool[(i - 1) % pool.length]);
    return out;
  }
  if (startStage) {
    const idx = pool.indexOf(startStage);
    order = [...pool.slice(idx), ...pool.slice(0, idx)];
  }
  const out: StageId[] = [];
  for (let i = 0; i < rounds; i++) out.push(order[i % order.length]);
  return out;
}
