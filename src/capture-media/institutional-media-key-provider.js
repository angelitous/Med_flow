const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Institution-owned key service contract. Implementations must resolve active
 * and historical 256-bit data keys from an approved KMS/HSM-backed key service.
 * This package intentionally includes no local-file, environment-variable or
 * hard-coded key fallback.
 */
export function assertInstitutionalKeyServicePort(service) {
  if (!service || typeof service.getActiveDataKey !== "function" ||
      typeof service.getDataKey !== "function") {
    const error = new Error("An institution-managed KMS/HSM data-key service is required");
    error.code = "MEDIA_KEY_SERVICE_NOT_CONFIGURED";
    error.status = 503;
    throw error;
  }
  return service;
}

function normalizeKeyRecord(record, expectedKeyId) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    const error = new Error("Institutional key service returned an invalid key record");
    error.code = "MEDIA_KEY_UNAVAILABLE";
    error.status = 503;
    throw error;
  }
  if (typeof record.keyId !== "string" || !KEY_ID_PATTERN.test(record.keyId) ||
      (expectedKeyId && record.keyId !== expectedKeyId) ||
      !Buffer.isBuffer(record.key) && !(record.key instanceof Uint8Array) ||
      record.key.byteLength !== 32 ||
      (record.algorithm !== undefined && record.algorithm !== "AES-256-GCM")) {
    const error = new Error("Institutional key service returned an invalid or mismatched AES-256 key");
    error.code = "MEDIA_KEY_UNAVAILABLE";
    error.status = 503;
    throw error;
  }
  return Object.freeze({
    keyId: record.keyId,
    key: Buffer.from(record.key)
  });
}

/**
 * Adapter to the existing encrypted filesystem/object-store keyProvider contract.
 * The injected service is the only key source; old key IDs remain resolvable
 * through getDataKey for as long as institutional retention requires.
 */
export function createInstitutionalMediaKeyProvider({ service, purpose = "capture-media" } = {}) {
  assertInstitutionalKeyServicePort(service);
  if (typeof purpose !== "string" || !/^[a-z][a-z0-9._-]{1,63}$/.test(purpose)) {
    throw new TypeError("A valid institutional key purpose is required");
  }

  return Object.freeze({
    async getActiveKey() {
      try {
        return normalizeKeyRecord(
          await service.getActiveDataKey({ purpose, algorithm: "AES-256-GCM" })
        );
      } catch (error) {
        if (error.code === "MEDIA_KEY_UNAVAILABLE") throw error;
        const unavailable = new Error("Institutional active media key is unavailable");
        unavailable.code = "MEDIA_KEY_UNAVAILABLE";
        unavailable.status = 503;
        throw unavailable;
      }
    },
    async getKey(keyId) {
      if (typeof keyId !== "string" || !KEY_ID_PATTERN.test(keyId)) {
        const error = new Error("Requested media key identifier is invalid");
        error.code = "MEDIA_KEY_UNAVAILABLE";
        error.status = 503;
        throw error;
      }
      try {
        const record = await service.getDataKey({
          purpose,
          keyId,
          algorithm: "AES-256-GCM"
        });
        return normalizeKeyRecord(record, keyId).key;
      } catch (error) {
        if (error.code === "MEDIA_KEY_UNAVAILABLE") throw error;
        const unavailable = new Error("Requested historical media key is unavailable");
        unavailable.code = "MEDIA_KEY_UNAVAILABLE";
        unavailable.status = 503;
        throw unavailable;
      }
    }
  });
}
