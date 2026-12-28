import { describe, expect, it } from 'vitest';
import {
  HEIGHT_GRID_RES,
  VERTICAL_RELIEF,
  decodeTerrarium,
  elevationToWorldY,
  interpolateHeightGrid,
  sampleChunkHeight,
  worldHeightAt,
} from '../src/shared/elevation.ts';
import type { HeightGrid, MapChunk } from '../src/shared/types.ts';

function gridFrom(fn: (ix: number, iz: number) => number, res = HEIGHT_GRID_RES): HeightGrid {
  const heights: number[] = [];
  for (let iz = 0; iz < res; iz++) {
    for (let ix = 0; ix < res; ix++) heights.push(fn(ix, iz));
  }
  return { res, heights };
}

describe('DEM elevation sampling and 1:1.5 vertical relief', () => {
  it('decodes Mapzen terrarium RGB into meters', () => {
    expect(decodeTerrarium(128, 0, 0)).toBeCloseTo(0, 5);
    expect(decodeTerrarium(128, 176, 0)).toBeCloseTo(176, 5);
    expect(decodeTerrarium(127, 255, 0)).toBeCloseTo(-1, 5);
  });

  it('converts real meters to world Y at realistic 1:1.5 vertical relief', () => {
    expect(VERTICAL_RELIEF).toBe(1.5);
    expect(elevationToWorldY(200, 176)).toBeCloseTo((200 - 176) * 1.5, 5);
    expect(elevationToWorldY(176, 176)).toBe(0);
  });

  it('bilinearly interpolates a chunk heightgrid', () => {
    const grid = gridFrom((ix, iz) => ix + iz * 10, 3);
    expect(interpolateHeightGrid(grid, 0, 0)).toBeCloseTo(0, 5);
    expect(interpolateHeightGrid(grid, 1, 0)).toBeCloseTo(2, 5);
    expect(interpolateHeightGrid(grid, 0.5, 0)).toBeCloseTo(1, 5);
    expect(interpolateHeightGrid(grid, 0.5, 0.5)).toBeCloseTo(11, 5);
  });

  it('samples world height from neighboring chunk grids', () => {
    const chunkSize = 1024;
    const low = gridFrom(() => 4);
    const high = gridFrom(() => 10);
    const chunks = new Map<string, MapChunk>([
      ['0_0', { cx: 0, cz: 0, roads: [], water: [], buildings: [], trees: [], chests: [], deerAnchors: [], heightgrid: low }],
      ['1_0', { cx: 1, cz: 0, roads: [], water: [], buildings: [], trees: [], chests: [], deerAnchors: [], heightgrid: high }],
    ]);
    expect(sampleChunkHeight(low, 10, 10, chunkSize)).toBeCloseTo(4, 5);
    expect(worldHeightAt(chunks, 20, 20, chunkSize)).toBeCloseTo(4, 5);
    expect(worldHeightAt(chunks, 1030, 20, chunkSize)).toBeCloseTo(10, 5);
  });
});
