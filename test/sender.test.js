import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { dkimSign } from 'mailauth';
import { checkSender } from '../lib/auth.js';

const key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'der' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const dk = [[`v=DKIM1; k=rsa; p=${key.publicKey.toString('base64')}`]];
const ZONE = {
  'bank.test': [['v=spf1 ip4:1.2.3.4 -all']], '_dmarc.bank.test': [['v=DMARC1; p=reject']], 's._domainkey.bank.test': dk,
  'quar.test': [['v=spf1 -all']], '_dmarc.quar.test': [['v=DMARC1; p=quarantine']], 'soft.test': [['v=spf1 -all']], '_dmarc.soft.test': [['v=DMARC1; p=none']],
  'nodmarc.test': [['v=spf1 ip4:1.2.3.4 -all']], 'evil.test': [['v=spf1 ip4:6.6.6.6 -all']], '_dmarc.evil.test': [['v=DMARC1; p=reject']], 's._domainkey.evil.test': dk
};
const resolve = async (n, t) => { if (n.includes('broken')) throw Object.assign(new Error('x'), { code: 'ETIMEOUT' }); if (t === 'TXT' && ZONE[n]) return ZONE[n]; throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); };
const mail = (from, extra = '') => `From: ${from}\r\n${extra}To: b@x.test\r\nSubject: hi\r\nDate: Wed, 16 Dec 2026 10:00:00 +0000\r\nMessage-ID: <1@x.test>\r\n\r\nhello\r\n`;
const sign = async (m, domain, more = {}) => (await dkimSign(m, { canonicalization: 'relaxed/relaxed', signTime: new Date(), signatureData: [{ signingDomain: domain, selector: 's', privateKey: key.privateKey, ...more }] })).signatures + m;
const check = (m, shown, o = {}) => checkSender(Buffer.from(m), { ip: '6.6.6.6', helo: 'mx.evil.test', mailFrom: 'x@evil.test', shownAddress: shown, mta: 'box.test', resolve, ...o }).then((r) => r);

test('real senders are verified', async () => {
  const spf = await check(mail('a@bank.test'), 'a@bank.test', { ip: '::ffff:1.2.3.4', mailFrom: 'a@bank.test' });
  assert.deepEqual(spf, { status: 'verified', domain: 'bank.test', spf: 'pass', dkim: 'none', dmarc: 'pass', policy: 'reject' });
  assert.equal((await check(await sign(mail('a@bank.test'), 'bank.test'), 'a@bank.test')).status, 'verified');                     // forwarded: SPF fails, DKIM holds
  assert.equal((await check(mail('a@nodmarc.test'), 'a@nodmarc.test', { ip: '1.2.3.4', mailFrom: 'a@nodmarc.test' })).status, 'verified');
});
test('fakes are marked', async () => {
  assert.equal((await check(mail('a@bank.test'), 'a@bank.test')).status, 'fake');
  assert.equal((await check(await sign(mail('a@bank.test'), 'evil.test'), 'a@bank.test')).status, 'fake');                         // signed, but by someone else
  assert.equal((await check((await sign(mail('a@bank.test'), 'bank.test')).replace('hello', 'pay me'), 'a@bank.test')).status, 'fake'); // changed on the way
  assert.equal((await check(mail('a@quar.test'), 'a@quar.test')).status, 'fake');
});
test('no proof is never shown as verified', async () => {
  assert.equal((await check(mail('a@soft.test'), 'a@soft.test')).status, 'unverified');
  assert.equal((await check(mail('a@nothing.test'), 'a@nothing.test')).status, 'unverified');
  for (const m of [mail('a@bank.test', 'From: x@evil.test\r\n'), mail('x@evil.test', 'From: a@bank.test\r\n')]) for (const shown of ['a@bank.test']) assert.notEqual((await check(m, shown)).status, 'verified');
  assert.notEqual((await check(mail('"a@bank.test" <x@evil.test>'), 'a@bank.test')).status, 'verified');
  assert.equal((await check(mail('nobody'), 'unknown sender')).status, 'unverified');
  assert.notEqual((await check(mail('a@nothing.test', 'Authentication-Results: box.test; dmarc=pass\r\n'), 'a@nothing.test')).status, 'verified');
});
test('slow or broken DNS never blocks or breaks a mail', async () => {
  assert.notEqual((await check(mail('a@broken.test'), 'a@broken.test', { mailFrom: 'a@broken.test' })).status, 'verified');
  const t = Date.now(), r = await check(mail('a@bank.test'), 'a@bank.test', { resolve: () => new Promise(() => {}), timeoutMs: 200 });
  assert.equal(r.status, 'unknown'); assert.ok(Date.now() - t < 1500);
  assert.equal((await check('garbage', 'a@bank.test')).status === 'verified', false);
});
test('many signatures stay cheap', async () => {
  let n = 0; const count = (...a) => { n++; return resolve(...a); }, sig = (i) => `DKIM-Signature: v=1; a=rsa-sha256; c=relaxed/relaxed; d=d${i}.test; s=s; h=from; bh=AAAA; b=AAAA\r\n`;
  await check(Array.from({ length: 300 }, (_, i) => sig(i)).join('') + mail('a@bank.test'), 'a@bank.test', { resolve: count }); assert.ok(n < 40, `${n} lookups`);
});
