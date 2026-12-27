import { describe, expect, it } from 'vitest';
import {
  MINIMAP_CSS_SIZE,
  MINIMAP_LEGACY_VIEW_SCALE,
  MINIMAP_VIEW_SCALE,
  heatFill,
  minimapWorldSpan,
  placeMinimapLabels,
  roadStrokeWidth,
} from '../src/client/minimap.ts';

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

  it('zooms the HUD minimap about 2–2.5× closer than the old overview', () => {
    const zoom = MINIMAP_VIEW_SCALE / MINIMAP_LEGACY_VIEW_SCALE;
    expect(zoom).toBeGreaterThanOrEqual(2);
    expect(zoom).toBeLessThanOrEqual(2.5);
    expect(minimapWorldSpan(MINIMAP_CSS_SIZE)).toBeLessThan(2500);
    expect(minimapWorldSpan(MINIMAP_CSS_SIZE)).toBeGreaterThan(1600);
  });

  it('keeps HUD roads thick enough to stay solid instead of speckled', () => {
    expect(roadStrokeWidth(4, MINIMAP_VIEW_SCALE)).toBeGreaterThanOrEqual(2.4);
    expect(roadStrokeWidth(40, MINIMAP_VIEW_SCALE)).toBeGreaterThan(roadStrokeWidth(4, MINIMAP_VIEW_SCALE));
  });
});
