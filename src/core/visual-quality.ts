import { STORAGE_KEYS } from './config';

export type QualityLevel = 'high' | 'low';

export interface VisualQuality {
  level: QualityLevel;
  /** Maximum device pixel ratio used for the 3D drawing buffer. */
  dprCap: number;
  /** Maximum drawing-buffer size; null means uncapped (beyond DPR cap). */
  pixelBudget: { width: number; height: number } | null;
  antialias: boolean;
  shadowMapSize: number;
  /** Flat dark ellipse shadows under balls (low quality). */
  blobShadows: boolean;
  /** Multiplier applied to particle counts. */
  particleScale: number;
  /** Multiplier applied to decorative prop counts. */
  propDensity: number;
}

export function resolveQuality(level: QualityLevel): VisualQuality {
  if (level === 'low') {
    return {
      level: 'low',
      dprCap: 1.5,
      pixelBudget: { width: 1280, height: 720 },
      antialias: false,
      shadowMapSize: 1024,
      blobShadows: true,
      particleScale: 0.45,
      propDensity: 0.55,
    };
  }
  return {
    level: 'high',
    dprCap: 2,
    pixelBudget: null,
    antialias: true,
    shadowMapSize: 2048,
    blobShadows: false,
    particleScale: 1,
    propDensity: 1,
  };
}

export interface RenderRatioInput {
  devicePixelRatio: number;
  cssWidth: number;
  cssHeight: number;
  quality: VisualQuality;
  /** Adaptive drawing-buffer scale (always 1 on high quality). */
  resScale: number;
  /** QA-only multiplier; 1 outside QA runs. */
  qaScale: number;
}

/**
 * Drawing-buffer pixels per CSS pixel: device pixel ratio capped by the preset,
 * multiplied by the adaptive and QA scales, limited by the preset pixel budget,
 * and floored at 0.25. The QA scale is a multiplier, so 1 leaves the preset intact.
 */
export function computeRenderRatio(input: RenderRatioInput): number {
  const { devicePixelRatio, cssWidth, cssHeight, quality, resScale, qaScale } = input;
  let ratio = Math.min(devicePixelRatio || 1, quality.dprCap) * resScale;
  if (quality.pixelBudget) {
    ratio = Math.min(
      ratio,
      quality.pixelBudget.width / Math.max(1, cssWidth),
      quality.pixelBudget.height / Math.max(1, cssHeight),
    );
  }
  ratio *= qaScale;
  return Math.max(0.25, ratio);
}

/** Read the saved quality choice, if any. */
export function loadStoredQuality(): QualityLevel | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.quality);
    if (raw === 'high' || raw === 'low') return raw;
  } catch {
    /* storage may be unavailable */
  }
  return null;
}

/**
 * Quality precedence: explicit `?quality=` override, then the saved choice,
 * then the default (touch devices start low, others high).
 */
export function parseQuality(search: string, isTouch: boolean, stored: QualityLevel | null = null): QualityLevel {
  const q = new URLSearchParams(search).get('quality');
  if (q === 'low' || q === 'high') return q;
  return stored ?? (isTouch ? 'low' : 'high');
}

export function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

/**
 * `?touch=1` previews mobile UI on desktop, `?touch=0` forces keyboard layout
 * on a touch device. Without the param, touch devices get mobile controls.
 */
export function resolveTouchMode(search: string): boolean {
  const t = new URLSearchParams(search).get('touch');
  if (t === '1') return true;
  if (t === '0') return false;
  return isTouchDevice();
}
