import test from "node:test";
import assert from "node:assert/strict";
import {
  assertClinicalDocumentAttestationProvider,
  obtainVerifiedClinicalAttestation
} from "../../src/clinical-record/clinical-document-attestation-provider.js";

const request = {
  documentId: "2aebcf4a-f790-4c29-a036-6f39de8d77e3",
  revisionId: "7f78f970-3a2c-4b64-aab5-d80ef0f5a7e0",
  revisionNumber: 1,
  revisionSha256: "a".repeat(64),
  actorIssuer: "https://id.example.test/",
  actorSubject: "synthetic-clinician-001",
  purposeCode: "treatment",
  facilityId: "5aebcf4a-f790-4c29-a036-6f39de8d77e3",
  tenantId: "6aebcf4a-f790-4c29-a036-6f39de8d77e3"
};

function provider(overrides = {}) {
  return {
    providerCode: "institutional.pki.test",
    institutionApproved: true,
    async attestRevision(input) {
      assert.equal(input.revisionSha256, request.revisionSha256);
      return { opaqueReceipt: "synthetic-receipt-0001" };
    },
    async verifyAttestation() {
      return {
        verified: true,
        providerCode: "institutional.pki.test",
        receiptRef: "receipt:synthetic:0001",
        providerKeyId: "institution-key-v1",
        credentialRef: "credential:synthetic:clinician-001",
        receiptSha256: "b".repeat(64),
        signedAt: new Date("2026-12-17T12:00:00.000Z"),
        verifiedAt: new Date("2026-12-17T12:00:01.000Z")
      };
    },
    ...overrides
  };
}

test("attestation provider must be institution-approved and implement verify + attest", () => {
  assert.throws(() => assertClinicalDocumentAttestationProvider(null), /institution-approved/);
  assert.throws(() => assertClinicalDocumentAttestationProvider(provider({ institutionApproved: false })), /institution-approved/);
  assert.throws(() => assertClinicalDocumentAttestationProvider({ providerCode: "institutional.pki.test" }), /institution-approved/);
});

test("clinical revision attestation is returned only after provider verification", async () => {
  const receipt = await obtainVerifiedClinicalAttestation(provider(), request);
  assert.equal(receipt.providerCode, "institutional.pki.test");
  assert.equal(receipt.receiptSha256, "b".repeat(64));
  assert.equal(receipt.providerKeyId, "institution-key-v1");
  assert.equal(receipt.credentialRef, "credential:synthetic:clinician-001");
});

test("unverified, mismatched or malformed attestation receipts fail closed", async () => {
  await assert.rejects(
    obtainVerifiedClinicalAttestation(provider({
      async verifyAttestation() { return { verified: false }; }
    }), request),
    error => error.code === "CLINICAL_ATTESTATION_UNVERIFIED"
  );
  await assert.rejects(
    obtainVerifiedClinicalAttestation(provider({
      async verifyAttestation() {
        return {
          verified: true, providerCode: "unexpected.provider",
          receiptRef: "receipt:synthetic:0001", providerKeyId: "institution-key-v1",
          credentialRef: "credential:synthetic:clinician-001", receiptSha256: "b".repeat(64),
          signedAt: new Date(), verifiedAt: new Date()
        };
      }
    }), request),
    error => error.code === "CLINICAL_ATTESTATION_UNVERIFIED"
  );
});
