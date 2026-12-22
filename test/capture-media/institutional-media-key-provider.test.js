import test from "node:test";
import assert from "node:assert/strict";
import {
  assertInstitutionalKeyServicePort,
  createInstitutionalMediaKeyProvider
} from "../../src/capture-media/institutional-media-key-provider.js";

const keyA = Buffer.alloc(32, 0x31);
const keyB = Buffer.alloc(32, 0x62);

test("institutional key provider resolves active and historical key versions", async () => {
  const calls = [];
  const service = {
    async getActiveDataKey(request) {
      calls.push(["active", request]);
      return { keyId: "hospital-kek-v2", key: keyB, algorithm: request.algorithm };
    },
    async getDataKey(request) {
      calls.push(["historical", request]);
      return { keyId: request.keyId, key: keyA, algorithm: request.algorithm };
    }
  };
  const provider = createInstitutionalMediaKeyProvider({ service });
  const active = await provider.getActiveKey();
  assert.equal(active.keyId, "hospital-kek-v2");
  assert.deepEqual(active.key, keyB);
  assert.deepEqual(await provider.getKey("hospital-kek-v1"), keyA);
  assert.equal(calls[0][1].purpose, "capture-media");
  assert.equal(calls[1][1].algorithm, "AES-256-GCM");
});

test("institutional key provider has no local fallback and rejects invalid key material", async () => {
  assert.throws(
    () => assertInstitutionalKeyServicePort(null),
    error => error.code === "MEDIA_KEY_SERVICE_NOT_CONFIGURED" && error.status === 503
  );
  const invalid = createInstitutionalMediaKeyProvider({
    service: {
      async getActiveDataKey() { return { keyId: "test-v1", key: Buffer.alloc(16) }; },
      async getDataKey() { return { keyId: "test-v1", key: Buffer.alloc(16) }; }
    }
  });
  await assert.rejects(invalid.getActiveKey(), error => error.code === "MEDIA_KEY_UNAVAILABLE");
});

test("institutional historical key lookup rejects key identifier substitution", async () => {
  const provider = createInstitutionalMediaKeyProvider({
    service: {
      async getActiveDataKey() { return { keyId: "hospital-v2", key: keyB }; },
      async getDataKey() { return { keyId: "hospital-v3", key: keyA }; }
    }
  });
  await assert.rejects(
    provider.getKey("hospital-v1"),
    error => error.code === "MEDIA_KEY_UNAVAILABLE"
  );
});
