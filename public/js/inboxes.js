import { $, el, keep, cleanName, copy } from './ui.js';
const DOMAIN = document.body.dataset.domain, MAX = 10;
let boxes = [], socket = null;                       // [{ n: name, label, mails, error }]
try { boxes = (JSON.parse(keep.get('dabba-boxes')) || []).filter((b) => cleanName(b?.n) === b?.n).slice(0, MAX).map((b) => ({ n: b.n, label: String(b.label || '').slice(0, 30), mails: null })); } catch { /* start empty */ }

const save = () => keep.set('dabba-boxes', JSON.stringify(boxes.map(({ n, label }) => ({ n, label }))));
const say = (t, bad = false) => { $('say').textContent = t; $('say').classList.toggle('bad', bad); };
const watch = () => socket?.emit('watch', boxes.map((b) => b.n));
async function get(path) {
  let r; try { r = await fetch(`/api${path}`); } catch { throw new Error('You seem to be offline.'); }
  const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.hint || (r.status === 429 ? 'Too many requests. Wait a minute, then refresh.' : 'Could not load this inbox.')), { status: r.status }); return d;
}
async function load(b) { try { b.mails = (await get(`/inbox/${b.n}`)).mails; b.error = ''; } catch (e) { b.error = e.message; b.gone = e.status === 403; } draw(b); }

function body(b) {
  if (b.error) return el('p', { class: 'wait bad', text: b.error });
  if (!b.mails) return el('p', { class: 'wait', text: 'Loading' });
  if (!b.mails.length) return el('p', { class: 'wait', text: 'Waiting for mail' });
  return el('ul', {}, ...b.mails.slice(0, 3).map((m) => {
    const c = m.code ? el('button', { type: 'button', class: 'code', text: m.code, 'aria-label': `Copy code ${m.code}` }) : null; c?.addEventListener('click', () => copy(m.code, c));
    return el('li', {}, el('div', {}, el('b', { text: m.from.name || m.from.address }), el('span', { text: m.subject })), c);
  }));
}
/** Redraws only the changing part of a card, so a label you are typing is never lost. */
function draw(b) { if (!b.card) return; b.count.textContent = b.mails?.length ?? 0; b.count.classList.toggle('zero', !b.mails?.length); b.slot.replaceChildren(body(b)); total(); }
function total() { const n = boxes.reduce((s, b) => s + (b.mails?.length || 0), 0); document.title = n ? `(${n}) My inboxes` : 'My inboxes'; }
function card(b) {
  const label = el('input', { class: 'tag', maxlength: '30', placeholder: 'Add a label', 'aria-label': `Label for ${b.n}` }); label.value = b.label;
  label.addEventListener('input', () => { b.label = label.value; save(); });
  const c = el('button', { class: 'btn small', type: 'button', text: 'Copy address' }), x = el('button', { class: 'link', type: 'button', text: 'Remove' });
  c.addEventListener('click', () => copy(`${b.n}@${DOMAIN}`, c));
  x.addEventListener('click', () => { boxes = boxes.filter((o) => o !== b); save(); watch(); b.card.remove(); show(); say(`${b.n} is off this list. Its mail is not deleted.`); });
  b.count = el('span', { class: 'count', text: '0' }); b.slot = el('div', { class: 'slot' });
  b.card = el('li', { class: 'box' }, el('div', { class: 'boxtop' }, label, b.count), el('p', { class: 'addr' }, el('b', { text: b.n }), `@${DOMAIN}`), b.slot, el('div', { class: 'boxacts' }, c, el('a', { class: 'link', href: `/i/${b.n}`, text: 'Open' }), x));
  draw(b); return b.card;
}
function show() { $('none').hidden = boxes.length > 0; $('rand').disabled = boxes.length >= MAX; total(); }
function add(n, label = '') {
  if (boxes.some((b) => b.n === n)) { say(`${n} is already here.`, true); return false; }
  if (boxes.length >= MAX) { say(`You can watch ${MAX} inboxes. Remove one first.`, true); return false; }
  const b = { n, label, mails: null }; boxes.push(b); $('grid').append(card(b)); save(); show(); watch();
  load(b).then(() => { if (b.gone) { boxes = boxes.filter((o) => o !== b); b.card.remove(); save(); show(); watch(); say(b.error, true); } });
  return true;
}
async function random(label) { try { return add((await get('/random')).name, label); } catch (e) { say(e.message, true); return false; } }

$('add').addEventListener('submit', (e) => { e.preventDefault(); const n = cleanName($('own').value); if (!n) { say('Use 3 to 40 letters, numbers, dots or dashes.', true); return; } if (add(n)) { say(''); $('own').value = ''; } });
$('rand').addEventListener('click', async () => { if (await random('')) say(''); });
$('trio').addEventListener('click', async () => { $('trio').disabled = true; for (const l of ['Admin', 'User', 'Guest']) await random(l); $('trio').disabled = false; });
$('grid').append(...boxes.map(card)); show(); boxes.forEach(load);
document.addEventListener('visibilitychange', () => { if (!document.hidden) boxes.forEach(load); });

function connect() {
  if (typeof io !== 'function') { $('live').textContent = 'Checks every 20 seconds'; setInterval(() => !document.hidden && boxes.forEach(load), 20_000); return; }
  socket = io({ transports: ['websocket', 'polling'] }); let before = false;
  socket.on('connect', () => { $('live').textContent = 'Live'; $('live').classList.add('on'); watch(); if (before) boxes.forEach(load); before = true; });
  const off = () => { $('live').textContent = 'Reconnecting'; $('live').classList.remove('on'); }; socket.on('disconnect', off); socket.on('connect_error', off);
  socket.on('mail', (m, n) => { const b = boxes.find((o) => o.n === n); if (!b) return; if (!b.mails) { load(b); return; } if (b.mails.some((o) => o.id === m.id)) return; b.mails.unshift(m); draw(b); b.card.classList.remove('fresh'); void b.card.offsetWidth; b.card.classList.add('fresh'); });
  socket.on('changed', (n) => { const b = boxes.find((o) => o.n === n); if (b) load(b); });
}
connect();
