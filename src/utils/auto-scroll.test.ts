import { describe, expect, it } from 'vitest';

import {
  AUTO_SCROLL_DEFAULT_INTERVAL_MS,
  AUTO_SCROLL_MAX_INTERVAL_MS,
  AUTO_SCROLL_MIN_INTERVAL_MS,
  autoScrollIntervalForLevel,
} from './auto-scroll';

describe('autoScrollIntervalForLevel', () => {
  it('level 1 is the slowest interval', () => {
    expect(autoScrollIntervalForLevel(1)).toBe(AUTO_SCROLL_MAX_INTERVAL_MS);
  });

  it('level 10 is the fastest interval', () => {
    expect(autoScrollIntervalForLevel(10)).toBe(AUTO_SCROLL_MIN_INTERVAL_MS);
  });

  it('higher levels scroll more often', () => {
    const slow = autoScrollIntervalForLevel(2);
    const fast = autoScrollIntervalForLevel(8);
    expect(fast).toBeLessThan(slow);
  });

  it('clamps out-of-range levels into 1..10', () => {
    expect(autoScrollIntervalForLevel(0)).toBe(AUTO_SCROLL_MAX_INTERVAL_MS);
    expect(autoScrollIntervalForLevel(99)).toBe(AUTO_SCROLL_MIN_INTERVAL_MS);
  });

  it('rounds fractional levels', () => {
    expect(autoScrollIntervalForLevel(5.4)).toBe(autoScrollIntervalForLevel(5));
  });

  it('falls back to the default for non-numbers', () => {
    expect(autoScrollIntervalForLevel(Number.NaN)).toBe(AUTO_SCROLL_DEFAULT_INTERVAL_MS);
    expect(autoScrollIntervalForLevel(Infinity)).toBe(AUTO_SCROLL_DEFAULT_INTERVAL_MS);
  });

  it('returns the default for the default speed level', () => {
    expect(autoScrollIntervalForLevel(5)).toBe(AUTO_SCROLL_DEFAULT_INTERVAL_MS);
  });
});
