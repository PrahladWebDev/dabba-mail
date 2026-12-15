import { loadEnv, readConfig } from './lib/config.js';
import { MemoryStore, RedisStore } from './lib/store.js';
import { createSmtp } from './lib/smtp.js';
import { createWeb } from './lib/web.js';

loadEnv();
let config;
try { config = readConfig(); } catch (e) { console.error(`Not starting:\n- ${e.message}`); process.exit(1); }

const store = config.redis ? new RedisStore(config) : new MemoryStore(config);
try { await store.ready(); } catch (e) { console.error(`Not starting: cannot use Redis (${e.message}). Check REDIS_HOST, REDIS_PORT and REDIS_PASSWORD.`); process.exit(1); }

const web = createWeb({ config, store });
const smtp = createSmtp({ config, store, onMail: web.onMail });
web.server.on('error', (e) => { console.error(`Cannot open port ${config.webPort}: ${e.code}`); process.exit(1); });
web.server.listen(config.webPort, config.webHost, () => console.log(`Dabba Mail website: http://localhost:${config.webPort}`));
smtp.listen(config.smtpPort, config.smtpHost, () => console.log(`Receiving mail for ${config.domains.join(', ')} on port ${config.smtpPort}${config.redis ? '' : ' (memory only, mail is lost on restart)'}`));
const sweeper = setInterval(() => store.sweep().catch((e) => console.error('sweep:', e.message)), 30_000);

let closing = false;
async function stop() {
  if (closing) return; closing = true; clearInterval(sweeper);
  setTimeout(() => process.exit(0), 5000).unref();
  web.io.close(); await new Promise((ok) => smtp.close(ok)); await store.close(); process.exit(0);
}
process.on('SIGTERM', stop); process.on('SIGINT', stop);
process.on('unhandledRejection', (e) => console.error('unhandled:', e?.message || e));
