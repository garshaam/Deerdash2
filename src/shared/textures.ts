export const TEXTURE_KINDS = [
  'grass',
  'asphalt',
  'parking',
  'water',
  'shore',
  'woods',
  'wall',
  'roof',
  'floor',
] as const;

export type TextureKind = (typeof TEXTURE_KINDS)[number];

export type TexturePixels = { size: number; pixels: Uint8ClampedArray };

const BASE: Record<TextureKind, [number, number, number]> = {
  grass: [92, 148, 68],
  asphalt: [58, 58, 62],
  parking: [78, 78, 82],
  water: [42, 108, 168],
  shore: [194, 176, 122],
  woods: [62, 92, 48],
  wall: [186, 170, 142],
  roof: [132, 62, 46],
  floor: [138, 114, 84],
};

function hash(x: number, y: number, seed: number): number {
  let n = Math.imul(x + seed * 17, 374761393) ^ Math.imul(y + seed * 31, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 0x100000000;
}

export function makeTexturePixels(kind: TextureKind, size = 16): TexturePixels {
  const pixels = new Uint8ClampedArray(size * size * 4);
  const [br, bg, bb] = BASE[kind];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = hash(x, y, kind.length + size);
      let r = br;
      let g = bg;
      let b = bb;
      if (kind === 'grass' || kind === 'woods') {
        const blade = n > 0.62 ? 18 : n < 0.22 ? -16 : 0;
        r += blade * 0.4;
        g += blade;
        b += blade * 0.25;
      } else if (kind === 'asphalt' || kind === 'parking') {
        const speck = (n - 0.5) * 28;
        r += speck;
        g += speck;
        b += speck;
        if (kind === 'parking' && (x === 2 || x === size - 3) && y % 4 < 2) {
          r = 210;
          g = 210;
          b = 200;
        }
      } else if (kind === 'water') {
        const wave = Math.sin((x + y) * 0.9) * 12 + n * 10;
        r += wave * 0.2;
        g += wave * 0.5;
        b += wave;
      } else if (kind === 'shore') {
        const grain = (n - 0.5) * 22;
        r += grain;
        g += grain * 0.8;
        b += grain * 0.4;
      } else if (kind === 'wall') {
        const brick = y % 4 === 0 || (x + (Math.floor(y / 4) % 2) * 4) % 8 === 0;
        if (brick) {
          r -= 28;
          g -= 24;
          b -= 20;
        } else {
          r += (n - 0.5) * 12;
        }
      } else if (kind === 'roof') {
        const shingle = y % 3 === 0;
        r += shingle ? -18 : (n - 0.5) * 10;
        g += shingle ? -10 : 0;
      } else if (kind === 'floor') {
        const plank = x % 4 === 0;
        r += plank ? -16 : (n - 0.5) * 10;
        g += plank ? -12 : 0;
      }
      const i = (y * size + x) * 4;
      pixels[i] = r;
      pixels[i + 1] = g;
      pixels[i + 2] = b;
      pixels[i + 3] = 255;
    }
  }
  return { size, pixels };
}
