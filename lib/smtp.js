// Receives mail for our domains only. It cannot send or forward anything, so it can never be used to send spam.
import fs from 'node:fs';
import { SMTPServer } from 'smtp-server';
import { parseAddress, isReserved, isOwnerOnly } from './names.js';
import { parseMail } from './parse.js';
import { checkSender } from './auth.js';
import { Limiter, Gauge } from './limits.js';

const fail = (code, text) => Object.assign(new Error(text), { responseCode: code });

export function createSmtp({ config, store, onMail, limits = {}, resolve }) {
  const perIp = new Limiter(limits.mailPerIp ?? 120, 60_000), perBox = new Limiter(limits.mailPerBox ?? 30, 60_000);
  const open = new Gauge(limits.connPerIp ?? 15, limits.conn ?? 80);
  const tls = config.tlsKey && config.tlsCert ? { key: fs.readFileSync(config.tlsKey), cert: fs.readFileSync(config.tlsCert) } : null;
  const counted = new Set();
  const server = new SMTPServer({
    name: config.domains[0], banner: 'Receive only', size: config.maxMailBytes, ...(tls || {}),
    disabledCommands: tls ? ['AUTH'] : ['AUTH', 'STARTTLS'], authOptional: true, disableReverseLookup: true, logger: false,
    maxClients: limits.conn ?? 80, socketTimeout: 60_000, closeTimeout: 3000,
    onConnect(session, cb) {
      const ip = session.remoteAddress;
      if (store.isBlocked('ip', ip)) return cb(fail(554, 'Not accepted'));
      if (!open.enter(ip)) return cb(fail(421, 'Too many connections, try again later'));
      counted.add(session.id); cb();
    },
    onClose(session) { if (counted.delete(session.id)) open.leave(session.remoteAddress); },
    onMailFrom(address, session, cb) {
      if (!perIp.ok(session.remoteAddress)) return cb(fail(450, 'Too many mails, try again later'));
      const domain = (address.address || '').split('@').pop();
      if (domain && store.isBlocked('from', domain)) return cb(fail(550, 'Sender not accepted'));
      cb();
    },
    onRcptTo(address, session, cb) {
      const at = address.address.lastIndexOf('@');
      if (!config.domains.includes(address.address.slice(at + 1).toLowerCase())) return cb(fail(550, 'Relay not allowed'));
      const name = parseAddress(address.address, config.domains);
      if (!name || (isReserved(name) && !isOwnerOnly(name)) || store.isBlocked('inbox', name)) return cb(fail(550, 'No such mailbox'));
      if (session.envelope.rcptTo.length >= 5) return cb(fail(452, 'Too many recipients'));
      if (!perBox.ok(name)) return cb(fail(450, 'Mailbox is busy, try again later'));
      cb();
    },
    onData(stream, session, cb) {
      const parts = []; let size = 0;
      stream.on('data', (d) => { size += d.length; if (size <= config.maxMailBytes) parts.push(d); else parts.length = 0; });
      stream.on('error', () => cb(fail(451, 'Could not read the mail')));
      stream.on('end', async () => {
        if (stream.sizeExceeded || size > config.maxMailBytes) return cb(fail(552, 'Mail is too large'));
        const raw = Buffer.concat(parts); let mail;
        try { mail = await parseMail(raw); } catch { return cb(fail(554, 'Could not understand the mail')); }
        mail.sender = await checkSender(raw, { ip: session.remoteAddress, helo: session.hostNameAppearsAs, mailFrom: session.envelope.mailFrom?.address, shownAddress: mail.from.address, mta: config.domains[0], resolve });
        try {
          const done = new Set();
          for (const r of session.envelope.rcptTo) {
            const name = parseAddress(r.address, config.domains); if (!name || done.has(name)) continue;
            done.add(name); const item = await store.add(name, { ...mail, to: r.address.toLowerCase().slice(0, 200) });
            if (!isReserved(name)) onMail(name, item);
          }
          cb(null, 'Delivered');
        } catch (e) { console.error('could not store mail:', e.message); cb(fail(451, 'Temporary problem, try again later')); }   // the sender will retry
      });
    }
  });
  server.on('error', (e) => { if (['EADDRINUSE', 'EACCES'].includes(e.code)) { console.error(`Cannot listen on mail port ${config.smtpPort}: ${e.code === 'EACCES' ? 'no permission, see Part 5 of the guide' : 'already in use'}`); process.exit(1); } });
  return server;
}
