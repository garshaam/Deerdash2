import { describe, expect, it } from 'vitest';
import { heatFill, placeMinimapLabels } from '../src/client/minimap.ts';

describe('minimap labels and heat', () => {
  it('keeps nearby fake-name labels from stacking on the same pixels', () => {
    const placed = placeMinimapLabels(
      [
        { name: 'Cowy Mooey', x: 100, y: 100, priority: 2 },
        { name: 'Cowy Booth', x: 108, y: 104, priority: 1 },
        { name: 'Pebble Pantry', x: 112, y: 98, priority: 1 },
        { name: 'Noodle Booth', x: 180, y: 40, priority: 1 },
      ],
      28,
    );
    expect(placed.map((l) => l.name)).toEqual(['Cowy Mooey', 'Noodle Booth']);
  });

  it('paints deer heat as a readable red overlay', () => {
    const fill = heatFill(8);
    expect(fill).toMatch(/^rgba\(255, 36, 28,/);
    const alpha = Number(fill.slice(fill.lastIndexOf(',') + 1, -1));
    expect(alpha).toBeGreaterThan(0.35);
  });
});
