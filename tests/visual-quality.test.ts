import { afterEach, describe, expect, it } from 'vitest';
import { formatVersion } from '../src/core/version';
import {
  computeRenderRatio,
  loadStoredQuality,
  parseQuality,
  resolveQuality,
  type RenderRatioInput,
} from '../src/core/visual-quality';

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function setStoredQuality(value: string | null): void {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => (key === 'hamster-ball-quality' ? value : null),
    },
  });
}

afterEach(() => {
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('quality selection', () => {
  it('defaults to high on desktop and low in touch mode', () => {
    expect(parseQuality('', false)).toBe('high');
    expect(parseQuality('', true)).toBe('low');
    setStoredQuality(null);
    expect(parseQuality('', false)).toBe('high');
    expect(parseQuality('', true)).toBe('low');
  });

  it('uses a saved choice when the URL does not override it', () => {
    expect(parseQuality('', false, 'low')).toBe('low');
    expect(parseQuality('', true, 'high')).toBe('high');
    expect(parseQuality('?quality=ultra', false, 'low')).toBe('low');
  });

  it('lets an explicit URL override win over saved and touch defaults', () => {
    expect(parseQuality('?quality=low', false, 'high')).toBe('low');
    expect(parseQuality('?quality=high', true, 'low')).toBe('high');
  });

  it('reads only valid saved values', () => {
    setStoredQuality('low');
    expect(loadStoredQuality()).toBe('low');
    setStoredQuality('high');
    expect(loadStoredQuality()).toBe('high');
    setStoredQuality('ultra');
    expect(loadStoredQuality()).toBeNull();
    setStoredQuality(null);
    expect(loadStoredQuality()).toBeNull();
  });
});

describe('render ratio', () => {
  const high = resolveQuality('high');
  const low = resolveQuality('low');
  const ratio = (overrides: Partial<RenderRatioInput> & Pick<RenderRatioInput, 'quality'>): number =>
    computeRenderRatio({
      devicePixelRatio: 1,
      cssWidth: 1280,
      cssHeight: 720,
      resScale: 1,
      qaScale: 1,
      ...overrides,
    });

  it('keeps high quality at the capped device pixel ratio', () => {
    expect(ratio({ quality: high, devicePixelRatio: 1 })).toBe(1);
    expect(ratio({ quality: high, devicePixelRatio: 2 })).toBe(2);
    expect(ratio({ quality: high, devicePixelRatio: 3 })).toBe(2);
    expect(ratio({ quality: high, devicePixelRatio: 3.5 })).toBe(2);
    // qaScale 1 must leave the preset unchanged; a cap here would force every screen to 1×.
    expect(ratio({ quality: high, devicePixelRatio: 3, qaScale: 1 })).toBe(2);
  });

  it('caps low quality by its DPR limit and pixel budget', () => {
    expect(ratio({ quality: low, devicePixelRatio: 2, cssWidth: 800, cssHeight: 450 })).toBe(1.5);
    expect(ratio({ quality: low, devicePixelRatio: 1, cssWidth: 1440, cssHeight: 900 })).toBeCloseTo(0.8, 10);
    expect(ratio({ quality: low, devicePixelRatio: 3, cssWidth: 933, cssHeight: 420 })).toBeCloseTo(1280 / 933, 10);
  });

  it('applies the adaptive and QA scales as multipliers', () => {
    expect(ratio({ quality: high, devicePixelRatio: 2, qaScale: 0.5 })).toBe(1);
    expect(ratio({ quality: high, devicePixelRatio: 2, resScale: 0.6 })).toBeCloseTo(1.2, 10);
    expect(ratio({ quality: low, devicePixelRatio: 2, cssWidth: 800, cssHeight: 450, qaScale: 0.5 })).toBe(0.75);
    expect(ratio({ quality: low, devicePixelRatio: 2, cssWidth: 800, cssHeight: 450, resScale: 0.6 })).toBeCloseTo(0.9, 10);
  });

  it('floors the ratio at 0.25', () => {
    expect(ratio({ quality: low, devicePixelRatio: 1, cssWidth: 5120, cssHeight: 2880, qaScale: 0.5 })).toBe(0.25);
  });

  it('treats a missing or zero device pixel ratio as 1', () => {
    expect(ratio({ quality: high, devicePixelRatio: 0 })).toBe(1);
    expect(ratio({ quality: high, devicePixelRatio: Number.NaN })).toBe(1);
  });
});

describe('version label', () => {
  it('formats version and build id for display', () => {
    expect(formatVersion('1.2.3', 'abc1234')).toBe('v1.2.3 · abc1234');
  });

  it('provides a display label for the built app', () => {
    expect(formatVersion()).toMatch(/^v\d+\.\d+\.\d+ · \S+$/);
  });
});
