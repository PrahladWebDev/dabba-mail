import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import nodemailer from 'nodemailer';
import Redis from 'ioredis';
import { io } from 'socket.io-client';
import { readConfig } from '../lib/config.js';
import { MemoryStore, RedisStore } from '../lib/store.js';
import { createSmtp } from '../lib/smtp.js';
import { createWeb } from '../lib/web.js';
import { cleanName, randomName } from '../lib/names.js';
import { cleanHtml, findCode } from '../lib/parse.js';

const D = 'box.test', sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base = { ...readConfig({ MAIL_DOMAINS: D, PUBLIC_URL: 'https://box.test' }), maxMailBytes: 200_000, maxPerInbox: 5 };
const roomy = { api: 1e6, mailPerIp: 1e6, mailPerBox: 1e6, connPerIp: 1000 };
async function start(store, limits = roomy, config = base) {
  const web = createWeb({ config, store, limits }), smtp = createSmtp({ config, store, onMail: web.onMail, limits, resolve: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); } });
  await new Promise((r) => web.server.listen(0, '127.0.0.1', r)); await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  const port = smtp.server.address().port, url = `http://127.0.0.1:${web.server.address().port}`;
  return { store, port, url, send: (m) => nodemailer.createTransport({ host: '127.0.0.1', port, ignoreTLS: true }).sendMail({ from: 'a@sender.test', to: `rahul@${D}`, subject: 's', text: 't', ...m }),
    get: async (p, h) => { const r = await fetch(url + p, h); return [r.status, await r.json().catch(() => null), r]; }, stop: async () => { web.io.close(); web.server.closeAllConnections(); await new Promise((r) => smtp.close(r)); } };
}
/** Speaks raw SMTP and returns the reply code to each line. */
const raw = (port, lines) => new Promise((ok, no) => {
  const s = net.connect(port, '127.0.0.1'), out = []; let i = 0, buf = '';
  s.setTimeout(4000, () => { s.destroy(); ok(out); }); s.on('error', no); s.on('close', () => ok(out));
  s.on('data', (d) => { buf += d; let k; while ((k = buf.indexOf('\r\n')) >= 0) { const l = buf.slice(0, k); buf = buf.slice(k + 2); if (l[3] === '-') continue; out.push(Number(l.slice(0, 3))); if (i < lines.length) s.write(lines[i++] + '\r\n'); else s.end(); } });
});

