// Human-facing Warren console links (#248). A link posted to GitHub, Slack or
// the digest must open on the human's other devices, so it never names a
// loopback host: all of 127.0.0.0/8, ::1, IPv4-mapped loopback and localhost
// (any spelling), nor an unspecified address (0.0.0.0/8, ::).
import { BlockList, isIP } from 'node:net';
import { requireThat } from './contracts.js';

const LOOPBACK = new BlockList();
LOOPBACK.addSubnet('127.0.0.0', 8, 'ipv4');
LOOPBACK.addAddress('::1', 'ipv6');
LOOPBACK.addSubnet('::ffff:127.0.0.0', 104, 'ipv6');
// Unspecified addresses do not open from another device either.
LOOPBACK.addSubnet('0.0.0.0', 8, 'ipv4');
LOOPBACK.addAddress('::', 'ipv6');
LOOPBACK.addSubnet('::ffff:0.0.0.0', 104, 'ipv6');
export function isLoopbackHost(hostname) {
  // Brackets of an IPv6 literal and the DNS root dot (`localhost.`) are spelling only.
  const host = String(hostname).toLowerCase().replace(/^\[|\]$/gu, '').replace(/\.+$/u, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  const family = isIP(host);
  return family !== 0 && LOOPBACK.check(host, family === 4 ? 'ipv4' : 'ipv6');
}

const bareOrigin = url => url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password;

// The optional external console origin (host config `consoleUrl`): an HTTPS
// origin that is not loopback, such as a tailnet address. Null when unset.
export function consoleOrigin(consoleUrl) {
  if (consoleUrl === undefined || consoleUrl === null) return null;
  const url = typeof consoleUrl === 'string' && URL.canParse(consoleUrl) ? new URL(consoleUrl) : null;
  requireThat(url && url.protocol === 'https:' && bareOrigin(url) && !isLoopbackHost(url.hostname),
    'consoleUrl must be an https origin that other devices can open (no path, query or credentials, not loopback)');
  return url;
}

// The origin for human-facing page links: `consoleUrl`, else a non-loopback
// API origin, else none.
export const pageOrigin = (consoleUrl, apiOrigin) => consoleOrigin(consoleUrl) ?? (isLoopbackHost(apiOrigin.hostname) ? null : apiOrigin);
