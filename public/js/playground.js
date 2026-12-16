import { $, el, keep, cleanName, copy } from './ui.js';
// The page can only call the requests in this list, always on this site. It never takes a URL from the user.
const NAME = { key: 'name', label: 'Inbox name' }, ID = { key: 'id', label: 'Mail id', hint: 'List the mails first, and the newest id is filled in here.' };
const REQUESTS = [
  { t: 'Make a random address', m: 'GET', p: () => '/api/random', f: [], d: 'Returns an address that is hard to guess. It is filled in for the next request.' },
  { t: 'List the mails in an inbox', m: 'GET', p: (v) => `/api/inbox/${v.name}`, f: [NAME], d: 'Newest first, with a short preview and any code that was found.' },
  { t: 'Wait for a mail', m: 'GET', p: (v) => `/api/inbox/${v.name}/wait?timeout=${v.timeout}${v.after ? `&after=${v.after}` : ''}`, f: [NAME, { key: 'timeout', label: 'Wait up to (seconds)', type: 'number', min: 1, max: 55 }, { key: 'after', label: 'After this mail id', optional: true }], d: 'Answers at once if a mail is there. Otherwise it waits, and returns 408 if nothing comes.' },
  { t: 'Read one mail', m: 'GET', p: (v) => `/api/inbox/${v.name}/${v.id}`, f: [NAME, ID], d: 'The full text, links, headers, sender check and design facts.' },
  { t: 'Get the HTML of a mail', m: 'GET', p: (v) => `/api/inbox/${v.name}/${v.id}/source`, f: [NAME, ID], d: 'The HTML as it was sent. Returns 404 if the mail has none.' },
  { t: 'Delete one mail', m: 'DELETE', p: (v) => `/api/inbox/${v.name}/${v.id}`, f: [NAME, ID], d: 'Needs the X-Dabba header, which is added for you.' },
  { t: 'Empty an inbox', m: 'DELETE', p: (v) => `/api/inbox/${v.name}`, f: [NAME], d: 'Deletes every mail in it. This cannot be undone.' }
];
const ORIGIN = document.querySelector('meta[property="og:url"]').content.replace(/\/playground$/, '');
const vals = { name: cleanName(keep.get('dabba-last') || '') || 'my-test-inbox', id: '', after: '', timeout: '30' };
let req = REQUESTS[0], running = null, sure = false, answer = '';

const check = (f) => {
  const v = vals[f.key].trim();
  if (!v) return f.optional ? '' : `Fill in: ${f.label}`;
  if (f.key === 'name') return cleanName(v) ? '' : 'Use 3 to 40 letters, numbers, dots or dashes.';
  if (f.key === 'timeout') return /^\d{1,2}$/.test(v) && v >= 1 && v <= 55 ? '' : 'Use a number from 1 to 55.';
  return /^[\w-]{12}$/.test(v) ? '' : 'A mail id has 12 letters, numbers, dashes or underscores.';
};
const path = () => req.p(Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, encodeURIComponent((k === 'name' && cleanName(v)) || v.trim())])));
function curl() { $('curl').textContent = `curl ${req.m === 'DELETE' ? '-X DELETE -H "X-Dabba: 1" ' : ''}"${ORIGIN}${path()}"`; }
function calm() { sure = false; $('send').textContent = 'Send request'; }
function draw() {
  calm(); $('about').textContent = req.d;
  $('fields').replaceChildren(...req.f.map((f) => {
    const i = el('input', { id: `f-${f.key}`, type: f.type || 'text', spellcheck: 'false', autocapitalize: 'none', maxlength: '60', ...(f.min ? { min: f.min, max: f.max } : {}) }), err = el('small', { class: 'err', id: `e-${f.key}`, role: 'alert' });
    i.value = vals[f.key]; i.setAttribute('aria-describedby', `e-${f.key}`); i.addEventListener('input', () => { vals[f.key] = i.value; err.textContent = ''; calm(); curl(); });
    return el('div', { class: 'field' }, el('label', { for: `f-${f.key}`, text: f.optional ? `${f.label} (optional)` : f.label }), i, f.hint ? el('small', { text: f.hint }) : null, err);
  })); curl();
}
$('what').append(...REQUESTS.map((r, i) => el('option', { value: i, text: r.t }))); $('what').addEventListener('change', () => { req = REQUESTS[$('what').value]; draw(); });
$('copycurl').addEventListener('click', () => copy($('curl').textContent, $('copycurl'))); $('copyout').addEventListener('click', () => copy(answer, $('copyout')));
$('stop').addEventListener('click', () => running?.abort());

const status = (text, kind) => { $('status').textContent = text; $('status').className = kind; };
$('form').addEventListener('submit', async (e) => {
  e.preventDefault(); if (running) return;
  let bad = null; for (const f of req.f) { const t = check(f); $(`e-${f.key}`).textContent = t; if (t && !bad) bad = f; } if (bad) { $(`f-${bad.key}`).focus(); return; }
  if (req.m === 'DELETE' && !sure) { sure = true; $('send').textContent = 'Tap again to delete'; return; }
  calm(); const mine = req, t0 = performance.now(); running = new AbortController(); $('send').disabled = true; $('stop').hidden = false; $('copyout').hidden = true; status('Sending', ''); $('out').textContent = '';
  const tick = setInterval(() => status(`Waiting, ${((performance.now() - t0) / 1000).toFixed(0)} s`, ''), 1000);
  try {
    const r = await fetch(path(), { method: mine.m, headers: mine.m === 'DELETE' ? { 'X-Dabba': '1' } : {}, signal: running.signal }), raw = await r.text(), ms = Math.round(performance.now() - t0);
    let d = null; try { d = JSON.parse(raw); } catch { /* not JSON, show it as it is */ }
    answer = d ? JSON.stringify(d, null, 2) : raw; $('out').textContent = answer.length > 100_000 ? `${answer.slice(0, 100_000)}\n\n(The rest is too long to show. Copy answer has all of it.)` : answer;
    const left = /remaining=(\d+)/.exec(r.headers.get('ratelimit') || '')?.[1]; status(`${r.status} ${r.ok ? 'OK' : 'Error'}, ${ms} ms${left ? `, ${left} requests left this minute` : ''}`, r.ok ? 'good' : 'bad'); $('copyout').hidden = false;
    if (r.ok && mine === REQUESTS[0]) vals.name = d.name;
    if (r.ok && d?.mails?.length) vals.id = d.mails[0].id; else if (r.ok && d?.id) vals.id = d.id;
    for (const k of ['name', 'id']) if ($(`f-${k}`)) $(`f-${k}`).value = vals[k];
    if (mine === req) curl();
  } catch (x) { status(x.name === 'AbortError' ? 'Stopped' : 'Could not reach the server', 'bad'); $('out').textContent = x.name === 'AbortError' ? 'You stopped this request.' : 'Check your connection, then try again.'; }
  finally { clearInterval(tick); running = null; $('send').disabled = false; $('stop').hidden = true; }
});
draw();
