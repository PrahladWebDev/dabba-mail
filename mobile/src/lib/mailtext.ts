// Helpers that read mail text. Ported from the website, so the app and the site agree.

export type Piece = { text: string; url?: string };

/** Plain text split into pieces, where some pieces are http(s) links. Mail content is never treated as markup. */
export function linkify(text: string): Piece[] {
  const out: Piece[] = []; let at = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"']+/g)) {
    const url = m[0].replace(/[).,;:!?\]]+$/, ''); const i = m.index ?? 0;
    if (i > at) out.push({ text: text.slice(at, i) });
    let ok = false; try { ok = /^https?:$/.test(new URL(url).protocol); } catch { /* not a real link */ }
    out.push(ok ? { text: url, url } : { text: url }); at = i + url.length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** Splits a reply into the new text and the old conversation that mail apps add below it. */
export function splitReply(text: string): [string, string] {
  const t = text.replace(/\r\n/g, '\n');
  const starts = [
    /(?:^|\n)[^\S\n]*On [^\n]{6,200}(?:\n[^\n]{0,160})?\bwrote:[^\S\n]*\n(?=\s*(?:>|$))/,
    /(?:^|\n)-{2,} ?Original Message ?-{2,}/i,
    /(?:^|\n)>[^\n]*(?:\n(?:>[^\n]*|[^\S\n]*))*$/
  ].map((x) => t.search(x)).filter((i) => i >= 0);
  const at = starts.length ? Math.min(...starts) : -1, fresh = at < 0 ? t : t.slice(0, at);
  return fresh.trim() && at >= 0 ? [fresh.trimEnd(), t.slice(at).trim()] : [text, ''];
}

/** The page shown for a mail's own design. No scripts, no images, no outside files: the policy below blocks them again. */
export function buildDoc(html: string, css: string, dark: boolean): string {
  // Dark-mode rules in the mail follow the switch in the app, not the phone's own setting.
  const rules = css.replace(/</g, '').replace(/\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/gi, (_m, k: string) => ((k.toLowerCase() === 'dark') === dark ? '(min-width:0px)' : '(max-width:0px)'));
  const body = html.replace(/\starget="_blank"/gi, '');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`
    + `<style>body{margin:16px;font:16px/1.5 system-ui,sans-serif;color:${dark ? '#e8eaed' : '#14284b'};background:${dark ? '#17181c' : '#fff'};overflow-wrap:anywhere}${dark ? 'a{color:#8ab4f8}' : ''}table{max-width:100%}</style>`
    + `${rules ? `<style>${rules}</style>` : ''}</head><body>${body}</body></html>`;
}