const redisPort = process.env.TEST_REDIS_PORT;
for (const kind of redisPort ? ['memory', 'redis'] : ['memory']) describe(`with ${kind} storage`, () => {
  let a, client;
  const make = async (o = {}) => { const c = { ...base, ...o }; if (kind === 'memory') return new MemoryStore(c); const s = new RedisStore(c, client); await s.ready(); return s; };
  before(async () => { if (kind === 'redis') { client = new Redis({ port: Number(redisPort), db: 9 }); await client.flushdb(); } a = await start(await make()); });
  after(async () => { await a.stop(); if (client) { await client.flushdb(); await client.quit(); } });

  test('a mail arrives, is listed, read and deleted', async () => {
    const s = io(a.url); await new Promise((r) => s.on('connect', r)); s.emit('watch', 'Rahul'); await sleep(80);
    const live = new Promise((r) => s.on('mail', r));
    await a.send({ to: `RAHUL+shop@${D.toUpperCase()}`, subject: 'Verify', text: 'Your code is 482913', attachments: [{ filename: 'a.pdf', content: 'x' }] });
    assert.equal((await live).code, '482913'); s.close();
    const [, list] = await a.get('/api/inbox/rahul'); assert.equal(list.mails.length, 1);
    const [, m] = await a.get(`/api/inbox/rahul/${list.mails[0].id}`); assert.equal(m.files[0].name, 'a.pdf'); assert.equal(m.sender.status, 'unverified'); assert.equal(list.mails[0].sender, 'unverified'); assert.match(m.headers, /Subject: Verify/i);
    assert.equal((await a.get(`/api/inbox/someone/${m.id}`))[0], 404);
    assert.equal((await a.get(`/api/inbox/rahul/${m.id}`, { method: 'DELETE' }))[0], 400);
    assert.equal((await a.get(`/api/inbox/rahul/${m.id}`, { method: 'DELETE', headers: { 'x-dabba': '1' } }))[0], 200);
    assert.equal((await a.get(`/api/inbox/rahul/${m.id}`))[0], 404);
    assert.equal((await a.store.stats()).bytes, 0);
  });
  test('wait answers when mail comes, steps with after, and times out', async () => {
    const w = a.get('/api/inbox/waiter/wait?timeout=5'); await sleep(150); await a.send({ to: `waiter@${D}`, subject: 'one' });
    const [c, first] = await w; assert.equal(c, 200); assert.equal(first.subject, 'one');
    await a.send({ to: `waiter@${D}`, subject: 'two' }); await a.send({ to: `waiter@${D}`, subject: 'three' });
    assert.equal((await a.get(`/api/inbox/waiter/wait?after=${first.id}`))[1].subject, 'two');
    assert.equal((await a.get('/api/inbox/nobody/wait?timeout=1'))[0], 408);
  });
  test('an inbox keeps only the newest mails', async () => {
    for (let i = 0; i < 8; i++) await a.send({ to: `full@${D}`, subject: `n${i}` });
    const [, l] = await a.get('/api/inbox/full'); assert.deepEqual(l.mails.map((m) => m.subject), ['n7', 'n6', 'n5', 'n4', 'n3']);
  });
  test('the total size budget holds under a flood', async () => {
    const s = await make({ maxStoreBytes: 60_000 }), mail = { subject: 'x', text: 'y'.repeat(9000), html: '', from: { name: '', address: 'q@q.q' }, files: [], code: null };
    await Promise.all(Array.from({ length: 40 }, (_, i) => s.add(`flood${i}`, mail)));
    const st = await s.stats(); assert.ok(st.bytes <= 60_000 && st.bytes > 0 && st.mails <= 6, JSON.stringify(st));
  });
  test('old mail disappears', async () => {
    const s = await make({ ttlMs: 250 }); const mail = { subject: 'x', text: '', html: '', from: { name: '', address: 'q@q.q' }, files: [], code: null };
    const { id } = await s.add('shortlived', mail); assert.ok(await s.get('shortlived', id)); await sleep(350);
    assert.equal(await s.get('shortlived', id), null); assert.equal((await s.list('shortlived')).length, 0); await s.sweep(); assert.equal((await s.stats()).mails, 0); assert.equal((await s.stats()).bytes, 0);
  });
  test('blocked inboxes and senders are refused', async () => {
    await a.store.block('from', 'spam.test'); await a.store.block('inbox', 'badguy');
    await assert.rejects(a.send({ from: 'x@spam.test' }), /550/); await assert.rejects(a.send({ to: `badguy@${D}` }), /550/);
    assert.equal((await a.get('/api/inbox/badguy'))[0], 403);
  });
});

