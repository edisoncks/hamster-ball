import { BALL_COLORS, shadeHex } from '../rendering/palette';

export type BallShape = 'star' | 'circle' | 'triangle' | 'square';
export type Personality = 'player' | 'aggressive' | 'cautious' | 'opportunist';

export interface BallProfile {
  id: number;
  /** Stable English identifier for snapshots, telemetry and tests; UI text uses i18n `hamsterName(id)`. */
  name: string;
  color: string;
  colorLight: string;
  colorDark: string;
  shape: BallShape;
  personality: Personality;
}

export const ROSTER: readonly BallProfile[] = [
  {
    id: 0,
    name: 'Nibbles',
    color: BALL_COLORS.nibbles,
    colorLight: shadeHex(BALL_COLORS.nibbles, 0.35),
    colorDark: shadeHex(BALL_COLORS.nibbles, -0.3),
    shape: 'star',
    personality: 'player',
  },
  {
    id: 1,
    name: 'Biscuit',
    color: BALL_COLORS.biscuit,
    colorLight: shadeHex(BALL_COLORS.biscuit, 0.35),
    colorDark: shadeHex(BALL_COLORS.biscuit, -0.3),
    shape: 'circle',
    personality: 'aggressive',
  },
  {
    id: 2,
    name: 'Mochi',
    color: BALL_COLORS.mochi,
    colorLight: shadeHex(BALL_COLORS.mochi, 0.4),
    colorDark: shadeHex(BALL_COLORS.mochi, -0.22),
    shape: 'triangle',
    personality: 'cautious',
  },
  {
    id: 3,
    name: 'Peanut',
    color: BALL_COLORS.peanut,
    colorLight: shadeHex(BALL_COLORS.peanut, 0.3),
    colorDark: shadeHex(BALL_COLORS.peanut, -0.3),
    shape: 'square',
    personality: 'opportunist',
  },
];

export const PLAYER_ID = 0;
export const BOT_IDS = [1, 2, 3] as const;
