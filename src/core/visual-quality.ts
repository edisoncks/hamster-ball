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

/** `?quality=low|high` overrides; otherwise touch devices start low. */
export function parseQuality(search: string, isTouch: boolean): QualityLevel {
  const q = new URLSearchParams(search).get('quality');
  if (q === 'low' || q === 'high') return q;
  return isTouch ? 'low' : 'high';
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
