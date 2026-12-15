import { simpleParser } from 'mailparser';
import sanitizeHtml from 'sanitize-html';

const cut = (s, n) => (typeof s === 'string' ? (s.length > n ? s.slice(0, n) : s) : '');
const line = (s, n) => cut(s, n).replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]+/g, ' ').trim();  // also drops text-direction tricks
const MAX_TEXT = 60_000, MAX_HTML = 250_000;

// Only harmless layout survives. No scripts, forms, images, frames, external styles or odd links.
const CLEAN = {
  allowedTags: ['p', 'br', 'div', 'span', 'a', 'b', 'strong', 'i', 'em', 'u', 's', 'small', 'sup', 'sub', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'hr',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'center', 'font'],
  allowedAttributes: {
    a: ['href', 'target', 'rel', 'style'], font: ['color', 'size'], table: ['width', 'align', 'cellpadding', 'cellspacing', 'border', 'bgcolor', 'style'],
    td: ['width', 'height', 'align', 'valign', 'colspan', 'rowspan', 'bgcolor', 'style'], th: ['width', 'align', 'valign', 'colspan', 'rowspan', 'bgcolor', 'style'],
    tr: ['align', 'valign', 'bgcolor', 'style'], '*': ['style', 'align', 'dir']
  },
  allowedStyles: { '*': Object.fromEntries(['color', 'background-color', 'font-size', 'font-weight', 'font-style', 'font-family', 'text-align', 'text-decoration', 'line-height', 'letter-spacing', 'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'border', 'border-top', 'border-bottom', 'border-radius', 'width', 'max-width', 'display'].map((k) => [k, [/^(?!.*(?:url|expression|image|attr|var)\s*\()[\w\s#%.,()'"+-]{1,120}$/i]])) },
  allowedSchemes: ['http', 'https', 'mailto'], allowedSchemesAppliedToAttributes: ['href'], allowProtocolRelative: false,
  nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'title', 'head'], nestingLimit: 60,
  transformTags: {
    a: (tag, at) => ({ tagName: 'a', attribs: { ...at, target: '_blank', rel: 'noopener noreferrer nofollow' } }),
    img: (tag, at) => ({ tagName: 'span', attribs: {}, text: at.alt ? `[${cut(at.alt, 80)}]` : '' })
  }
};
export const cleanHtml = (html) => sanitizeHtml(cut(html, MAX_HTML * 2), CLEAN).slice(0, MAX_HTML);

/** Finds the sign-in code in a mail: the number closest to a word like "code" or "OTP". */
export function findCode(subject, text) {
  const all = `${subject}\n${cut(text, 8000)}`.replace(/https?:\/\/\S+/g, ' ');
  const words = [...all.matchAll(/\b(?:otp|codes?|pin|passcode|verification|verify|one[- ]time|2fa|confirm(?:ation)?)\b/gi)].map((m) => m.index);
  if (!words.length) return null;
  let best = null, score = 140;
  const seen = (value, at, penalty) => {
    const d = Math.min(...words.map((w) => (at >= w ? at - w : (w - at) * 1.3))) + penalty;
    if (d < score) { score = d; best = value; }
  };
  for (const m of all.matchAll(/(?<![\w.,/#₹$€£+-])(\d{4,8}|\d{3}[ -]\d{3})(?![\w%/]|[.,-]\d)/g)) {
    const year = /^(19|20)\d\d$/.test(m[1]);
    if (year && /(?:copyright|\(c\)|©|since|\bin|[a-z]{3,9} \d{1,2},?)\s*$/i.test(all.slice(Math.max(0, m.index - 24), m.index))) continue;
    seen(m[1].replace(/\D/g, ''), m.index, year ? 110 : 0);
  }
  for (const m of all.matchAll(/(?<![\w-])(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{5,8}(?![\w-])/g)) seen(m[0], m.index, 15);
  return best;
}
export function findLinks(text, html) {
  const out = new Set();
  for (const m of cleanHtml(html || '').matchAll(/href="(https?:[^"]{1,2000})"/g)) out.add(m[1].replace(/&amp;/g, '&'));
  for (const m of cut(text, MAX_TEXT).matchAll(/https?:\/\/[^\s<>"']{4,2000}/g)) out.add(m[0].replace(/[).,;:!?\]]+$/, ''));
  return [...out].slice(0, 30);
}
export async function parseMail(raw) {
  const m = await simpleParser(raw, { skipTextToHtml: true, skipImageLinks: true, maxHtmlLengthToParse: 1_000_000 });
  const html = m.html ? cleanHtml(m.html) : '';
  const subject = line(m.subject, 300) || '(no subject)', from = m.from?.value?.[0];
  let text = cut(m.text || '', MAX_TEXT).replace(/\u0000/g, '');
  if (!text.trim() && html) text = cut(sanitizeHtml(html.replace(/<(br|\/p|\/div|\/tr|\/h\d|\/li)\b[^>]*>/gi, '\n'), { allowedTags: [], allowedAttributes: {} }).replace(/\n\s*\n+/g, '\n\n').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim(), MAX_TEXT);
  return {
    subject, text, html,
    from: { name: line(from?.name, 120), address: line(from?.address, 200) || 'unknown sender' },
    code: findCode(subject, text), links: findLinks(text, m.html || ''),
    files: (m.attachments || []).slice(0, 30).map((a) => ({ name: line(a.filename, 150) || 'unnamed', type: line(a.contentType, 80), size: a.size || 0 })),
    headers: cut((m.headerLines || []).map((h) => h.line).join('\n'), 15_000)
  };
}
