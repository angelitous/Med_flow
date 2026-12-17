import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assertMediaObjectReceipt,
  assertMediaObjectStorePort
} from "../../src/capture-media/media-object-store-port.js";
import { createEncryptedFilesystemMediaObjectStore } from "../../src/infrastructure/storage/encrypted-filesystem-media-object-store.js";

const fixture = Buffer.from(
  "%PDF-1.7\n% MEDFLOW SYNTHETIC FIXTURE ONLY\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
  "ascii"
);

async function setup(t, options = {}) {
  const root = await mkdtemp(join(tmpdir(), "medflow-media-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const keys = new Map([
    ["test-key-2026-a", Buffer.alloc(32, 0x2a)],
    ["test-key-2026-b", Buffer.alloc(32, 0x5b)]
  ]);
  let activeKeyId = "test-key-2026-a";
  const keyProvider = {
    async getActiveKey() {
      return { keyId: activeKeyId, key: keys.get(activeKeyId) };
    },
    async getKey(keyId) {
      return keys.get(keyId);
    }
  };
  const store = createEncryptedFilesystemMediaObjectStore({
    rootDirectory: root,
    keyProvider,
    maxBytes: options.maxBytes ?? 1024
  });
  return { root, keys, keyProvider, store, setActiveKey: value => { activeKeyId = value; } };
}

test("filesystem media adapter encrypts at rest and verifies bytes on retrieval", async t => {
  const { root, store } = await setup(t);
  assertMediaObjectStorePort(store);

  const receipt = await store.put({
    bytes: fixture,
    mediaType: "application/pdf",
    expectedSha256: createHash("sha256").update(fixture).digest("hex")
  });
  assertMediaObjectReceipt(receipt);
  assert.equal(receipt.byte_size, fixture.length);
  assert.equal(receipt.media_type, "application/pdf");
  assert.equal(receipt.storage_provider, "filesystem.aes256gcm");
  assert.equal(receipt.encryption_key_id, "test-key-2026-a");

  const path = join(root, receipt.object_id.slice(0, 2), receipt.object_id + ".mfc");
  const ciphertext = await readFile(path);
  assert.equal(ciphertext.includes(Buffer.from("MEDFLOW SYNTHETIC FIXTURE ONLY")), false);
  assert.equal(ciphertext.equals(fixture), false);

  const restored = await store.get(receipt.object_id);
  assert.deepEqual(restored.bytes, fixture);
  assert.equal(restored.metadata.sha256, receipt.sha256);
  assert.equal(restored.metadata.object_id, receipt.object_id);
});

test("media object adapter rejects unrecognized formats, mismatched types and oversized payloads", async t => {
  const { root, store, keyProvider } = await setup(t);

  await assert.rejects(
    store.put({ bytes: Buffer.from("not a document"), mediaType: "text/plain" }),
    error => error.code === "UNSUPPORTED_MEDIA_TYPE" && error.status === 415
  );
  await assert.rejects(
    store.put({ bytes: fixture, mediaType: "image/png" }),
    error => error.code === "MEDIA_TYPE_MISMATCH" && error.status === 415
  );

  const smallStore = createEncryptedFilesystemMediaObjectStore({
    rootDirectory: root,
    keyProvider,
    maxBytes: 64
  });
  const oversizedPdf = Buffer.concat([fixture, Buffer.alloc(128, 0x20)]);
  await assert.rejects(
    smallStore.put({ bytes: oversizedPdf, mediaType: "application/pdf" }),
    error => error.code === "MEDIA_OBJECT_TOO_LARGE" && error.status === 413
  );
});

test("media object adapter rejects a client checksum mismatch before writing", async t => {
  const { store } = await setup(t);
  await assert.rejects(
    store.put({
      bytes: fixture,
      mediaType: "application/pdf",
      expectedSha256: "0".repeat(64)
    }),
    error => error.code === "MEDIA_CHECKSUM_MISMATCH" && error.status === 400
  );
});

test("authenticated encryption detects ciphertext tampering", async t => {
  const { root, store } = await setup(t);
  const receipt = await store.put({ bytes: fixture, mediaType: "application/pdf" });
  const path = join(root, receipt.object_id.slice(0, 2), receipt.object_id + ".mfc");
  const envelope = await readFile(path);
  envelope[envelope.length - 1] ^= 0x01;
  await writeFile(path, envelope);

  await assert.rejects(
    store.get(receipt.object_id),
    error => error.code === "MEDIA_OBJECT_AUTHENTICATION_FAILED" && error.status === 500
  );
});

test("versioned key identifiers keep prior objects readable after key rotation", async t => {
  const { store, setActiveKey } = await setup(t);
  const first = await store.put({ bytes: fixture, mediaType: "application/pdf" });
  setActiveKey("test-key-2026-b");
  const second = await store.put({ bytes: fixture, mediaType: "application/pdf" });

  assert.equal(first.encryption_key_id, "test-key-2026-a");
  assert.equal(second.encryption_key_id, "test-key-2026-b");
  assert.deepEqual((await store.get(first.object_id)).bytes, fixture);
  assert.deepEqual((await store.get(second.object_id)).bytes, fixture);
});

test("media object identifiers are opaque UUIDs and deletion removes the stored object", async t => {
  const { store } = await setup(t);
  const receipt = await store.put({ bytes: fixture, mediaType: "application/pdf" });
  assert.match(receipt.object_id, /^[0-9a-f-]{36}$/i);
  assert.ok(!receipt.object_id.includes("/"));

  await assert.rejects(
    store.get("../outside"),
    error => error.code === "INVALID_MEDIA_OBJECT_ID" && error.status === 400
  );
  assert.deepEqual(await store.delete(receipt.object_id), {
    object_id: receipt.object_id,
    deleted: true
  });
  await assert.rejects(
    store.get(receipt.object_id),
    error => error.code === "MEDIA_OBJECT_NOT_FOUND" && error.status === 404
  );
});

test("provided object identifiers make writes idempotent and prevent content replacement", async t => {
  const { store } = await setup(t);
  const objectId = randomUUID();
  const first = await store.put({ objectId, bytes: fixture, mediaType: "application/pdf" });
  const replay = await store.put({ objectId, bytes: fixture, mediaType: "application/pdf" });
  assert.equal(first.object_id, objectId);
  assert.equal(replay.object_id, objectId);
  assert.equal(replay.sha256, first.sha256);
  assert.deepEqual((await store.get(objectId)).bytes, fixture);

  const replacement = Buffer.from(
    "%PDF-1.7\\nMEDFLOW SYNTHETIC FIXTURE V1 DIFFERENT\\n%%EOF\\n",
    "ascii"
  );
  await assert.rejects(
    store.put({ objectId, bytes: replacement, mediaType: "application/pdf" }),
    error => error.code === "MEDIA_OBJECT_ID_CONFLICT" && error.status === 409
  );
});

test("receipt validator rejects incomplete or unsafe storage metadata", () => {
  assert.throws(() => assertMediaObjectReceipt({ object_id: randomUUID() }), /storage_provider/);
  assert.throws(() => assertMediaObjectStorePort({ put() {} }), /get/);
});
