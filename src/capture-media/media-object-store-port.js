const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export const MEDIA_ALLOWED_TYPES = Object.freeze([
  "application/pdf",
  "image/jpeg",
  "image/png"
]);

/**
 * Validate the provider-neutral storage port used by Capture application services.
 * Implementations must never expose filesystem paths or public object URLs.
 */
export function assertMediaObjectStorePort(store) {
  if (!store || typeof store !== "object") {
    throw new TypeError("A media object store adapter is required");
  }
  for (const method of ["put", "get", "delete"]) {
    if (typeof store[method] !== "function") {
      throw new TypeError(`Media object store must implement ${method}()`);
    }
  }
  return store;
}

/**
 * Validate the minimal, non-content receipt persisted by a future Capture manifest.
 * The receipt deliberately excludes filenames, patient identifiers and object paths.
 */
export function assertMediaObjectReceipt(receipt) {
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
    throw new TypeError("A media object receipt is required");
  }
  const {
    object_id: objectId,
    storage_provider: storageProvider,
    storage_version: storageVersion,
    sha256,
    byte_size: byteSize,
    media_type: mediaType,
    encryption_key_id: encryptionKeyId
  } = receipt;

  if (typeof objectId !== "string" || !UUID_PATTERN.test(objectId)) {
    throw new TypeError("object_id must be a UUID");
  }
  if (typeof storageProvider !== "string" || !/^[a-z][a-z0-9._-]{1,63}$/.test(storageProvider)) {
    throw new TypeError("storage_provider is invalid");
  }
  if (!Number.isInteger(storageVersion) || storageVersion < 1) {
    throw new TypeError("storage_version must be a positive integer");
  }
  if (typeof sha256 !== "string" || !SHA256_PATTERN.test(sha256)) {
    throw new TypeError("sha256 must be a lowercase SHA-256 digest");
  }
  if (!Number.isInteger(byteSize) || byteSize < 1) {
    throw new TypeError("byte_size must be a positive integer");
  }
  if (!MEDIA_ALLOWED_TYPES.includes(mediaType)) {
    throw new TypeError("media_type is not supported");
  }
  if (typeof encryptionKeyId !== "string" || !KEY_ID_PATTERN.test(encryptionKeyId)) {
    throw new TypeError("encryption_key_id is invalid");
  }

  return Object.freeze({
    object_id: objectId,
    storage_provider: storageProvider,
    storage_version: storageVersion,
    sha256,
    byte_size: byteSize,
    media_type: mediaType,
    encryption_key_id: encryptionKeyId
  });
}
