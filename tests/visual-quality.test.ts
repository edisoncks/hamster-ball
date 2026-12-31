import { afterEach, describe, expect, it } from 'vitest';
import { formatVersion } from '../src/core/version';
import { loadStoredQuality, parseQuality } from '../src/core/visual-quality';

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

describe('version label', () => {
  it('formats version and build id for display', () => {
    expect(formatVersion('1.2.3', 'abc1234')).toBe('v1.2.3 · abc1234');
  });

  it('provides a display label for the built app', () => {
    expect(formatVersion()).toMatch(/^v\d+\.\d+\.\d+ · \S+$/);
  });
});
