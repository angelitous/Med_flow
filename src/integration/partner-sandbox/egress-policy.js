import { createHash } from "node:crypto";
import { BlockList, isIP } from "node:net";
import { lookup as dnsLookup } from "node:dns";

const MAX_DNS_ADDRESSES = 32;
const MAX_POLICY_CIDRS = 64;
const HARD_BLOCKED_RANGES = [
  ["0.0.0.0", 8, "ipv4"], ["100.64.0.0", 10, "ipv4"],
  ["169.254.0.0", 16, "ipv4"], ["192.0.0.0", 24, "ipv4"],
  ["192.0.2.0", 24, "ipv4"], ["192.88.99.0", 24, "ipv4"],
  ["198.18.0.0", 15, "ipv4"], ["198.51.100.0", 24, "ipv4"],
  ["203.0.113.0", 24, "ipv4"], ["224.0.0.0", 4, "ipv4"],
  ["240.0.0.0", 4, "ipv4"], ["::", 128, "ipv6"],
["64:ff9b:1::", 48, "ipv6"],
  ["64:ff9b::", 96, "ipv6"], ["100::", 64, "ipv6"],
  ["2001::", 23, "ipv6"], ["2001:db8::", 32, "ipv6"],
  ["2002::", 16, "ipv6"], ["fe80::", 10, "ipv6"],
  ["fec0::", 10, "ipv6"], ["ff00::", 8, "ipv6"]
];

function egressError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}
function makeBlockList(entries) {
  const block = new BlockList();
  for (const [address, prefix, family] of entries) block.addSubnet(address, prefix, family);
  return block;
}
const hardBlocked = makeBlockList(HARD_BLOCKED_RANGES);
// Keep this in a separate IPv6-only list. In Node's mixed-family BlockList,
// ::ffff:0:0/96 can otherwise match ordinary IPv4 checks as well.
const ipv4MappedIpv6Blocked = makeBlockList([["::ffff:0:0", 96, "ipv6"]]);
const loopbackBlocked = makeBlockList([["127.0.0.0", 8, "ipv4"], ["::1", 128, "ipv6"]]);
function familyName(family) { return family === 4 ? "ipv4" : "ipv6"; }

function parseAllowedCidr(value) {
  if (typeof value !== "string" || value.length > 80 || value.trim() !== value) {
    throw egressError("MTLS_EGRESS_POLICY_REJECTED", "The institutional egress policy contains an invalid CIDR entry");
  }
  const pieces = value.split("/");
  if (pieces.length !== 2 || !/^(?:0|[1-9][0-9]{0,2})$/.test(pieces[1])) {
    throw egressError("MTLS_EGRESS_POLICY_REJECTED", "Institutional destination entries must use explicit CIDR notation");
  }
  const family = isIP(pieces[0]);
  const prefix = Number(pieces[1]);
  const maxPrefix = family === 4 ? 32 : 128;
  const minimumPrefix = family === 4 ? 24 : 64;
  if (!family || prefix < minimumPrefix || prefix > maxPrefix) {
    throw egressError("MTLS_EGRESS_POLICY_REJECTED", "Institutional destination CIDRs must be host routes or narrowly scoped subnets (/24 or narrower for IPv4; /64 or narrower for IPv6)");
  }
  const block = new BlockList();
  try { block.addSubnet(pieces[0], prefix, familyName(family)); }
  catch { throw egressError("MTLS_EGRESS_POLICY_REJECTED", "The institutional egress policy contains an invalid network"); }
  return Object.freeze({ source: pieces[0].toLowerCase() + "/" + prefix, family, block });
}
function isHardBlocked(address, { allowLoopbackForTests = false } = {}) {
  const family = isIP(address);
  if (!family) return true;
  // Reject all IPv4-mapped IPv6 forms. This list is checked only for IPv6
  // addresses to avoid Node BlockList cross-family false positives.
  if (family === 6 && ipv4MappedIpv6Blocked.check(address, "ipv6")) return true;
  if (hardBlocked.check(address, familyName(family))) return true;
  return !allowLoopbackForTests && loopbackBlocked.check(address, familyName(family));
}
function addressMatchesPolicy(address, entries) {
  const family = isIP(address);
  if (!family) return false;
  return entries.some(entry => entry.family === family && entry.block.check(address, familyName(family)));
}
function resolveAll(hostname, lookup, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, addresses) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(egressError("MTLS_DNS_RESOLUTION_FAILED", "The approved partner hostname could not be resolved"));
      else resolve(addresses);
    };
    const timer = setTimeout(() => finish(new Error("DNS resolution timeout")), timeoutMs);
    try { lookup(hostname, { all: true, verbatim: true }, finish); }
    catch { finish(new Error("DNS resolver failed")); }
  });
}

