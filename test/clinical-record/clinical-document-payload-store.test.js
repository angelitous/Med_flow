import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createEncryptedFilesystemClinicalDocumentPayloadStore } from "../../src/clinical-record/clinical-document-payload-store.js";

const keyV1 = Buffer.alloc(32, 0x31);
const keyV2 = Buffer.alloc(32, 0x72);
const content = Object.freeze({
  synthetic_fixture: true,
  fixture_id: "MEDFLOW-SYNTHETIC-CLINICAL-NOTE-001",
  document: {
    sections: [
      { code: "hpi", text: "Synthetic history of present illness." },
      { code: "assessment", text: "Synthetic assessment for integration testing." }
    ]
  }
});
const bytes = Buffer.from(JSON.stringify(content));

async function temporaryStore(t, { activeKey = keyV1, keys = { "test-key-v1": keyV1 } } = {}) {
  const rootDirectory = await mkdtemp(join(tmpdir(), "medflow-clinical-payload-"));
  t.after(() => rm(rootDirectory, { recursive: true, force: true }));
  const store = createEncryptedFilesystemClinicalDocumentPayloadStore({
    rootDirectory,
    keyProvider: {
      async getActiveKey() { return { keyId: activeKey === keyV2 ? "test-key-v2" : "test-key-v1", key: activeKey }; },
      async getKey(keyId) { return keys[keyId]; }
    }
  });
  return { store, rootDirectory };
}

test("clinical payload store encrypts synthetic JSON at rest and verifies exact object receipt", async t => {
  const { store, rootDirectory } = await temporaryStore(t);
  const objectId = randomUUID();
  const receipt = await store.put({ objectId, bytes });
  assert.equal(receipt.object_id, objectId);
  assert.equal(receipt.media_type, "application/json");
  assert.equal(receipt.storage_provider, "filesystem.aes256gcm.clinical");
  assert.equal(receipt.byte_size, bytes.length);
  assert.equal(receipt.encryption_key_id, "test-key-v1");

  const filePath = join(rootDirectory, objectId.slice(0, 2), objectId + ".mfcln");
  const encrypted = await readFile(filePath);
  assert.equal(encrypted.includes(Buffer.from("Synthetic history of present illness")), false);
  assert.equal(encrypted.includes(Buffer.from(content.fixture_id)), false);

  const stored = await store.get(objectId);
  assert.deepEqual(stored.bytes, bytes);
  assert.equal(stored.metadata.sha256, receipt.sha256);
  await store.delete(objectId);
  await assert.rejects(store.get(objectId), error => error.code === "CLINICAL_PAYLOAD_NOT_FOUND");
});

test("clinical payload store supports historical keys and rejects missing keys closed", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-clinical-key-rotation-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const keys = { "test-key-v1": keyV1, "test-key-v2": keyV2 };
  const writer = createEncryptedFilesystemClinicalDocumentPayloadStore({
    rootDirectory: root,
    keyProvider: {
      async getActiveKey() { return { keyId: "test-key-v2", key: keyV2 }; },
      async getKey(id) { return keys[id]; }
    }
  });
  const objectId = randomUUID();
  await writer.put({ objectId, bytes });
  const reader = createEncryptedFilesystemClinicalDocumentPayloadStore({
    rootDirectory: root,
    keyProvider: {
      async getActiveKey() { return { keyId: "test-key-v2", key: keyV2 }; },
      async getKey(id) { return id === "test-key-v1" ? keyV1 : undefined; }
    }
  });
  await assert.rejects(reader.get(objectId), error => error.code === "CLINICAL_PAYLOAD_KEY_UNAVAILABLE");
});

test("clinical payload store refuses non-synthetic payloads and invalid sizes", async t => {
  const { store } = await temporaryStore(t);
  await assert.rejects(
    store.put({ objectId: randomUUID(), bytes: Buffer.from(JSON.stringify({ ...content, synthetic_fixture: false })) }),
    error => error.code === "SYNTHETIC_CLINICAL_PAYLOAD_REQUIRED"
  );
  await assert.rejects(
    store.put({ objectId: randomUUID(), bytes: Buffer.from("{") }),
    error => error.code === "INVALID_CLINICAL_PAYLOAD"
  );
  assert.throws(() => createEncryptedFilesystemClinicalDocumentPayloadStore({
    rootDirectory: "/tmp/medflow-invalid",
    keyProvider: { getActiveKey() {}, getKey() {} },
    maxBytes: 70000
  }), /maxBytes/);
});

test("clinical payload store detects envelope tampering before returning plaintext", async t => {
  const { store, rootDirectory } = await temporaryStore(t);
  const objectId = randomUUID();
  await store.put({ objectId, bytes });
  const filePath = join(rootDirectory, objectId.slice(0, 2), objectId + ".mfcln");
  const encrypted = await readFile(filePath);
  encrypted[encrypted.length - 1] ^= 0x01;
  await writeFile(filePath, encrypted, { mode: 0o600 });
  await assert.rejects(
    store.get(objectId),
    error => error.code === "CLINICAL_PAYLOAD_AUTHENTICATION_FAILED"
  );
});
