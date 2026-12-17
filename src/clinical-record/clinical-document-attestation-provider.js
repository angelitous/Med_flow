const TOKEN = /^[A-Za-z0-9._:-]{8,256}$/;
const CODE = /^[a-z][a-z0-9._-]{1,63}$/;
const KEY_ID = /^[A-Za-z0-9._-]{1,64}$/;
const SHA256 = /^[a-f0-9]{64}$/;

export function assertClinicalDocumentAttestationProvider(provider) {
  if (
    !provider || typeof provider !== "object" ||
    typeof provider.attestRevision !== "function" ||
    typeof provider.verifyAttestation !== "function" ||
    typeof provider.providerCode !== "string" || !CODE.test(provider.providerCode) ||
    provider.institutionApproved !== true
  ) {
    throw new TypeError("An institution-approved clinical document attestation provider is required");
  }
  return provider;
}

export async function obtainVerifiedClinicalAttestation(provider, request) {
  const trustedProvider = assertClinicalDocumentAttestationProvider(provider);
  const receipt = await trustedProvider.attestRevision(Object.freeze({ ...request }));
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
    throw Object.assign(new Error("Attestation provider returned no receipt"), {
      status: 503, code: "CLINICAL_ATTESTATION_UNAVAILABLE"
    });
  }

  const verification = await trustedProvider.verifyAttestation(Object.freeze({
    receipt,
    expected: Object.freeze({
      documentId: request.documentId,
      revisionId: request.revisionId,
      revisionNumber: request.revisionNumber,
      revisionSha256: request.revisionSha256,
      actorIssuer: request.actorIssuer,
      actorSubject: request.actorSubject,
      purposeCode: request.purposeCode
    })
  }));

  if (
    !verification || verification.verified !== true ||
    verification.providerCode !== trustedProvider.providerCode ||
    typeof verification.receiptRef !== "string" || !TOKEN.test(verification.receiptRef) ||
    typeof verification.providerKeyId !== "string" || !KEY_ID.test(verification.providerKeyId) ||
    typeof verification.credentialRef !== "string" || !TOKEN.test(verification.credentialRef) ||
    typeof verification.receiptSha256 !== "string" || !SHA256.test(verification.receiptSha256) ||
    !(verification.signedAt instanceof Date) || Number.isNaN(verification.signedAt.getTime()) ||
    !(verification.verifiedAt instanceof Date) || Number.isNaN(verification.verifiedAt.getTime())
  ) {
    throw Object.assign(new Error("Clinical document attestation could not be cryptographically verified"), {
      status: 503, code: "CLINICAL_ATTESTATION_UNVERIFIED"
    });
  }

  return Object.freeze({
    providerCode: verification.providerCode,
    receiptRef: verification.receiptRef,
    providerKeyId: verification.providerKeyId,
    credentialRef: verification.credentialRef,
    receiptSha256: verification.receiptSha256,
    signedAt: verification.signedAt,
    verifiedAt: verification.verifiedAt
  });
}