/** Resolves A and AAAA once, validates every result, and returns the immutable set for the HTTPS lookup callback. */
export async function resolvePinnedPartnerAddresses({
  hostname, lookup = dnsLookup, allowedCidrs, timeoutMs = 5000, allowLoopbackForTests = false
}) {
  if (typeof hostname !== "string" || hostname.length > 253 ||
      hostname !== hostname.toLowerCase() || isIP(hostname) !== 0 || typeof lookup !== "function") {
    throw egressError("MTLS_EGRESS_POLICY_REJECTED", "The partner destination hostname or resolver is invalid");
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 250 || timeoutMs > 30000) {
    throw egressError("MTLS_EGRESS_POLICY_REJECTED", "The partner DNS resolution deadline is outside the allowed range");
  }
  if (!Array.isArray(allowedCidrs) || allowedCidrs.length < 1 || allowedCidrs.length > MAX_POLICY_CIDRS) {
    throw egressError("MTLS_EGRESS_POLICY_REJECTED", "An explicit institution-approved destination CIDR policy is required");
  }
  const parsedPolicy = allowedCidrs.map(parseAllowedCidr);
  const normalizedPolicy = [...new Set(parsedPolicy.map(entry => entry.source))].sort();
  const policyHash = createHash("sha256").update(JSON.stringify(normalizedPolicy)).digest("hex");
  const answer = await resolveAll(hostname, lookup, timeoutMs);
  if (!Array.isArray(answer) || answer.length < 1 || answer.length > MAX_DNS_ADDRESSES) {
    throw egressError("MTLS_DNS_RESOLUTION_FAILED", "The partner hostname returned no usable or too many DNS addresses");
  }
  const unique = new Map();
  for (const record of answer) {
    const address = record?.address;
    const family = isIP(address || "");
    if (!family || record.family !== family) {
      throw egressError("MTLS_DNS_RESOLUTION_FAILED", "The DNS resolver returned a malformed address record");
    }
    unique.set(family + ":" + address.toLowerCase(), Object.freeze({ address, family }));
  }
  const addresses = [...unique.values()];
  if (!addresses.length) throw egressError("MTLS_DNS_RESOLUTION_FAILED", "The partner hostname returned no usable DNS addresses");
  for (const record of addresses) {
    if (isHardBlocked(record.address, { allowLoopbackForTests })) {
      throw egressError("MTLS_EGRESS_POLICY_REJECTED", "The partner hostname resolved to a prohibited special-purpose destination");
    }
    if (!addressMatchesPolicy(record.address, parsedPolicy)) {
      throw egressError("MTLS_EGRESS_POLICY_REJECTED", "At least one partner A/AAAA answer is outside the institution-approved destination CIDRs");
    }
  }
  const addressSetHash = createHash("sha256")
    .update(JSON.stringify(addresses.map(item => item.family + ":" + item.address.toLowerCase()).sort())).digest("hex");
  return Object.freeze({
    addresses: Object.freeze(addresses),
    networkPolicySha256: policyHash,
    destinationAddressSetSha256: addressSetHash
  });
}

/** Returns only the validated DNS snapshot; it never performs a second DNS query. */
export function createPinnedDnsLookup(expectedHostname, pinnedAddresses) {
  const hostname = String(expectedHostname || "").toLowerCase();
  if (!hostname || !Array.isArray(pinnedAddresses) || pinnedAddresses.length < 1) {
    throw egressError("MTLS_EGRESS_POLICY_REJECTED", "A validated DNS snapshot is required for a pinned connection");
  }
  return (requestedHostname, options, callback) => {
    if (String(requestedHostname || "").toLowerCase() !== hostname) {
      callback(egressError("MTLS_EGRESS_POLICY_REJECTED", "The HTTPS client attempted to resolve a hostname outside its pinned destination"));
      return;
    }
    const family = Number(options?.family || 0);
    const selected = pinnedAddresses.filter(record => family === 0 || record.family === family);
    if (!selected.length) {
      callback(egressError("MTLS_EGRESS_POLICY_REJECTED", "The pinned DNS snapshot does not contain the requested address family"));
      return;
    }
    if (options?.all) callback(null, selected.map(record => ({ address: record.address, family: record.family })));
    else callback(null, selected[0].address, selected[0].family);
  };
}
export function isPinnedSocketAddress(remoteAddress, pinnedAddresses) {
  const family = isIP(remoteAddress || "");
  if (!family || !Array.isArray(pinnedAddresses)) return false;
  const peers = new BlockList();
  for (const record of pinnedAddresses) peers.addAddress(record.address, familyName(record.family));
  return peers.check(remoteAddress, familyName(family));
}
