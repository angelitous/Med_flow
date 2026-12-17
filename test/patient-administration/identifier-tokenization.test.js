import test from "node:test";
import assert from "node:assert/strict";
import {
  createIdentifierKeyring,
  fingerprintIdentifier,
  loadIdentifierKeyring,
  validateIdentifierInput,
  assertIdentifierReasonCode
} from "../../src/patient-administration/identifier-tokenization.js";

const value = "MRN-0001-À";
const input = {
  tenantId: "tenant-a",
  identifierSystem: "https://hospital.example.org/mrn",
  identifierType: "mrn",
  normalizedValue: value.normalize("NFC")
};

test("identifier tokenization is deterministic, tenant-scoped and non-reversible by design", () => {
  const keyring = createIdentifierKeyring({
    keys: { v1: "a".repeat(64) },
    activeVersion: "v1"
  });
  const first = fingerprintIdentifier(input, keyring);
  const retry = fingerprintIdentifier(input, keyring);
  const otherTenant = fingerprintIdentifier({ ...input, tenantId: "tenant-b" }, keyring);
  const otherSystem = fingerprintIdentifier({ ...input, identifierSystem: "https://other.example.org/mrn" }, keyring);

  assert.equal(first.active.identifierHmac, retry.active.identifierHmac);
  assert.notEqual(first.active.identifierHmac, otherTenant.active.identifierHmac);
  assert.notEqual(first.active.identifierHmac, otherSystem.active.identifierHmac);
  assert.equal(first.active.keyVersion, "v1");
  assert.equal(JSON.stringify(first).includes(value), false);
});

test("key rotation keyring retains previous fingerprints while writing with the active key", () => {
  const oldKeyring = createIdentifierKeyring({
    keys: { v1: "a".repeat(64) },
    activeVersion: "v1"
  });
  const rotated = createIdentifierKeyring({
    keys: { v1: "a".repeat(64), v2: "b".repeat(64) },
    activeVersion: "v2"
  });
  const oldFingerprint = fingerprintIdentifier(input, oldKeyring);
  const newFingerprint = fingerprintIdentifier(input, rotated);

  assert.equal(newFingerprint.active.keyVersion, "v2");
  assert.equal(newFingerprint.fingerprints.find(item => item.keyVersion === "v1").identifierHmac,
    oldFingerprint.active.identifierHmac);
  assert.equal(newFingerprint.fingerprints.length, 2);
});

test("identifier input validation preserves source-defined case and punctuation", () => {
  const parsed = validateIdentifierInput({
    identifierSystem: input.identifierSystem,
    identifierType: "mrn",
    identifierValue: "  Ab-01/xy  ",
    sourceRecordRef: "SRC-HIS-0001"
  });
  assert.equal(parsed.normalizedValue, "Ab-01/xy");
  assert.equal(parsed.sourceRecordRef, "SRC-HIS-0001");
  assert.throws(() => validateIdentifierInput({
    identifierSystem: input.identifierSystem,
    identifierType: "mrn",
    identifierValue: "   ",
    sourceRecordRef: "SRC-HIS-0001"
  }), { code: "INVALID_IDENTIFIER_VALUE" });
  assert.throws(() => validateIdentifierInput({
    identifierSystem: "not-a-uri",
    identifierType: "mrn",
    identifierValue: "X-1",
    sourceRecordRef: "SRC-HIS-0001"
  }), { code: "INVALID_IDENTIFIER_SYSTEM" });
  assert.throws(() => validateIdentifierInput({
    identifierSystem: input.identifierSystem,
    identifierType: "unsupported",
    identifierValue: "X-1",
    sourceRecordRef: "SRC-HIS-0001"
  }), { code: "INVALID_IDENTIFIER_TYPE" });
});

test("institution HMAC key configuration is explicit and versioned", () => {
  assert.equal(loadIdentifierKeyring({}), null);
  const loaded = loadIdentifierKeyring({
    MEDFLOW_IDENTITY_HMAC_KEYS_JSON: JSON.stringify({ v3: "c".repeat(64) }),
    MEDFLOW_IDENTITY_HMAC_ACTIVE_KEY_VERSION: "v3"
  });
  assert.equal(loaded.activeVersion, "v3");
  assert.throws(() => createIdentifierKeyring({
    keys: { v1: "too-short" }, activeVersion: "v1"
  }), /32-byte hexadecimal secret/);
  assert.throws(() => assertIdentifierReasonCode("free_text"), { code: "INVALID_IDENTITY_REASON" });
});
