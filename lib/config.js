import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const row of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = row.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
}
export function readConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const num = (k, d) => { const n = Number(env[k] || d); if (!Number.isFinite(n) || n <= 0) throw new Error(`${k} must be a positive number`); return n; };
  const c = {
    production,
    webPort: num('PORT', 4220), webHost: env.HOST || (production ? '127.0.0.1' : '0.0.0.0'),
    smtpPort: num('SMTP_PORT', production ? 25 : 2525), smtpHost: env.SMTP_HOST || '0.0.0.0',
    domains: (env.MAIL_DOMAINS || 'tempmail.prahladsingh.in').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean),
    publicUrl: (env.PUBLIC_URL || 'https://tempmail.prahladsingh.in').replace(/\/+$/, ''),
    redis: env.REDIS_HOST ? { host: env.REDIS_HOST, port: num('REDIS_PORT', 6379), password: env.REDIS_PASSWORD || undefined, db: Number(env.REDIS_DB || 0) } : null,
    ttlMs: num('KEEP_HOURS', 24) * 3_600_000,
    maxMailBytes: num('MAX_MAIL_MB', 5) * 1024 * 1024,
    maxPerInbox: num('MAX_PER_INBOX', 50),
    maxStoreBytes: num('MAX_STORE_MB', 100) * 1024 * 1024,
    tlsKey: env.SMTP_TLS_KEY || '', tlsCert: env.SMTP_TLS_CERT || ''
  };
  const bad = [];
  if (!c.domains.every((d) => /^(?=.{4,190}$)([a-z0-9-]+\.)+[a-z]{2,}$/.test(d))) bad.push('MAIL_DOMAINS has an invalid domain');
  if (production && !/^https:\/\//.test(c.publicUrl)) bad.push('PUBLIC_URL must start with https://');
  if (production && !c.redis) bad.push('REDIS_HOST is needed, or every restart would delete all mail');
  if (bad.length) throw new Error(bad.join('\n- '));
  return c;
}
