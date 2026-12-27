const ADJECTIVES = [
  'Cowy',
  'Zoomy',
  'Moosy',
  'Hoofy',
  'Snacky',
  'Breezy',
  'Puddle',
  'Maple',
  'Noodle',
  'Pickle',
  'Waffle',
  'Biscuit',
  'Pebble',
  'Lantern',
  'Clover',
  'Acorn',
];

const NOUNS = [
  'Mooey',
  'Stop',
  'Mart',
  'Barn',
  'Hut',
  'Nook',
  'Depot',
  'Stand',
  'Shoppe',
  'Corner',
  'Pantry',
  'Counter',
  'Yard',
  'Booth',
  'Shack',
  'Market',
];

const REAL_BRAND_BLOCKLIST = [
  'piggly',
  'wiggly',
  'kwik',
  'walgreens',
  'cvs',
  'walmart',
  'target',
  'meijer',
  'mcdonald',
  'starbucks',
  'sendik',
  'aldi',
  'pick n',
  "pick 'n",
  'metro market',
];

export function playfulFakeName(realName: string, salt = 0): string {
  let h = salt >>> 0;
  for (let i = 0; i < realName.length; i++) h = (h * 33 + realName.charCodeAt(i)) >>> 0;
  const adj = ADJECTIVES[h % ADJECTIVES.length];
  const noun = NOUNS[Math.floor(h / ADJECTIVES.length) % NOUNS.length];
  return `${adj} ${noun}`;
}

export function resolveFakeName(realName: string | undefined, mapping: Record<string, string>): string {
  if (!realName) return '';
  if (mapping[realName]) return mapping[realName];
  const lower = realName.toLowerCase();
  for (const [k, v] of Object.entries(mapping)) {
    if (k.toLowerCase() === lower) return v;
  }
  return playfulFakeName(realName);
}

export function containsRealBusinessName(text: string, mapping: Record<string, string>): boolean {
  const lower = text.toLowerCase();
  for (const real of Object.keys(mapping)) {
    if (real && lower.includes(real.toLowerCase())) return true;
  }
  return REAL_BRAND_BLOCKLIST.some((b) => lower.includes(b));
}

export function assertSafeDisplayName(text: string, mapping: Record<string, string>): void {
  if (containsRealBusinessName(text, mapping)) {
    throw new Error(`Real business name leaked into display text: ${text}`);
  }
}
