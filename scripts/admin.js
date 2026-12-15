// Owner tools, run on the server only. There is no admin page, so there is nothing to break into.
import { loadEnv, readConfig } from '../lib/config.js';
import { RedisStore } from '../lib/store.js';
loadEnv();
const [cmd, a, b] = process.argv.slice(2), help = `Usage:
  npm run admin -- stats                     how much mail is stored, and what is blocked
  npm run admin -- read abuse                read complaints (also: postmaster)
  npm run admin -- clear <inbox>             delete everything in an inbox
  npm run admin -- block inbox <name>        stop an address from receiving or being opened
  npm run admin -- block from <domain>       refuse mail from a sender domain
  npm run admin -- block ip <address>        refuse connections from a mail server
  npm run admin -- unblock <type> <value>
Blocks take effect within 30 seconds.`;
const config = readConfig(); if (!config.redis) { console.error('This works only with Redis. Set REDIS_HOST in .env.'); process.exit(1); }
const s = new RedisStore(config), kinds = ['inbox', 'from', 'ip'], safe = (x) => String(x).replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '');
if (cmd === 'stats') { const x = await s.stats(); console.log(`Mails: ${x.mails}\nSize: ${(x.bytes / 1048576).toFixed(2)} MB of ${config.maxStoreBytes / 1048576} MB\nBlocked: ${x.blocked.join(', ') || 'nothing'}`); }
else if (cmd === 'read' && a) { const l = await s.list(a.toLowerCase()); if (!l.length) console.log('Empty'); for (const { id } of l) { const m = await s.get(a.toLowerCase(), id); console.log(safe(`\n--- ${new Date(m.at).toISOString()}  ${m.from.address}\n${m.subject}\n\n${m.text.slice(0, 3000)}`)); } }
else if (cmd === 'clear' && a) console.log(`Deleted ${await s.clear(a.toLowerCase())}`);
else if ((cmd === 'block' || cmd === 'unblock') && kinds.includes(a) && b) { await s[cmd](a, b); if (cmd === 'block' && a === 'inbox') await s.clear(b.toLowerCase()); console.log(`${cmd}ed ${a} ${b}`); }
else console.log(help);
await s.close();
