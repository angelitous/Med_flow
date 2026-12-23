import test from "node:test";
import assert from "node:assert/strict";
import {
  createPinnedDnsLookup, isPinnedSocketAddress, resolvePinnedPartnerAddresses
} from "../../src/integration/partner-sandbox/egress-policy.js";

function resolver(records, error = null) {
  let calls = 0;
  const lookup = (hostname, options, callback) => {
    calls += 1;
    assert.equal(hostname, "his.partner.example");
    assert.equal(options.all, true);
    assert.equal(options.verbatim, true);
    callback(error, records);
  };
  lookup.calls = () => calls;
  return lookup;
}

test("egress policy pins every A/AAAA result and hashes the destination policy", async () => {
  const lookup = resolver([
    { address: "93.184.216.34", family: 4 },
    { address: "2606:4700:4700::1111", family: 6 }
  ]);
  const pinned = await resolvePinnedPartnerAddresses({
    hostname: "his.partner.example", lookup,
    allowedCidrs: ["93.184.216.34/32", "2606:4700:4700::1111/128"]
  });
  assert.equal(lookup.calls(), 1);
  assert.equal(pinned.addresses.length, 2);
  assert.match(pinned.networkPolicySha256, /^[a-f0-9]{64}$/);
  assert.match(pinned.destinationAddressSetSha256, /^[a-f0-9]{64}$/);
  const pinnedLookup = createPinnedDnsLookup("his.partner.example", pinned.addresses);
  pinnedLookup("his.partner.example", { all: true }, (error, addresses) => {
    assert.equal(error, null);
    assert.deepEqual(addresses, [
      { address: "93.184.216.34", family: 4 },
      { address: "2606:4700:4700::1111", family: 6 }
    ]);
  });
  pinnedLookup("attacker.example", { all: true }, error => {
    assert.equal(error.code, "MTLS_EGRESS_POLICY_REJECTED");
  });
  assert.equal(lookup.calls(), 1, "the connection lookup must not perform a second DNS query");
});

test("every DNS answer must be within the institutional allowlist; mixed answers fail closed", async () => {
  const lookup = resolver([
    { address: "93.184.216.34", family: 4 }, { address: "10.10.10.10", family: 4 }
  ]);
  await assert.rejects(() => resolvePinnedPartnerAddresses({
    hostname: "his.partner.example", lookup, allowedCidrs: ["93.184.216.34/32"]
  }), error => error.code === "MTLS_EGRESS_POLICY_REJECTED");
});

test("private partner destinations are possible only when explicitly approved by the institution", async () => {
  const lookup = resolver([{ address: "10.28.4.19", family: 4 }]);
  const pinned = await resolvePinnedPartnerAddresses({
    hostname: "his.partner.example", lookup, allowedCidrs: ["10.28.4.19/32"]
  });
  assert.equal(pinned.addresses[0].address, "10.28.4.19");
});

test("metadata, link-local, multicast and documentation ranges are denied even when allowlisted", async () => {
  for (const [address, family, cidr] of [
    ["169.254.169.254", 4, "169.254.169.254/32"], ["fe80::1", 6, "fe80::1/128"],
    ["fec0::1", 6, "fec0::1/128"], ["224.0.0.1", 4, "224.0.0.1/32"],
    ["ff02::1", 6, "ff02::1/128"], ["203.0.113.10", 4, "203.0.113.10/32"]
  ]) {
    const lookup = resolver([{ address, family }]);
    await assert.rejects(() => resolvePinnedPartnerAddresses({
      hostname: "his.partner.example", lookup, allowedCidrs: [cidr]
    }), error => error.code === "MTLS_EGRESS_POLICY_REJECTED");
  }
});

test("loopback is denied in production mode and requires a test-only override", async () => {
  const lookup = resolver([{ address: "127.0.0.1", family: 4 }]);
  await assert.rejects(() => resolvePinnedPartnerAddresses({
    hostname: "his.partner.example", lookup, allowedCidrs: ["127.0.0.1/32"]
  }), error => error.code === "MTLS_EGRESS_POLICY_REJECTED");
  const synthetic = await resolvePinnedPartnerAddresses({
    hostname: "his.partner.example", lookup, allowedCidrs: ["127.0.0.1/32"], allowLoopbackForTests: true
  });
  assert.equal(synthetic.addresses[0].address, "127.0.0.1");
});

test("compressed and expanded IPv4-mapped IPv6 DNS destinations are rejected as ambiguous", async () => {
  for (const address of ["::ffff:93.184.216.34", "0:0:0:0:0:ffff:5db8:d822"]) {
    const lookup = resolver([{ address, family: 6 }]);
    await assert.rejects(() => resolvePinnedPartnerAddresses({
      hostname: "his.partner.example",
      lookup,
      allowedCidrs: [address + "/128"]
    }), error => error.code === "MTLS_EGRESS_POLICY_REJECTED");
  }
});

test("broad CIDRs and absent policies are rejected", async () => {
  const lookup = resolver([{ address: "10.1.1.5", family: 4 }]);
  for (const allowedCidrs of [[], ["0.0.0.0/0"], ["10.0.0.0/8"], ["fc00::/7"]]) {
    await assert.rejects(() => resolvePinnedPartnerAddresses({
      hostname: "his.partner.example", lookup, allowedCidrs
    }), error => error.code === "MTLS_EGRESS_POLICY_REJECTED");
  }
});

test("DNS failures are distinguished from destination policy violations", async () => {
  const lookup = resolver(null, Object.assign(new Error("resolver details"), { code: "ENOTFOUND" }));
  await assert.rejects(() => resolvePinnedPartnerAddresses({
    hostname: "his.partner.example", lookup, allowedCidrs: ["93.184.216.34/32"]
  }), error => error.code === "MTLS_DNS_RESOLUTION_FAILED");
});

test("the connected socket must be one of the already-pinned addresses", () => {
  const pinned = [
    { address: "93.184.216.34", family: 4 }, { address: "2606:4700:4700::1111", family: 6 }
  ];
  assert.equal(isPinnedSocketAddress("93.184.216.34", pinned), true);
  assert.equal(isPinnedSocketAddress("::ffff:93.184.216.34", pinned), true);
  assert.equal(isPinnedSocketAddress("10.0.0.4", pinned), false);
  assert.equal(isPinnedSocketAddress("2606:4700:4700::1111", pinned), true);
  assert.equal(isPinnedSocketAddress("::1", pinned), false);
});
