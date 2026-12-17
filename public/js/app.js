const $ = (id) => document.getElementById(id);
const DOMAIN = document.body.dataset.domain, HOURS = Number(document.body.dataset.hours), TITLE = document.title;
const keep = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v); } e.append(...kids.filter(Boolean)); return e; };
const clean = (s) => s.trim().toLowerCase().split('@')[0].split('+')[0];

let name = '', mails = [], current = null, seen = new Set(), turn = 0, unread = 0, socket = null;

async function call(path, method = 'GET') {
  let r; try { r = await fetch(`/api${path}`, { method, headers: method === 'DELETE' ? { 'X-Dabba': '1' } : {} }); } catch { throw new Error('You seem to be offline. Check your connection.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.hint || (r.status === 429 ? 'Too many requests. Wait a minute, then try again.' : r.status === 404 ? 'This mail is gone. It was deleted or it expired.' : 'The server has a problem right now. Try again in a minute.')), { status: r.status });
  return d;
}
const hint = (text, bad = false) => { $('hint').textContent = text; $('hint').classList.toggle('bad', bad); };
async function copy(text, button, done) {
  try { await navigator.clipboard.writeText(text); }
  catch { const t = el('textarea', { readonly: '' }); t.value = text; document.body.append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); if (!ok) { hint('Could not copy. Select the text and copy it yourself.', true); return; } }
  const was = button.dataset.label ||= button.textContent; button.textContent = done; clearTimeout(button.timer); button.timer = setTimeout(() => { button.textContent = was; }, 1600);
}
const when = (at) => { const s = Math.max(0, (Date.now() - at) / 1000); return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)} min` : s < 172800 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86400)} days`; };
const size = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`);

function fit() { const i = $('name'); if (!CSS.supports('field-sizing', 'content')) i.style.width = `${Math.max(4, i.value.length + 1)}ch`; }
function title() { document.title = unread ? `(${unread}) ${TITLE}` : TITLE; }

const tint = (s) => { let n = 0; for (const c of s) n = (n * 31 + c.codePointAt(0)) % 6; return `t${n}`; };
function drawList() {
  const any = mails.length > 0, q = $('find').value.trim().toLowerCase();
  $('desk').classList.toggle('empty', !any); $('empty').hidden = any; $('clear').hidden = !any; $('find').hidden = mails.length < 2 && !q;
  $('count').hidden = !any; $('count').textContent = mails.length;
  const shown = q ? mails.filter((m) => `${m.from.name} ${m.from.address} ${m.subject} ${m.preview} ${m.code || ''}`.toLowerCase().includes(q)) : mails;
  $('nofind').hidden = !any || shown.length > 0;
  $('mails').replaceChildren(...shown.map((m) => {
    const who = m.from.name || m.from.address;
    const b = el('button', { class: `mail${seen.has(m.id) ? '' : ' new'}`, type: 'button', 'aria-current': String(current?.id === m.id) },
      el('span', { class: `face ${tint(m.from.address)}`, 'aria-hidden': 'true', text: [...who.replace(/[^\p{L}\p{N}]/gu, '') || '?'][0].toUpperCase() }), el('span', { class: 'who', text: who }), el('span', { class: 'when', text: when(m.at) }), el('span', { class: 'sub', text: m.subject }), m.sender === 'fake' ? el('span', { class: 'fake-tag', text: 'Possible fake sender' }) : null,
      m.code ? el('span', { class: 'code', text: m.code }) : el('span', { class: 'pre', text: m.preview }));
    b.addEventListener('click', () => read(m.id)); return el('li', {}, b);
  }));
}
/** Plain text with clickable http links. Built from text nodes, so mail content can never become HTML. */
function linked(text) {
  const box = el('div', { class: 'body' }); let at = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"']+/g)) {
    const url = m[0].replace(/[).,;:!?\]]+$/, ''); box.append(text.slice(at, m.index));
    let ok = false; try { ok = /^https?:$/.test(new URL(url).protocol); } catch { /* not a real link */ }
    box.append(ok ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer nofollow', text: url }) : url); at = m.index + url.length;
  }
  box.append(text.slice(at)); return box;
}
/** Splits a reply into the new text and the old conversation that mail apps add below it. */
function splitReply(text) {
  const t = text.replace(/\r\n/g, '\n');
  const starts = [/(?:^|\n)[^\S\n]*On [^\n]{6,200}(?:\n[^\n]{0,160})?\bwrote:[^\S\n]*\n(?=\s*(?:>|$))/, /(?:^|\n)-{2,} ?Original Message ?-{2,}/i, /(?:^|\n)>[^\n]*(?:\n(?:>[^\n]*|[^\S\n]*))*$/]
    .map((x) => t.search(x)).filter((i) => i >= 0);
  const at = starts.length ? Math.min(...starts) : -1, fresh = at < 0 ? t : t.slice(0, at);
  return fresh.trim() && at >= 0 ? [fresh.trimEnd(), t.slice(at).trim()] : [text, ''];
}
function textView(text) {
  const [fresh, old] = splitReply(text); if (!old) return linked(text);
  return el('div', {}, linked(fresh), el('details', { class: 'older' }, el('summary', { text: 'Show earlier messages' }), linked(old)));
}
/** Says whether the mail really came from the domain it shows. Mails saved before this feature have no result. */
const TRUST = {
  verified: (d) => ['Sender verified', `This mail really came from ${d}. That does not prove the sender is honest.`],
  unverified: (d) => ['Sender not verified', `There is no proof that ${d || 'this sender'} sent this mail. Be careful with its links.`],
  fake: (d) => ['Possible fake sender', `This mail says it is from ${d}, but that domain's own rules say not to trust it. Do not open its links.`],
  unknown: (d) => ['Sender not checked', `We could not finish checking ${d || 'this sender'}. Be careful with its links.`]
};
function trustBox(s) {
  if (!s || !Object.hasOwn(TRUST, s.status)) return null;
  const [head, why] = TRUST[s.status](s.domain);
  return el('div', { class: `trust ${s.status}`, role: 'note' }, el('b', { text: head }), el('span', { text: why }), el('small', { text: `SPF ${s.spf}, DKIM ${s.dkim}, DMARC ${s.dmarc}` }));
}
const view = { phone: matchMedia('(max-width: 800px)').matches, dark: false };       // kept while you go from mail to mail
/** Two buttons of which one is on. */
function choice(label, options, on, pick) {
  const bs = options.map((t, i) => { const b = el('button', { type: 'button', 'aria-pressed': String(i === on), text: t }); b.addEventListener('click', () => { bs.forEach((x) => x.setAttribute('aria-pressed', String(x === b))); pick(i); }); return b; });
  return el('div', { class: 'choice', role: 'group', 'aria-label': label }, ...bs);
}
function designChecks(d) {
  if (!d) return null;
  const big = d.bytes > 102 * 1024, near = !big && d.bytes > 90 * 1024, s = size(d.bytes);
  const rows = [
    [!big && !near, big ? `HTML is ${s}. Gmail cuts off mails above about 102 KB.` : near ? `HTML is ${s}, close to the 102 KB where Gmail cuts mails off.` : `HTML is ${s}, below the 102 KB where Gmail cuts mails off.`],
    d.images ? [!d.imagesWithoutAlt, d.imagesWithoutAlt ? `${d.imagesWithoutAlt} of ${d.images} ${d.images === 1 ? 'image has' : 'images have'} no alt text.` : d.images === 1 ? 'The image has alt text.' : `All ${d.images} images have alt text.`] : null,
    [d.hasText, d.hasText ? 'Has a plain text version.' : 'No plain text version. Some mail apps and spam filters expect one.']
  ].filter(Boolean);
  return el('ul', { class: 'checklist', 'aria-label': 'Design checks' }, ...rows.map(([ok, t]) => el('li', { class: ok ? 'pass' : 'warn' }, el('b', { text: ok ? 'OK' : 'Check' }), t)));
}
function designView(m) {
  const src = () => `/api/inbox/${name}/${m.id}/html${view.dark ? '?bg=dark' : ''}`;
  const frame = el('iframe', { title: 'Original mail', sandbox: 'allow-popups allow-popups-to-escape-sandbox', referrerpolicy: 'no-referrer', src: src() }), hold = el('div', { class: `preview${view.phone ? ' phone' : ''}` }, frame);
  return el('div', {}, el('div', { class: 'choices' },
    choice('Width', ['Desktop', 'Phone'], Number(view.phone), (i) => { view.phone = i === 1; hold.classList.toggle('phone', view.phone); }),
    choice('Background', ['Light', 'Dark'], Number(view.dark), (i) => { view.dark = i === 1; frame.src = src(); })), designChecks(m.design), hold,
  el('p', { class: 'note', text: 'Images are hidden, because loading them tells the sender you opened the mail. Forms and scripts are removed. This is your browser\'s view, so Gmail and Outlook can look different. Check where a link goes before you open it.' }));
}
function sourceView(m) {
  const code = el('code', { text: 'Loading the HTML' }), c = el('button', { class: 'btn small', type: 'button', text: 'Copy HTML' }), info = el('span', { class: 'note' }); c.disabled = true;
  call(`/inbox/${name}/${m.id}/source`).then((d) => {
    info.textContent = d.cut ? `${size(d.bytes)} in total. Only the first part is shown.` : size(d.bytes); c.disabled = false; c.addEventListener('click', () => copy(d.html, c, 'Copied'));
    if (d.html.length > 60_000) { code.textContent = d.html; return; }                     // colouring a huge mail would be slow
    code.textContent = ''; let at = 0;
    for (const t of d.html.matchAll(/<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>/g)) { code.append(d.html.slice(at, t.index), el('span', { class: t[0].startsWith('<!--') ? 'cm' : 'tg', text: t[0] })); at = t.index + t[0].length; }
    code.append(d.html.slice(at));
  }).catch((e) => { code.textContent = e.message; });
  return el('div', {}, el('div', { class: 'choices' }, c, info), el('pre', { class: 'source', tabindex: '0' }, code));
}
function drawMail(m) {
  const r = $('reader'), pane = el('div'), tabs = el('div', { class: 'tabs', role: 'tablist' });
  const back = el('button', { class: 'link back', type: 'button', text: 'Back to inbox' }); back.addEventListener('click', closeMail);
  const show = {
    Text: () => m.text.trim() ? textView(m.text) : el('p', { class: 'note', text: 'This mail has no text.' }),
    Original: () => designView(m),
    HTML: () => sourceView(m),
    Links: () => el('ul', { class: 'links' }, ...m.links.map((u) => { const c = el('button', { class: 'btn small', type: 'button', text: 'Copy' }); c.addEventListener('click', () => copy(u, c, 'Copied')); return el('li', {}, el('a', { href: u, target: '_blank', rel: 'noopener noreferrer nofollow', text: u }), c); })),
    Headers: () => el('div', { class: 'body raw', text: m.headers || 'No headers.' })
  };
  const buttons = Object.keys(show).filter((k) => (k !== 'Original' || m.hasHtml) && (k !== 'HTML' || m.hasSource) && (k !== 'Links' || m.links.length)).map((k) => {
    const b = el('button', { type: 'button', role: 'tab', 'aria-selected': 'false', text: k === 'Links' ? `Links (${m.links.length})` : k });
    b.addEventListener('click', () => { buttons.forEach((x) => x.setAttribute('aria-selected', String(x === b))); pane.replaceChildren(show[k]()); }); return b;
  });
  const del = el('button', { class: 'link', type: 'button', text: 'Delete' });
  del.addEventListener('click', async () => { del.disabled = true; try { await call(`/inbox/${name}/${m.id}`, 'DELETE'); } catch (e) { if (e.status !== 404) { hint(e.message, true); del.disabled = false; return; } } mails = mails.filter((x) => x.id !== m.id); closeMail(); });
  tabs.append(...buttons, del);
  let otp = null;
  if (m.code) { const c = el('button', { class: 'btn', type: 'button', text: 'Copy code' }); c.addEventListener('click', () => copy(m.code, c, 'Copied')); otp = el('div', { class: 'otp' }, el('span', { text: 'Your code' }), el('b', { text: m.code }), c); }
  const left = Math.max(0, m.expiresAt - Date.now()), hrs = Math.ceil(left / 3_600_000), rest = hrs >= 48 ? `${Math.round(hrs / 24)} days` : `${hrs} ${hrs === 1 ? 'hour' : 'hours'}`;
  r.replaceChildren(back, el('h2', { text: m.subject }), el('p', { class: 'meta' }, el('span', { class: `face ${tint(m.from.address)}`, 'aria-hidden': 'true', text: [...(m.from.name || m.from.address).replace(/[^\p{L}\p{N}]/gu, '') || '?'][0].toUpperCase() }), el('b', { text: m.from.name || m.from.address }), m.from.name ? ` ${m.from.address}` : ''),
    el('p', { class: 'meta', text: `${new Date(m.at).toLocaleString()}. Deletes itself in ${rest}.` }), ...[trustBox(m.sender), otp].filter(Boolean), tabs, pane,
    ...(m.files.length ? [el('ul', { class: 'files' }, ...m.files.map((f) => el('li', {}, el('b', { text: f.name }), ` ${size(f.size)}`)), el('li', { class: 'note', text: 'Files are never saved here, because anyone could send a virus. Use your real inbox if you need them.' }))] : []));
  buttons[0].click();
}
function closeMail() { current = null; $('desk').classList.remove('reading'); $('reader').replaceChildren(el('div', { class: 'none' }, el('img', { class: 'day', src: '/img/waiting.svg', alt: '', width: '220', height: '150' }), el('img', { class: 'night', loading: 'lazy', src: '/img/waiting-dark.svg', alt: '', width: '220', height: '150' }), el('p', { text: 'Pick a mail to read it.' }))); drawList(); }
async function read(id) {
  const me = ++turn;
  try { const m = await call(`/inbox/${name}/${id}`); if (me !== turn) return; current = m; seen.add(id); drawMail(m); $('desk').classList.add('reading'); drawList(); if (matchMedia('(max-width: 800px)').matches) $('reader').scrollIntoView({ block: 'start' }); hint(''); }
  catch (e) { if (me !== turn) return; hint(e.message, true); if (e.status === 404) load(); }
}
async function load() {
  const mine = name;
  try { const d = await call(`/inbox/${mine}`); if (mine !== name) return; const gone = current && !d.mails.some((m) => m.id === current.id); mails = d.mails; if (gone) closeMail(); else drawList(); return true; }
  catch (e) { if (mine === name) hint(e.message, true); return false; }
}
async function open(next, push = true) {
  const n = clean(next);
  if (!/^[a-z0-9](?:[a-z0-9]|[._-](?=[a-z0-9])){2,39}$/.test(n)) { hint('Use 3 to 40 letters, numbers, dots or dashes.', true); $('name').value = name; fit(); return; }
  if (n === name) { $('name').value = n; fit(); load(); return; }
  const before = name; name = n; turn++; mails = []; $('find').value = ''; seen = new Set(); unread = 0; title(); $('name').value = n; fit(); hint(''); closeMail();
  const ok = await load(); if (name !== n) return;
  if (!ok && $('hint').textContent.includes('not available') && before) { const why = $('hint').textContent; await open(before, false); hint(why, true); return; }
  keep.set('dabba-last', n); remember(n); socket?.emit('watch', n);
  if (push && location.pathname !== `/i/${n}`) history.pushState(null, '', `/i/${n}`);
}
/** The last few addresses, kept only in this browser. */
function remember(n) {
  let l = []; try { l = JSON.parse(keep.get('dabba-recent')) || []; } catch { /* start again */ }
  l = [n, ...(Array.isArray(l) ? l : []).filter((x) => typeof x === 'string' && x !== n)].slice(0, 5); keep.set('dabba-recent', JSON.stringify(l));
  const old = l.slice(1), box = $('recent'); box.hidden = !old.length;
  box.replaceChildren(el('span', { text: 'Recent' }), ...old.map((x) => { const b = el('button', { type: 'button', class: 'chip', text: x }); b.addEventListener('click', () => open(x)); return b; }));
}
let sound = keep.get('dabba-sound') === '1', ac = null;
const wake = () => { try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); ac.resume().catch(() => {}); } catch { ac = null; } };
function ding() {
  if (!sound) return; wake(); if (!ac || ac.state !== 'running') return;
  [660, 880].forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * .13; o.frequency.value = f; g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.0001, t + .3); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + .3); });
}
const soundText = () => { $('sound').textContent = sound ? 'Sound is on' : 'Sound is off'; $('sound').setAttribute('aria-pressed', String(sound)); };
async function fresh() { try { await open((await call('/random')).name); } catch (e) { hint(e.message, true); } }

