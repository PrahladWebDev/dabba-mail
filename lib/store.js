// Mail storage. Redis in production, plain memory for local development and tests. Both behave the same.
// Every mail expires by itself, and there is a total size budget, so a flood can never fill your shared Redis.
import crypto from 'node:crypto';
import Redis from 'ioredis';

const P = 'dabba:';
const brief = (m) => ({ id: m.id, at: m.at, to: m.to, from: m.from, subject: m.subject, code: m.code, preview: m.text.replace(/\s+/g, ' ').trim().slice(0, 140), files: m.files.length, sender: m.sender?.status || null });

class Base {
  constructor(opts) { this.o = opts; this.blocked = new Set(); this.queue = Promise.resolve(); }
  /** Writes run one at a time, so the size counter stays exact. */
  lock(fn) { const run = this.queue.then(fn, fn); this.queue = run.catch(() => {}); return run; }
  isBlocked(kind, value) { return this.blocked.has(`${kind}:${String(value).toLowerCase()}`); }
  async add(name, mail) {
    const m = { ...mail, id: crypto.randomBytes(9).toString('base64url'), at: Date.now() };
    const body = JSON.stringify(m), bytes = Buffer.byteLength(body);
    await this.lock(() => this.put(name, m, body, bytes));
    return brief(m);
  }
}

export class MemoryStore extends Base {
  constructor(opts) { super(opts); this.mails = new Map(); this.bytes = 0; }
  async ready() {}
  drop(id) { const x = this.mails.get(id); if (x) { this.bytes -= x.bytes; this.mails.delete(id); } }
  of(name) { this.expire(); return [...this.mails.values()].filter((x) => x.name === name); }
  expire() { const old = Date.now() - this.o.ttlMs; for (const [id, x] of this.mails) { if (x.m.at > old) break; this.drop(id); } }
  async put(name, m, body, bytes) {
    this.mails.set(m.id, { name, m: JSON.parse(body), bytes }); this.bytes += bytes;
    const mine = this.of(name); for (const x of mine.slice(0, Math.max(0, mine.length - this.o.maxPerInbox))) this.drop(x.m.id);
    for (const id of this.mails.keys()) { if (this.bytes <= this.o.maxStoreBytes) break; this.drop(id); }
  }
  async list(name) { return this.of(name).map((x) => brief(x.m)).reverse(); }
  async get(name, id) { this.expire(); const x = this.mails.get(id); return x && x.name === name ? x.m : null; }
  async remove(name, id) { return this.lock(() => { const x = this.mails.get(id); if (!x || x.name !== name) return false; this.drop(id); return true; }); }
  async clear(name) { return this.lock(() => { const a = this.of(name); a.forEach((x) => this.drop(x.m.id)); return a.length; }); }
  async sweep() { this.expire(); }
  async block(kind, value) { this.blocked.add(`${kind}:${value.toLowerCase()}`); }
  async unblock(kind, value) { this.blocked.delete(`${kind}:${value.toLowerCase()}`); }
  async stats() { this.expire(); return { mails: this.mails.size, bytes: this.bytes, blocked: [...this.blocked] }; }
  async close() {}
}

export class RedisStore extends Base {
  constructor(opts, client) {
    super(opts);
    this.r = client || new Redis({ ...opts.redis, maxRetriesPerRequest: 2, connectTimeout: 5000, enableOfflineQueue: true, protocol: 2 });
    let said = 0;
    this.r.on('error', (e) => { if (Date.now() - said > 30_000) { said = Date.now(); console.error('Redis:', e.message); } });
  }
  async ready() { await this.r.ping(); await this.sweep(); }
  box(name) { return `${P}i:${name}`; }
  // `all` lists every mail by time as "id|name|bytes", so the oldest can be removed first
  async dropEntries(entries) {
    if (!entries.length) return;
    const t = this.r.multi(); let freed = 0;
    for (const e of entries) { const [id, name, bytes] = e.split('|'); freed += Number(bytes); t.del(`${P}m:${id}`).zrem(this.box(name), e).zrem(`${P}all`, e); }
    t.decrby(`${P}bytes`, freed); check(await t.exec());
  }
  async put(name, m, body, bytes) {
    const entry = `${m.id}|${name}|${bytes}`, box = this.box(name);
    check(await this.r.multi().set(`${P}m:${m.id}`, body, 'PX', this.o.ttlMs).zadd(box, m.at, entry).pexpire(box, this.o.ttlMs).zadd(`${P}all`, m.at, entry).incrby(`${P}bytes`, bytes).exec());
    const extra = (await this.r.zcard(box)) - this.o.maxPerInbox;
    if (extra > 0) await this.dropEntries(await this.r.zrange(box, 0, extra - 1));
    await this.trim();
  }
  async trim() {
    for (let i = 0; i < 200 && Number(await this.r.get(`${P}bytes`)) > this.o.maxStoreBytes; i++) {
      const old = await this.r.zrange(`${P}all`, 0, 9); if (!old.length) break; await this.dropEntries(old);
    }
  }
  async entries(name) { return this.r.zrevrangebyscore(this.box(name), '+inf', `(${Date.now() - this.o.ttlMs}`); }
  async list(name) {
    const ids = (await this.entries(name)).map((e) => e.split('|')[0]); if (!ids.length) return [];
    return (await this.r.mget(ids.map((i) => `${P}m:${i}`))).filter(Boolean).map((b) => brief(JSON.parse(b)));
  }
  async get(name, id) {
    if (!(await this.entries(name)).some((e) => e.startsWith(`${id}|`))) return null;
    const b = await this.r.get(`${P}m:${id}`); return b ? JSON.parse(b) : null;
  }
  async remove(name, id) { return this.lock(async () => { const e = (await this.entries(name)).find((x) => x.startsWith(`${id}|`)); if (!e) return false; await this.dropEntries([e]); return true; }); }
  async clear(name) { return this.lock(async () => { const a = await this.entries(name); await this.dropEntries(a); return a.length; }); }
  async sweep() {
    return this.lock(async () => {
      for (;;) { const old = await this.r.zrangebyscore(`${P}all`, '-inf', Date.now() - this.o.ttlMs, 'LIMIT', 0, 500); await this.dropEntries(old); if (old.length < 500) break; }
      this.blocked = new Set(await this.r.smembers(`${P}blocked`));
    });
  }
  async block(kind, value) { await this.r.sadd(`${P}blocked`, `${kind}:${value.toLowerCase()}`); await this.sweep(); }
  async unblock(kind, value) { await this.r.srem(`${P}blocked`, `${kind}:${value.toLowerCase()}`); await this.sweep(); }
  async stats() { await this.sweep(); return { mails: await this.r.zcard(`${P}all`), bytes: Number(await this.r.get(`${P}bytes`)) || 0, blocked: [...this.blocked] }; }
  async close() { await this.r.quit().catch(() => {}); }
}
const check = (res) => { const bad = res?.find(([e]) => e); if (!res || bad) throw bad?.[0] || new Error('Redis transaction failed'); };
