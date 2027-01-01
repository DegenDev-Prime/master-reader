import { describe, expect, it } from 'vitest';

import { readerPalettes, annotationColor } from './reader';

describe('reader palettes', () => {
  const referenceKeys = Object.keys(readerPalettes.light).sort();

  it('exposes the same semantic keys in every reader theme', () => {
    for (const [name, palette] of Object.entries(readerPalettes)) {
      expect(Object.keys(palette).sort(), `${name} palette keys`).toEqual(referenceKeys);
    }
  });

  it('e-ink theme is high-contrast greyscale', () => {
    expect(readerPalettes.eink.background).toBe('#FFFFFF');
    expect(readerPalettes.eink.text).toBe('#000000');
    expect(readerPalettes.eink.link).toBe('#000000');
  });
});

describe('annotationColor', () => {
  it('dims highlights on dark themes and keeps them brighter on light themes', () => {
    const dark = annotationColor('yellow', true);
    const light = annotationColor('yellow', false);
    expect(dark).toMatch(/rgba\(255, 224, 102, 0\.28\)/);
    expect(light).toMatch(/rgba\(255, 224, 102, 0\.55\)/);
  });

  it('returns a colour for every annotation colour', () => {
    for (const color of ['yellow', 'pink', 'blue', 'green'] as const) {
      expect(annotationColor(color, false)).toMatch(/^rgba\(/);
    }
  });
});