$('addr').addEventListener('submit', (e) => { e.preventDefault(); $('name').blur(); });
$('name').addEventListener('input', fit);
// "Choose your own name" puts the cursor in the address. While you type, the same button saves it.
const HELP = 'Type any name, like rahul-test, then press Enter.', OWN = $('own').textContent;
$('name').addEventListener('focus', () => { $('own').textContent = 'Use this name'; hint(HELP); });
$('name').addEventListener('blur', () => { $('own').textContent = OWN; if ($('hint').textContent === HELP) hint(''); });
$('own').addEventListener('pointerdown', (e) => e.preventDefault());      // keeps the cursor in the box until the click
$('own').addEventListener('mousedown', (e) => e.preventDefault());
$('own').addEventListener('click', () => { const i = $('name'); if (document.activeElement === i) i.blur(); else { i.focus(); i.select(); } });
$('name').addEventListener('change', () => open($('name').value));
$('copy').addEventListener('click', async () => { if (clean($('name').value) !== name) await open($('name').value); if (name) copy(`${name}@${DOMAIN}`, $('copy'), 'Copied'); });
$('fresh').addEventListener('click', fresh);
$('find').addEventListener('input', drawList);
$('share').addEventListener('click', () => name && copy(`${location.origin}/i/${name}`, $('share'), 'Link copied'));
$('save').addEventListener('click', () => {
  const b = $('save'); let l = []; try { l = JSON.parse(keep.get('dabba-boxes')) || []; } catch { /* start again */ } if (!Array.isArray(l)) l = [];
  const has = l.some((x) => x?.n === name); if (!has && l.length < 10 && name) keep.set('dabba-boxes', JSON.stringify([...l, { n: name, label: '' }]));
  b.textContent = has ? 'Already in My inboxes' : l.length >= 10 ? 'My inboxes is full' : 'Added to My inboxes'; setTimeout(() => { b.textContent = 'Add to My inboxes'; }, 1800);
});
$('refresh').addEventListener('click', async () => { const b = $('refresh'); b.disabled = true; b.textContent = (await load()) ? 'Up to date' : 'Refresh'; b.disabled = false; setTimeout(() => { b.textContent = 'Refresh'; }, 1400); });
soundText(); $('sound').addEventListener('click', () => { sound = !sound; keep.set('dabba-sound', sound ? '1' : '0'); soundText(); ding(); });
window.addEventListener('pointerdown', () => sound && wake(), { once: true });
$('clear').addEventListener('click', async () => {
  const b = $('clear'); if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Tap again to delete all'; setTimeout(() => { b.classList.remove('sure'); b.textContent = 'Delete all'; }, 3000); return; }
  try { await call(`/inbox/${name}`, 'DELETE'); mails = []; closeMail(); } catch (e) { hint(e.message, true); }
});
window.addEventListener('popstate', () => { const p = location.pathname.match(/^\/i\/([^/]+)$/); if (p) open(decodeURIComponent(p[1]), false); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { unread = 0; title(); if (name) load(); } });
setInterval(() => { if (!document.hidden && mails.length) { mails = mails.filter((m) => Date.now() - m.at < HOURS * 3_600_000); drawList(); } }, 60_000);

function connect() {
  if (typeof io !== 'function') { $('live').textContent = 'Checks every 10 seconds'; setInterval(() => !document.hidden && name && load(), 10_000); return; }
  socket = io({ transports: ['websocket', 'polling'] });
  socket.on('connect', () => { $('live').textContent = 'Live'; $('live').classList.add('on'); if (name) { socket.emit('watch', name); load(); } });
  const off = () => { $('live').textContent = 'Reconnecting'; $('live').classList.remove('on'); };
  socket.on('disconnect', off); socket.on('connect_error', off);
  socket.on('mail', (m) => { if (mails.some((x) => x.id === m.id)) return; mails.unshift(m); ding(); if (document.hidden) { unread++; title(); } drawList(); });
  socket.on('changed', load);
}
window.addEventListener('DOMContentLoaded', connect);
if (document.readyState !== 'loading') { window.removeEventListener('DOMContentLoaded', connect); connect(); }
const asked = location.pathname.match(/^\/i\/([^/]+)$/), last = keep.get('dabba-last'); let start = ''; try { start = asked ? decodeURIComponent(asked[1]) : last || ''; } catch { /* broken link */ }
(start ? open(start, false).then(() => { if (!name) fresh(); }) : fresh());
