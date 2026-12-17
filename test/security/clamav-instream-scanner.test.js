import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { once } from "node:events";
import { createClamAvInstreamScanner } from "../../src/infrastructure/security/clamav-instream-scanner.js";

async function fakeClamd(t, response) {
  let inspected = Buffer.alloc(0);
  const server = createServer(socket => {
    let buffer = Buffer.alloc(0);
    let mode = "command";
    let expectedChunkLength = null;
    const chunks = [];

    socket.on("data", incoming => {
      buffer = Buffer.concat([buffer, incoming]);
      while (true) {
        if (mode === "command") {
          const end = buffer.indexOf(0);
          if (end < 0) break;
          const command = buffer.subarray(0, end).toString("ascii");
          buffer = buffer.subarray(end + 1);
          if (command === "zVERSION") {
            socket.write(Buffer.from("ClamAV 1.4.2/27401\0", "ascii"));
          } else if (command === "zINSTREAM") {
            mode = "chunk-length";
          } else {
            socket.destroy(new Error("Unexpected ClamAV command"));
            return;
          }
        } else if (mode === "chunk-length") {
          if (buffer.length < 4) break;
          expectedChunkLength = buffer.readUInt32BE(0);
          buffer = buffer.subarray(4);
          if (expectedChunkLength === 0) {
            inspected = Buffer.concat(chunks);
            socket.end(Buffer.from(response + "\0", "ascii"));
            return;
          }
          mode = "chunk-body";
        } else if (mode === "chunk-body") {
          if (buffer.length < expectedChunkLength) break;
          chunks.push(buffer.subarray(0, expectedChunkLength));
          buffer = buffer.subarray(expectedChunkLength);
          expectedChunkLength = null;
          mode = "chunk-length";
        }
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return {
    port: server.address().port,
    received: () => inspected
  };
}

const content = Buffer.from(
  "%PDF-1.7\nMEDFLOW-SYNTHETIC-FIXTURE-V1\n" + "x".repeat(5000) + "\n%%EOF\n",
  "ascii"
);
const sha256 = createHash("sha256").update(content).digest("hex");

test("ClamAV INSTREAM sends framed bytes and returns a clean verdict with daemon version", async t => {
  const daemon = await fakeClamd(t, "stream: OK");
  const scanner = createClamAvInstreamScanner({
    host: "127.0.0.1",
    port: daemon.port,
    chunkBytes: 1024
  });
  const result = await scanner.scan({
    bytes: content, sha256, byteSize: content.length,
    mediaType: "application/pdf", objectId: "00000000-0000-4000-8000-000000000001"
  });
  assert.equal(result.verdict, "clean");
  assert.equal(result.engine, "clamav");
  assert.equal(result.engineVersion, "1.4.2");
  assert.equal(result.scannedSha256, sha256);
  assert.deepEqual(daemon.received(), content);
});

test("ClamAV FOUND response is an infected verdict", async t => {
  const daemon = await fakeClamd(t, "stream: Eicar-Test-Signature FOUND");
  const scanner = createClamAvInstreamScanner({ host: "127.0.0.1", port: daemon.port });
  const result = await scanner.scan({
    bytes: content, sha256, byteSize: content.length,
    mediaType: "application/pdf", objectId: "00000000-0000-4000-8000-000000000002"
  });
  assert.equal(result.verdict, "infected");
  assert.equal(result.scannedSha256, sha256);
});

test("ClamAV ERROR response never becomes a clean verdict", async t => {
  const daemon = await fakeClamd(t, "stream: INSTREAM size limit exceeded. ERROR");
  const scanner = createClamAvInstreamScanner({ host: "127.0.0.1", port: daemon.port });
  const result = await scanner.scan({
    bytes: content, sha256, byteSize: content.length,
    mediaType: "application/pdf", objectId: "00000000-0000-4000-8000-000000000003"
  });
  assert.equal(result.verdict, "error");
  assert.equal(result.scannedSha256, undefined);
});

test("ClamAV scanner rejects mismatched hashes and oversized documents before network access", async () => {
  const scanner = createClamAvInstreamScanner({ maxScanBytes: 1024 });
  await assert.rejects(
    scanner.scan({
      bytes: content, sha256: "b".repeat(64), byteSize: content.length,
      mediaType: "application/pdf", objectId: "00000000-0000-4000-8000-000000000004"
    }),
    error => error.code === "CLAMAV_INVALID_SCAN_SIZE" && error.status === 413
  );
  const bounded = createClamAvInstreamScanner();
  await assert.rejects(
    bounded.scan({
      bytes: content, sha256: "b".repeat(64), byteSize: content.length,
      mediaType: "application/pdf", objectId: "00000000-0000-4000-8000-000000000005"
    }),
    error => error.code === "CLAMAV_SCAN_INPUT_MISMATCH" && error.status === 400
  );
});

test("ClamAV adapter requires a safe endpoint and bounded protocol configuration", () => {
  assert.throws(() => createClamAvInstreamScanner({ port: 70000 }), /port/);
  assert.throws(() => createClamAvInstreamScanner({ socketPath: "relative.sock" }), /absolute/);
  assert.throws(() => createClamAvInstreamScanner({ timeoutMs: 10 }), /timeoutMs/);
});
