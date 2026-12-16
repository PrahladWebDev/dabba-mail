// Checks whether a mail really comes from the domain it shows, using SPF, DKIM and DMARC.
// The answer is only shown as a hint. A mail is never refused or hidden because of it.
import { promises as dns } from 'node:dns';
import { authenticate } from 'mailauth';

const resolver = new dns.Resolver({ timeout: 2000, tries: 2 });
const lookup = (name, type) => resolver.resolve(name, type);
const word = (v) => (typeof v === 'string' && /^[a-z]{1,12}$/.test(v) ? v : 'none');
const UNKNOWN = { status: 'unknown', domain: '', spf: 'none', dkim: 'none', dmarc: 'none', policy: 'none' };

/**
 * verified    the sending domain proves it sent this mail
 * fake        the domain's own DMARC rule says to reject or quarantine this mail
 * unverified  no proof either way
 * unknown     the check could not finish, for example because DNS was slow
 */
export async function checkSender(raw, { ip, helo, mailFrom, shownAddress, mta, resolve = lookup, timeoutMs = 6000 }) {
  const shown = String(shownAddress || '').split('@').pop().toLowerCase();
  if (!shown.includes('.')) return { ...UNKNOWN, status: 'unverified' };
  let timer;
  try {
    const r = await Promise.race([
      authenticate(raw, { ip: String(ip || '').replace(/^::ffff:/i, ''), helo: helo || undefined, sender: mailFrom || '', mta, resolver: resolve, maxSignatures: 5, disableArc: true, disableBimi: true }),
      new Promise((_, no) => { timer = setTimeout(() => no(new Error('timeout')), timeoutMs); })
    ]);
    const keys = r.dkim?.results || [], good = keys.filter((k) => k.status?.result === 'pass');
    const spf = word(r.spf?.status?.result), dmarc = word(r.dmarc?.status?.result), policy = word(r.dmarc?.policy || r.dmarc?.p);
    const out = { domain: shown, spf, dkim: good.length ? 'pass' : word(keys[0]?.status?.result), dmarc, policy };
    // A signature that covers only part of the body proves nothing about the rest.
    const whole = good.some((k) => k.status.aligned && !k.status.underSized);
    const bySpf = spf === 'pass' && !!mailFrom && String(r.spf.domain || '').toLowerCase() === shown;
    const sameDomain = !r.dmarc?.domain || shown === r.dmarc.domain || shown.endsWith(`.${r.dmarc.domain}`);      // what we show is what was checked
    const spfByDmarc = dmarc === 'pass' && !!r.dmarc.alignment?.spf?.result;
    if (sameDomain && dmarc !== 'fail' && (whole || bySpf || spfByDmarc)) return { status: 'verified', ...out };
    if (dmarc === 'fail' && (policy === 'reject' || policy === 'quarantine')) return { status: 'fake', ...out };
    if ([spf, dmarc, ...keys.map((k) => k.status?.result)].includes('temperror')) return { status: 'unknown', ...out };
    return { status: 'unverified', ...out };
  } catch { return { ...UNKNOWN, domain: shown }; }
  finally { clearTimeout(timer); }
}
