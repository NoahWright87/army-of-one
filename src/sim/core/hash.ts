/**
 * Stable hash of plain data (objects, arrays, numbers, strings, booleans, null).
 * Object keys are visited in sorted order, so insertion order never matters.
 * Used by determinism tests and the debug overlay; not cryptographic.
 */
export function hashState(value: unknown): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const feed = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193);
      h2 = Math.imul(h2 ^ c, 0x5bd1e995);
    }
  };
  const visit = (v: unknown): void => {
    if (v === null || v === undefined) return feed('n');
    switch (typeof v) {
      case 'number':
        // Object.is distinguishes -0; normalize so -0 and 0 hash the same.
        return feed(`#${v === 0 ? 0 : v}`);
      case 'string':
        return feed(`"${v}`);
      case 'boolean':
        return feed(v ? 't' : 'f');
      case 'object': {
        // Arrays and typed arrays (the AI's heat maps) alike.
        if (Array.isArray(v) || ArrayBuffer.isView(v)) {
          feed('[');
          const a = v as unknown as ArrayLike<number>;
          for (let i = 0; i < a.length; i++) visit(a[i]);
          return feed(']');
        }
        feed('{');
        for (const key of Object.keys(v as object).sort()) {
          feed(key);
          visit((v as Record<string, unknown>)[key]);
        }
        return feed('}');
      }
      default:
        throw new Error(`hashState: unsupported type ${typeof v}`);
    }
  };
  visit(value);
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/**
 * (07-c) Deterministic uniform number in [0, 1) from a string key (FNV-1a + a murmur-style
 * finalizer). Used for per-shot outcome rolls that must be the same in every replay of the same
 * shot, independent of anything else that happened ([D32]).
 */
export function hash01(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 0x100000000;
}
