export const when = (at: number): string => {
  const s = Math.max(0, (Date.now() - at) / 1000);
  return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)} min` : s < 172800 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86400)} days`;
};
export const size = (b: number): string => (b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`);
export const span = (hrs: number): string => (hrs >= 48 ? `${Math.round(hrs / 24)} days` : `${hrs} ${hrs === 1 ? 'hour' : 'hours'}`);
export const tintOf = (s: string): number => { let n = 0; for (const ch of s) n = (n * 31 + (ch.codePointAt(0) ?? 0)) % 6; return n; };
export const initialOf = (s: string): string => [...(s.replace(/[^\p{L}\p{N}]/gu, '') || '?')][0].toUpperCase();