describe('attacks', () => {
  let a; before(async () => { a = await start(new MemoryStore(base)); }); after(() => a.stop());

  test('it never relays mail to other places', async () => {
    for (const to of ['victim@gmail.com', `victim%gmail.com@evil.test`, `x@${D}.evil.test`, `@${D}:victim@gmail.com`, `"victim@gmail.com"@${D}`, `victim@gmail.com@${D}`, `a b@${D}`]) {
      const r = await raw(a.port, ['EHLO x', 'MAIL FROM:<a@b.test>', `RCPT TO:<${to}>`, 'QUIT']); assert.ok(r[3] >= 500, `${to}: ${r}`);
    }
    assert.ok((await raw(a.port, ['EHLO x', 'AUTH PLAIN AGEAYg==', 'QUIT']))[2] >= 500);
  });
  test('names used to prove domain ownership are closed', async () => {
    for (const n of ['admin', 'administrator', 'webmaster', 'hostmaster', 'ADMIN+x', 'security']) await assert.rejects(a.send({ to: `${n}@${D}` }), /550/, n);
    await a.send({ to: `postmaster@${D}` }); await a.send({ to: `abuse@${D}` });
    for (const n of ['postmaster', 'abuse', 'Abuse+1', 'admin']) { assert.equal((await a.get(`/api/inbox/${encodeURIComponent(n)}`))[0], 403, n); assert.equal((await a.get(`/api/inbox/${encodeURIComponent(n)}/wait?timeout=1`))[0], 403); }
    assert.equal((await a.store.list('abuse')).length, 1);
  });
  test('too large, broken and smuggled mails do not crash it', async () => {
    await assert.rejects(a.send({ text: 'x'.repeat(400_000) }), /552/);
    await raw(a.port, ['EHLO x', 'MAIL FROM:<a@b.test>', `RCPT TO:<odd@${D}>`, 'DATA', 'Content-Type: multipart/mixed; boundary="\r\n\r\n\u0000ÿ--\r\n.', 'QUIT']);
    await raw(a.port, ['EHLO x', 'MAIL FROM:<a@b.test>', `RCPT TO:<odd@${D}>`, 'DATA', `Subject: =?utf-8?B?////?=\r\n\r\nhi\n.\nMAIL FROM:<x@y.test>\nRCPT TO:<smuggle@${D}>\nDATA\nS: 1\n\nboo\n.\r\n.`, 'QUIT']);
    assert.equal((await a.get('/api/inbox/smuggle'))[1].mails.length, 0);
    assert.equal((await a.get('/api/health'))[0], 200);
  });
  test('mail HTML is made harmless', () => {
    const out = cleanHtml(`<script>alert(1)</script><img src=x onerror=alert(1) alt="pic"><a href="javascript:alert(1)">a</a><a href="data:text/html,x">d</a><a href="//evil.test">r</a><form action="//e"><input name=p><button>Go</button></form><iframe src=//e></iframe>
      <svg onload=alert(1)><style>@import '//e'</style></svg><math><mi//xlink:href="data:x"></math><p style="background:url(//e/t.gif);color:red;position:fixed">t</p><base href=//e><meta http-equiv=refresh content="0;//e"><link rel=stylesheet href=//e><div style="background-color:red;width:expression(alert(1))" onclick=x>z</div><a href="https://ok.test" onclick=x target=_top>ok</a>`);
    assert.doesNotMatch(out, /<script|<img|onerror|onload|onclick|javascript:|data:|<form|<input|<button|<iframe|<svg|<style|url\(|expression|position|<base|<meta|<link|"\/\/|_top/i);
    assert.match(out, /\[pic\]/); assert.match(out, /href="https:\/\/ok\.test" target="_blank" rel="noopener noreferrer nofollow"/); assert.match(out, /color:red/);
  });
  test('a mail cannot be used as a fake web page', async () => {
    await a.send({ to: `phish@${D}`, html: '<h1>Bank login</h1>' }); const id = (await a.get('/api/inbox/phish'))[1].mails[0].id, p = `/api/inbox/phish/${id}/html`;
    assert.equal((await a.get(p))[0], 403); assert.equal((await a.get(p, { headers: { 'sec-fetch-dest': 'document' } }))[0], 403);
    const r = await fetch(a.url + p, { headers: { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-origin' } }); assert.equal(r.status, 200);
    const csp = r.headers.get('content-security-policy'); assert.match(csp, /default-src 'none'/); assert.match(csp, /sandbox/); assert.doesNotMatch(csp, /allow-scripts|allow-same-origin/);
  });
  test('odd web input is refused, private files stay private', async () => {
    for (const n of ['ab', '-x', 'a..b', 'x'.repeat(60), '<script>', '__proto__', '%00', '%2e%2e%2f', 'a:b', 'a|b', 'a*']) assert.equal((await a.get(`/api/inbox/${n.startsWith('%') ? n : encodeURIComponent(n)}`))[0], 400, n);
    for (const p of ['/.env', '/lib/web.js', '/..%2f.env', '/data/smtp-key.pem', '/package.json', '/index.html']) { const r = await fetch(a.url + p, { redirect: 'manual' }); assert.ok([302, 400, 404].includes(r.status), p); assert.doesNotMatch(await r.text(), /\{\{|REDIS|createWeb/); }
    const home = await fetch(a.url + '/'); assert.doesNotMatch(home.headers.get('content-security-policy'), /unsafe/); assert.equal(home.headers.get('access-control-allow-origin'), null);
  });
  test('floods are limited', async () => {
    const b = await start(new MemoryStore(base), { api: 10, mailPerIp: 4, mailPerBox: 100, connPerIp: 3 });
    const sent = []; for (let i = 0; i < 6; i++) sent.push(await b.send({}).then(() => 1, () => 0)); assert.deepEqual(sent, [1, 1, 1, 1, 0, 0]);
    const codes = []; for (let i = 0; i < 12; i++) codes.push((await b.get('/api/random'))[0]); assert.deepEqual(codes.slice(10), [429, 429]);
    const held = await Promise.all(Array.from({ length: 5 }, () => new Promise((r) => { const s = net.connect(b.port, '127.0.0.1'); s.on('data', (d) => r([s, String(d).slice(0, 3)])); s.on('error', () => {}); })));
    assert.equal(held.filter((x) => x[1] === '421').length, 2); held.forEach((x) => x[0].destroy()); await sleep(150);
    assert.equal((await raw(b.port, ['QUIT']))[0], 220);            // places are given back
    await b.stop();
  });
  test('if storage fails, the sender is told to retry', async () => {
    const s = new MemoryStore(base); s.put = async () => { throw new Error('down'); }; const b = await start(s); await assert.rejects(b.send({}), /451/); await b.stop();
  });
  test('HTML preview: source, design checks and dark background', async () => {
    const html = '<!-- top --><style>p{color:#111}</style><p onclick="x()">Hi</p><img src="https://t.test/a.png"><img src="b" alt=""><script>1</script>';
    await a.send({ to: `design@${D}`, text: undefined, html }); await a.send({ to: `design@${D}`, text: 'plain one', html: '<p>x</p>' }); await a.send({ to: `design@${D}`, text: 'no html' });
    const [none, both, only] = (await a.get('/api/inbox/design'))[1].mails, at = (m) => `/api/inbox/design/${m.id}`;
    const [, m] = await a.get(at(only)); assert.deepEqual(m.design, { bytes: html.length + 1, images: 2, imagesWithoutAlt: 1, hasText: false, cut: false });
    assert.match(m.text, /Hi/); assert.equal(m.hasSource, true); assert.equal('source' in m, false); assert.equal('html' in m, false);
    assert.equal((await a.get(at(both)))[1].design.hasText, true); assert.equal((await a.get(at(none)))[1].design, null);
    const [st, src, r] = await a.get(`${at(only)}/source`); assert.equal(st, 200); assert.equal(src.html.trim(), html); assert.match(r.headers.get('content-type'), /json/); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await a.get(`${at(none)}/source`))[0], 404);
    const page = async (q) => (await fetch(`${a.url}${at(only)}/html${q}`, { headers: { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-origin' } })).text();
    assert.match(await page(''), /background:#fff/); const dark = await page('?bg=dark'); assert.match(dark, /background:#17181c/); assert.doesNotMatch(dark, /<script|onclick|t\.test/);
    const odd = await page('?bg=red}</style><script>'); assert.match(odd, /background:#fff/); assert.doesNotMatch(odd, /<script/);
  });
  test('the phone app gets the cleaned design as JSON, never as a page', async () => {
    const html = '<style>p{color:#111}</style><p onclick="x()">Hi</p><img src="https://t.test/a.png"><script>1</script>';
    await a.send({ to: `app@${D}`, text: undefined, html }); await a.send({ to: `app@${D}`, text: 'no html' });
    const [plain, rich] = (await a.get('/api/inbox/app'))[1].mails, at = (m) => `/api/inbox/app/${m.id}/design`;
    const [st, d, r] = await a.get(at(rich)); assert.equal(st, 200); assert.match(r.headers.get('content-type'), /json/); assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.match(d.html, /Hi/); assert.doesNotMatch(d.html, /<script|onclick|t\.test/); assert.match(d.css, /p\{color:#111\}/);
    assert.equal((await a.get(at(plain)))[0], 404);
  });
  test('the preview keeps colours and style rules, but nothing that loads', async () => {
    await a.send({ to: `css@${D}`, html: `<html><head><style>@import "//e.test/x.css";.b{color:#0a0;background:url(//e.test/t.gif)}@media (prefers-color-scheme: dark){.b{color:#fff}}</style><style>i{top:0}<script>alert(1)</script></style></head><body bgcolor="#f4f4f4"><td class="b" style="background:#0b7a5b;background-image:url(//e.test/z.png)">x</td></body></html>` });
    const id = (await a.get('/api/inbox/css'))[1].mails[0].id, page = async (q) => { const r = await fetch(`${a.url}/api/inbox/css/${id}/html${q}`, { headers: { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-origin' } }); return r.text(); };
    const light = await page(''), dark = await page('?bg=dark'); assert.match(light, /class="b" style="background:#0b7a5b"/); assert.match(light, /background-color:#f4f4f4/); assert.match(light, /\.b\{color:#0a0/);
    assert.match(light, /@media \(max-width:0px\)/); assert.match(dark, /@media \(min-width:0px\)/); assert.doesNotMatch(light, /e\.test|@import|<script|url\(/); assert.equal('css' in (await a.get(`/api/inbox/css/${id}`))[1], false);
  });
  test('very long HTML is cut and marked', async () => {
    const big = await start(new MemoryStore({ ...base, maxMailBytes: 1e6 }), roomy, { ...base, maxMailBytes: 1e6 });
    try { await big.send({ to: `big@${D}`, text: undefined, html: `<p>${'word '.repeat(60_000)}</p>` }); const id = (await big.get('/api/inbox/big'))[1].mails[0].id, [, d] = await big.get(`/api/inbox/big/${id}/source`); assert.equal(d.cut, true); assert.equal(d.html.length, 200_000); assert.equal(d.bytes, 300_008); } finally { await big.stop(); }
  });
  test('one page can watch up to 10 inboxes', async () => {
    const s = io(a.url), got = []; await new Promise((r) => s.on('connect', r)); s.on('mail', (m, n) => got.push(n)); s.on('changed', (n) => got.push(`changed ${n}`));
    s.emit('watch', [...Array.from({ length: 12 }, (_, i) => `multi-${i}`)]); await sleep(80);
    for (const i of [0, 9, 10]) await a.send({ to: `multi-${i}@${D}` }); await fetch(`${a.url}/api/inbox/multi-0`, { method: 'DELETE', headers: { 'X-Dabba': '1' } }); await sleep(150);
    assert.deepEqual(got, ['multi-0', 'multi-9', 'changed multi-0']);
    for (const odd of [null, {}, [null, { a: 1 }, 'abuse'], 5]) s.emit('watch', odd); await sleep(80); await a.send({ to: `multi-9@${D}` }); await sleep(120); assert.equal(got.length, 3); s.close();
    assert.equal((await a.get('/api/health'))[0], 200);
  });
  test('the new pages open', async () => { for (const p of ['/inboxes', '/playground', '/docs', '/about']) { const r = await fetch(a.url + p), t = await r.text(); assert.equal(r.status, 200); assert.doesNotMatch(t, /\{\{|style="/); assert.match(t, new RegExp(`href="${p}" aria-current="page"`)); } });
});

test('code detection', () => {
  for (const [subject, text, want] of [
    ['Your OTP', '482913 is your OTP. Valid for 10 minutes.', '482913'], ['Login', 'Use code 12 34 or\n\n  739 204\n\nto verify', '739204'], ['Verification code: AB12CD', 'hello', 'AB12CD'],
    ['Verify your email', 'Click https://x.test/verify/99887766 now. Copyright 2026', null], ['Order #482913 shipped', 'Total ₹4500', null], ['Newsletter', 'In 2026 we had 5000 users', null],
    ['Sign in', 'Your one-time code is: 2026', '2026'], ['Confirm', 'Your verification code:\n\n552211\n\nCall 18001234567', '552211']
  ]) assert.equal(findCode(subject, text), want, `${subject} | ${text}`);
});
test('names', () => {
  for (const [i, o] of [['Rahul', 'rahul'], ['a.b-c_d', 'a.b-c_d'], ['x+y', null], ['abc+y', 'abc'], ['a..b', null], ['.abc', null], ['abc.', null], ['a|bc', null], [null, null]]) assert.equal(cleanName(i), o, String(i));
  for (let i = 0; i < 200; i++) assert.ok(cleanName(randomName()));
});
