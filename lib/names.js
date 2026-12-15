import crypto from 'node:crypto';

// These names are never public. Certificate companies email them to prove who owns a domain,
// so a stranger reading them could get a certificate for yours.
const RESERVED = new Set(['admin', 'administrator', 'webmaster', 'hostmaster', 'postmaster', 'abuse', 'security', 'root', 'ssl', 'ssladmin',
  'ssladministrator', 'sslwebmaster', 'sysadmin', 'info', 'is', 'it', 'mis', 'noc', 'support', 'noreply', 'no-reply', 'mailer-daemon', 'dns', 'www', 'ftp', 'usenet', 'news', 'uucp']);
// Mail to these two must be accepted by the rules of email. Only you can read it: npm run admin -- read abuse
const OWNER_ONLY = new Set(['postmaster', 'abuse']);

export const isReserved = (n) => RESERVED.has(n);
export const isOwnerOnly = (n) => OWNER_ONLY.has(n);

/** Turns user input into an inbox name, or null. "Rahul+shop" and "rahul" are the same inbox. */
export function cleanName(input) {
  if (typeof input !== 'string' || input.length > 100) return null;
  const n = input.trim().toLowerCase().split('+')[0];
  return /^[a-z0-9](?:[a-z0-9]|[._-](?=[a-z0-9])){2,39}$/.test(n) ? n : null;
}
/** Splits an address we may accept, or returns null. */
export function parseAddress(address, domains) {
  const at = typeof address === 'string' ? address.lastIndexOf('@') : -1;
  if (at < 1 || !domains.includes(address.slice(at + 1).toLowerCase())) return null;
  return cleanName(address.slice(0, at));
}
const A = 'quick brave calm lucky sunny misty spicy sweet royal silent clever happy rapid golden tiny bold fresh jolly neat wild'.split(' ');
const B = 'mango tiger chai lotus river kite monsoon peacock jalebi camel banyan coconut parrot saffron mogra cricket papaya comet lantern ginger'.split(' ');
export function randomName() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const tail = Array.from({ length: 7 }, () => abc[crypto.randomInt(abc.length)]).join('');
  return `${A[crypto.randomInt(A.length)]}-${B[crypto.randomInt(B.length)]}-${tail}`;
}
