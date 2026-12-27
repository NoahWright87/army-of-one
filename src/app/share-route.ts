export const SHARE_HASH = 'replay';

export function packedFromHash(hash: string): string | null {
  const m = new RegExp(`^#${SHARE_HASH}=([A-Za-z0-9_-]+)$`).exec(hash);
  return m ? m[1]! : null;
}
