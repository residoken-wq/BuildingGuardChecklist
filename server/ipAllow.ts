import net from 'net';
import type { Request } from 'express';

/** Max entries per user — keeps the list readable and the check cheap. */
const MAX_ENTRIES = 50;

/** "::ffff:1.2.3.4" -> "1.2.3.4"; strips IPv6 zone ids. */
export function normalizeIp(raw: string | undefined | null): string {
  let ip = String(raw || '').trim();
  if (ip.startsWith('::ffff:') && net.isIPv4(ip.slice(7))) ip = ip.slice(7);
  const zone = ip.indexOf('%');
  if (zone > 0) ip = ip.slice(0, zone);
  return ip;
}

/** Client IP as seen through the reverse proxy (see TRUST_PROXY in server/index.ts). */
export function getClientIp(req: Request): string {
  return normalizeIp(req.ip || req.socket?.remoteAddress);
}

export interface ParsedAllowList {
  /** Canonical, de-duplicated entries joined by ", " — what we store. */
  normalized: string;
  entries: string[];
  invalid: string[];
}

/** Accepts IPs and CIDR ranges (IPv4/IPv6) separated by commas, spaces, semicolons or new lines. */
export function parseAllowList(text: unknown): ParsedAllowList {
  const tokens = String(typeof text === 'string' ? text : '')
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const entries: string[] = [];
  const invalid: string[] = [];
  for (const token of tokens) {
    const entry = canonicalEntry(token);
    if (!entry) invalid.push(token);
    else if (!entries.includes(entry)) entries.push(entry);
  }
  if (entries.length > MAX_ENTRIES) invalid.push(`(tối đa ${MAX_ENTRIES} mục)`);
  return { normalized: entries.join(', '), entries, invalid };
}

function canonicalEntry(token: string): string | null {
  const [addrRaw, prefixRaw, extra] = token.split('/');
  if (extra !== undefined) return null;
  const addr = normalizeIp(addrRaw);
  const family = net.isIP(addr);
  if (!family) return null;
  if (prefixRaw === undefined) return addr;
  if (!/^\d{1,3}$/.test(prefixRaw)) return null;
  const prefix = Number(prefixRaw);
  if (prefix > (family === 4 ? 32 : 128)) return null;
  return `${addr}/${prefix}`;
}

/** Empty list = no restriction. */
export function isIpAllowed(allowList: string | null | undefined, clientIp: string): boolean {
  const { entries } = parseAllowList(allowList || '');
  if (entries.length === 0) return true;
  const ip = normalizeIp(clientIp);
  const family = net.isIP(ip);
  if (!family) return false;

  const list = new net.BlockList();
  for (const entry of entries) {
    const [addr, prefix] = entry.split('/');
    const type = net.isIP(addr) === 6 ? 'ipv6' : 'ipv4';
    if (prefix === undefined) list.addAddress(addr, type);
    else list.addSubnet(addr, Number(prefix), type);
  }
  return list.check(ip, family === 6 ? 'ipv6' : 'ipv4');
}

/** Emergency switch (env IP_ALLOWLIST_DISABLED=true) in case an admin locks everyone out. */
export function isAllowListEnforced(): boolean {
  return String(process.env.IP_ALLOWLIST_DISABLED || '').toLowerCase() !== 'true';
}
