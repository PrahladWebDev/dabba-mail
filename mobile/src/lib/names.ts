const OK = /^[a-z0-9](?:[a-z0-9]|[._-](?=[a-z0-9])){2,39}$/;
export const NAME_HELP = 'Use 3 to 40 letters, numbers, dots or dashes.';

/** Turns what someone typed into an inbox name, or null. "Rahul+shop@x.com" and "rahul" are the same inbox. */
export function cleanName(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 100) return null;
  const n = input.trim().toLowerCase().split('@')[0].split('+')[0];
  return OK.test(n) ? n : null;
}
