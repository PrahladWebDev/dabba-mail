import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import express from 'express';
import helmet from 'helmet';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { Server } from 'socket.io';
import { ROOT } from './config.js';
import { cleanName, isReserved, randomName } from './names.js';
import { Gauge, Limiter } from './limits.js';

const PUBLIC = path.join(ROOT, 'public');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** 168 becomes "7 days", 24 stays "24 hours". */
const span = (h) => (h >= 48 && h % 24 === 0 ? `${h / 24} days` : `${h} ${h === 1 ? 'hour' : 'hours'}`);

export function createWeb({ config, store, limits = {} }) {
  const app = express(), server = http.createServer(app), bus = new EventEmitter(); bus.setMaxListeners(0);
  const host = new URL(config.publicUrl).host;
  app.disable('x-powered-by'); app.set('trust proxy', 'loopback');
  app.use(helmet({
    contentSecurityPolicy: { useDefaults: false, directives: {
      defaultSrc: ["'none'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], fontSrc: ["'self'"], imgSrc: ["'self'"], connectSrc: ["'self'", `wss://${host}`], frameSrc: ["'self'"],
      baseUri: ["'none'"], formAction: ["'self'"], frameAncestors: ["'none'"], objectSrc: ["'none'"], ...(config.production ? { upgradeInsecureRequests: [] } : {}) } },
    strictTransportSecurity: config.production ? { maxAge: 15552000, includeSubDomains: false } : false,
    referrerPolicy: { policy: 'no-referrer' }, frameguard: false
  }));

  // ── API ──
  const api = express.Router();
  const limiter = (limit) => rateLimit({ windowMs: 60_000, limit, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'slow_down' } });
  api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('X-Robots-Tag', 'noindex'); next(); });
  api.use(limiter(limits.api ?? 240));
  // Deleting needs a header that other websites cannot send without permission, and we never give it.
  api.use((req, res, next) => (req.method === 'DELETE' && !req.get('x-dabba') ? res.status(400).json({ error: 'missing_x_dabba_header' }) : next()));
  const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

  api.get('/health', wrap(async (req, res) => { await store.list('health-check'); res.json({ ok: true }); }));
  api.get('/random', (req, res) => { const name = randomName(); res.json({ name, address: `${name}@${config.domains[0]}` }); });
  api.param('name', (req, res, next, raw) => {
    const name = cleanName(raw);
    if (!name) return res.status(400).json({ error: 'bad_name', hint: 'Use 3 to 40 letters, numbers, dots or dashes.' });
    if (isReserved(name) || store.isBlocked('inbox', name)) return res.status(403).json({ error: 'reserved_name', hint: 'This name is not available. Pick another one.' });
    req.inbox = name; next();
  });
  api.param('id', (req, res, next, id) => (/^[\w-]{12}$/.test(id) ? next() : res.status(404).json({ error: 'not_found' })));

  api.get('/inbox/:name', wrap(async (req, res) => res.json({ inbox: req.inbox, address: `${req.inbox}@${config.domains[0]}`, mails: await store.list(req.inbox) })));
  // Waits for a mail: answers at once if one is already there, otherwise when it arrives.
  const waiting = new Gauge(limits.waitPerIp ?? 15, limits.wait ?? 400);
  api.get('/inbox/:name/wait', wrap(async (req, res) => {
    const seconds = Math.min(55, Math.max(1, Number(req.query.timeout) || 30)), after = typeof req.query.after === 'string' ? req.query.after : '';
    const key = ipKeyGenerator(req.ip);
    if (!waiting.enter(key)) return res.status(429).json({ error: 'slow_down' });
    let wake, timer; const woke = new Promise((ok) => { wake = ok; timer = setTimeout(ok, seconds * 1000); });
    const event = `mail:${req.inbox}`; bus.on(event, wake); res.on('close', wake);
    try {
      const next = async () => { const all = await store.list(req.inbox); const i = after ? all.findIndex((m) => m.id === after) : -1; const fresh = i >= 0 ? all.slice(0, i) : all; return after && i >= 0 ? fresh.at(-1) : fresh[0]; };
      let found = await next(); if (!found) { await woke; if (res.destroyed) return; found = await next(); }
      const mail = found && (await store.get(req.inbox, found.id));
      if (!mail) return res.status(408).json({ error: 'timeout' });
      res.json(open(mail));
    } finally { clearTimeout(timer); bus.off(event, wake); waiting.leave(key); }
  }));
  const open = ({ html, source, css, ...m }) => ({ ...m, hasHtml: !!html, hasSource: !!source, expiresAt: m.at + config.ttlMs });
  api.get('/inbox/:name/:id', wrap(async (req, res) => { const m = await store.get(req.inbox, req.params.id); if (!m) return res.status(404).json({ error: 'not_found' }); res.json(open(m)); }));
  // The HTML exactly as it was sent, as text inside JSON, so a browser never runs it.
  api.get('/inbox/:name/:id/source', wrap(async (req, res) => { const m = await store.get(req.inbox, req.params.id); if (!m?.source) return res.status(404).json({ error: 'not_found' }); res.json({ html: m.source, bytes: m.design.bytes, cut: m.design.cut }); }));
  // The mail's own cleaned design as text inside JSON, for the phone app. Like /source, a browser never runs it as a page.
  api.get('/inbox/:name/:id/design', wrap(async (req, res) => { const m = await store.get(req.inbox, req.params.id); if (!m?.html) return res.status(404).json({ error: 'not_found' }); res.json({ html: m.html, css: m.css || '' }); }));
  // The mail's own design. Only loads inside our sandboxed frame, so nobody can use our address to host a fake page.
  api.get('/inbox/:name/:id/html', wrap(async (req, res) => {
    if (req.get('sec-fetch-dest') !== 'iframe' || req.get('sec-fetch-site') !== 'same-origin') return res.status(403).json({ error: 'only_inside_inbox' });
    const m = await store.get(req.inbox, req.params.id); if (!m?.html) return res.status(404).json({ error: 'not_found' });
    res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'; form-action 'none'; base-uri 'none'; sandbox allow-popups allow-popups-to-escape-sandbox");
    const dark = req.query.bg === 'dark';
    // Dark-mode rules follow the switch on the page, not the reader's own system setting.
    const css = (m.css || '').replace(/</g, '').replace(/\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/gi, (_, k) => ((k.toLowerCase() === 'dark') === dark ? '(min-width:0px)' : '(max-width:0px)'));
    res.type('html').send(`<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{margin:16px;font:16px/1.5 system-ui,sans-serif;color:${dark ? '#e8eaed' : '#14284b'};background:${dark ? '#17181c' : '#fff'};overflow-wrap:anywhere}${dark ? 'a{color:#8ab4f8}' : ''}table{max-width:100%}</style>${css ? `<style>${css}</style>` : ''}${m.html}`);
  }));
  const changed = (name) => io.to(`in:${name}`).emit('changed', name);
  api.delete('/inbox/:name', wrap(async (req, res) => { const deleted = await store.clear(req.inbox); changed(req.inbox); res.json({ deleted }); }));
  api.delete('/inbox/:name/:id', wrap(async (req, res) => { const ok = await store.remove(req.inbox, req.params.id); if (ok) changed(req.inbox); res.status(ok ? 200 : 404).json({ deleted: ok ? 1 : 0 }); }));
  api.use((req, res) => res.status(404).json({ error: 'not_found' }));
  app.use('/api', api);

  // ── Pages ──
  const fill = (file) => fs.readFileSync(path.join(PUBLIC, file), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => esc({ DOMAIN: config.domains[0], URL: config.publicUrl, HOURS: config.ttlMs / 3_600_000, KEEP: span(config.ttlMs / 3_600_000), MAXMB: config.maxMailBytes / 1048576, PERBOX: config.maxPerInbox }[k] ?? ''));
  const pages = { home: fill('index.html'), docs: fill('docs.html'), about: fill('about.html'), privacy: fill('privacy.html'), inboxes: fill('inboxes.html'), playground: fill('playground.html') };
  const send = (html, status = 200) => (req, res) => res.status(status).set('Cache-Control', 'no-cache').type('html').send(html);
  app.get('/', send(pages.home)); app.get('/docs', send(pages.docs)); app.get('/about', send(pages.about)); app.get('/privacy', send(pages.privacy)); app.get('/inboxes', send(pages.inboxes)); app.get('/playground', send(pages.playground));
  app.get('/i/:name', (req, res) => { res.set('X-Robots-Tag', 'noindex'); send(pages.home, cleanName(req.params.name) ? 200 : 404)(req, res); });
  app.get(/\.html$/, (req, res) => res.redirect(302, '/'));
  app.use(express.static(PUBLIC, { index: false, dotfiles: 'ignore', redirect: false, maxAge: '5m' }));
  app.use(send(pages.home, 404));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status >= 400 && err.status < 500 ? err.status : 503; if (status === 503) console.error('web:', err.message);
    res.status(status).json({ error: status === 503 ? 'temporary_problem' : 'bad_request' });
  });

  // ── Live updates ──
  const io = new Server(server, { serveClient: true, maxHttpBufferSize: 2000, pingInterval: 25_000, cors: { origin: false },
    allowRequest: (req, cb) => cb(null, !req.headers.origin || !config.production || req.headers.origin === config.publicUrl) });
  const sockets = new Gauge(limits.socketsPerIp ?? 40, limits.sockets ?? 3000), watch = new Limiter(limits.watch ?? 60, 60_000);
  io.on('connection', (s) => {
    const fwd = String(s.handshake.headers['x-forwarded-for'] || '').split(',').pop().trim(), local = /^(::ffff:)?127\.|^::1$/.test(s.handshake.address);
    const key = local && fwd ? fwd : s.handshake.address;
    if (!sockets.enter(key)) return s.disconnect(true);
    s.on('disconnect', () => sockets.leave(key));
    s.on('watch', (raw) => {
      // one name, or up to 10 for the dashboard
      const names = (Array.isArray(raw) ? raw.slice(0, 10) : [raw]).map(cleanName).filter((n) => n && !isReserved(n)); if (!watch.ok(key)) return;
      for (const room of s.rooms) if (room !== s.id) s.leave(room);
      for (const n of names) s.join(`in:${n}`);
    });
  });
  const onMail = (name, item) => { bus.emit(`mail:${name}`); io.to(`in:${name}`).emit('mail', item, name); };
  server.requestTimeout = 20_000; server.headersTimeout = 10_000;
  return { server, io, onMail };
}
