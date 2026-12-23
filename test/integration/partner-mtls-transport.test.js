import test from "node:test";
import assert from "node:assert/strict";
import https from "node:https";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileBackedMtlsCredentialProvider, createMtlsFhirTransport } from "../../src/integration/partner-sandbox/mtls-transport.js";

const profile = JSON.parse(await readFile(
  new URL("../../contracts/partners/synthetic-his/v1/partner-profile.json", import.meta.url), "utf8"
));
const connectorTemplate = JSON.parse(await readFile(
  new URL("../../contracts/partners/sandbox-connector/v1/synthetic-fhir-connector.json", import.meta.url), "utf8"
));
const loopbackNetworkPolicy = Object.freeze({
  async resolveAllowedCidrs({ tenantId, facilityId, connectorId, hostname, port }) {
    assert.ok(tenantId);
    assert.ok(facilityId);
    assert.ok(connectorId);
    assert.equal(hostname, "partner.test");
    assert.ok(port > 0);
    return ["127.0.0.1/32"];
  }
});

let opensslAvailable = true;
try { execFileSync("openssl", ["version"], { stdio: "ignore" }); }
catch { opensslAvailable = false; }

async function makeCertificates(directory) {
  await mkdir(directory, { recursive: true });
  const run = args => execFileSync("openssl", args, { cwd: directory, stdio: "ignore" });
  run([
    "req", "-x509", "-newkey", "rsa:2048", "-nodes",
    "-keyout", "ca.key", "-out", "ca.pem", "-days", "3650",
    "-subj", "/CN=MEDFLOW Synthetic Test CA",
    "-addext", "basicConstraints=critical,CA:TRUE",
    "-addext", "keyUsage=critical,keyCertSign,cRLSign"
  ]);
  run(["req", "-newkey", "rsa:2048", "-nodes", "-keyout", "server-key.pem",
    "-out", "server.csr", "-subj", "/CN=partner.test"]);
  await writeFile(join(directory, "server.ext"), [
    "subjectAltName=DNS:partner.test",
    "extendedKeyUsage=serverAuth",
    "keyUsage=digitalSignature,keyEncipherment"
  ].join("\n"));
  run(["x509", "-req", "-in", "server.csr", "-CA", "ca.pem", "-CAkey", "ca.key",
    "-CAcreateserial", "-out", "server-cert.pem", "-days", "3650", "-sha256",
    "-extfile", "server.ext"]);
  run(["req", "-newkey", "rsa:2048", "-nodes", "-keyout", "client-key.pem",
    "-out", "client.csr", "-subj", "/CN=MEDFLOW Synthetic Client"]);
  await writeFile(join(directory, "client.ext"), [
    "extendedKeyUsage=clientAuth",
    "keyUsage=digitalSignature,keyEncipherment"
  ].join("\n"));
  run(["x509", "-req", "-in", "client.csr", "-CA", "ca.pem", "-CAkey", "ca.key",
    "-CAcreateserial", "-out", "client-cert.pem", "-days", "3650", "-sha256",
    "-extfile", "client.ext"]);
  await chmod(join(directory, "server-key.pem"), 0o400);
  await chmod(join(directory, "client-key.pem"), 0o400);
  return {
    ca: await readFile(join(directory, "ca.pem")),
    serverCert: await readFile(join(directory, "server-cert.pem")),
    serverKey: await readFile(join(directory, "server-key.pem")),
    clientCert: await readFile(join(directory, "client-cert.pem")),
    clientKey: await readFile(join(directory, "client-key.pem"))
  };
}

function createConnector(port) {
  const origin = "https://partner.test:" + port;
  return {
    ...connectorTemplate,
    endpointBaseUrl: origin + "/fhir",
    allowedOrigins: [origin],
    auth: {
      ...connectorTemplate.auth,
      expectedServerName: "partner.test"
    }
  };
}

function loopbackLookup(hostname, options, callback) {
  if (hostname !== "partner.test") return callback(new Error("Unapproved test host"));
  if (options?.all) return callback(null, [{ address: "127.0.0.1", family: 4 }]);
  return callback(null, "127.0.0.1", 4);
}

async function startMutualTlsServer(certificates, handler) {
  const server = https.createServer({
    key: certificates.serverKey,
    cert: certificates.serverCert,
    ca: certificates.ca,
    requestCert: true,
    rejectUnauthorized: true,
    minVersion: "TLSv1.2"
  }, handler);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
  return server;
}

async function makeMountedCredentialProvider(root, credentials) {
  const destination = join(root, "medflow", "partners", "synthetic-his", "client-certificate");
  await mkdir(destination, { recursive: true });
  await writeFile(join(destination, "client-cert.pem"), credentials.clientCert);
  await writeFile(join(destination, "client-key.pem"), credentials.clientKey);
  await writeFile(join(destination, "server-ca.pem"), credentials.ca);
  await chmod(join(destination, "client-key.pem"), 0o400);
  return createFileBackedMtlsCredentialProvider({ rootDirectory: root });
}

async function closeServer(server) {
  if (!server.listening) return;
  await new Promise(resolve => server.close(() => resolve()));
}

test("file-backed mTLS provider validates the certificate/key pair and zeroizes key material on release", {
  skip: !opensslAvailable ? "requires OpenSSL to create ephemeral synthetic test certificates" : false
}, async t => {
  const temp = await mkdtemp(join(tmpdir(), "medflow-mtls-provider-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const credentials = await makeCertificates(join(temp, "generated"));
  const provider = await makeMountedCredentialProvider(join(temp, "root"), credentials);
  const material = await provider.resolve({
    credentialRef: connectorTemplate.auth.credentialRef,
    tenantId: connectorTemplate.tenantId,
    facilityId: connectorTemplate.facilityId
  });
  assert.ok(Buffer.isBuffer(material.cert));
  assert.ok(Buffer.isBuffer(material.key));
  assert.ok(Buffer.isBuffer(material.ca));
  assert.match(material.clientCertificateSha256, /^[a-f0-9]{64}$/);
  material.release();
  assert.equal(material.key.every(byte => byte === 0), true);
  material.release();
});

test("file-backed mTLS provider rejects group/world-readable private keys and symlink traversal", {
  skip: !opensslAvailable ? "requires OpenSSL to create ephemeral synthetic test certificates" : false
}, async t => {
  const temp = await mkdtemp(join(tmpdir(), "medflow-mtls-permissions-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const credentials = await makeCertificates(join(temp, "generated"));
  const root = join(temp, "root");
  const provider = await makeMountedCredentialProvider(root, credentials);
  const keyPath = join(root, "medflow", "partners", "synthetic-his", "client-certificate", "client-key.pem");
  await chmod(keyPath, 0o644);
  await assert.rejects(
    () => provider.resolve({ credentialRef: connectorTemplate.auth.credentialRef }),
    error => error.code === "MTLS_PRIVATE_KEY_PERMISSIONS"
  );
  await chmod(keyPath, 0o400);
  const root2 = join(temp, "root-symlink");
  await mkdir(root2);
  const unsafeDestination = join(temp, "outside");
  await mkdir(unsafeDestination);
  const linked = join(root2, "medflow");
  const fs = await import("node:fs/promises");
  await fs.symlink(unsafeDestination, linked);
  const unsafe = createFileBackedMtlsCredentialProvider({ rootDirectory: root2 });
  await assert.rejects(
    () => unsafe.resolve({ credentialRef: connectorTemplate.auth.credentialRef }),
    error => error.code === "MTLS_SECRET_PATH_UNSAFE"
  );
});

test("mTLS transport performs a real TLS 1.2+ mutual handshake and returns per-response peer evidence", {
  skip: !opensslAvailable ? "requires OpenSSL to create ephemeral synthetic test certificates" : false
}, async t => {
  const temp = await mkdtemp(join(tmpdir(), "medflow-mtls-handshake-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const credentials = await makeCertificates(join(temp, "generated"));
  const provider = await makeMountedCredentialProvider(join(temp, "secrets"), credentials);
  const observations = [];
  const server = await startMutualTlsServer(credentials, (request, response) => {
    observations.push({
      path: request.url,
      authorized: request.socket.authorized,
      clientName: request.socket.getPeerCertificate()?.subject?.CN,
      accept: request.headers.accept,
      authorizationHeaderPresent: Boolean(request.headers.authorization)
    });
    response.writeHead(200, {
      "content-type": "application/fhir+json",
      etag: 'W/"opaque-v42-a"'
    });
    response.end(JSON.stringify({ resourceType: "Encounter", id: "enc-synth-0042" }));
  });
  t.after(() => closeServer(server));
  const connector = createConnector(server.address().port);
  const transport = createMtlsFhirTransport({
    connector, profile, credentialProvider: provider, lookup: loopbackLookup, networkPolicy: loopbackNetworkPolicy, allowLoopbackForTests: true
  });
  assert.equal(transport.security.peerVerified, false);
  assert.equal(transport.security.peerVerification, "per-response");
  assert.equal(transport.security.destinationPolicy, "institution-cidr-pinned");
  const response = await transport.request(
    new URL("https://partner.test:" + server.address().port + "/fhir/Encounter/enc-synth-0042"),
    {
      method: "GET",
      headers: { accept: "application/fhir+json" },
      redirect: "error",
      cache: "no-store",
      signal: new AbortController().signal
    }
  );
  assert.equal(response.status, 200);
  assert.equal(response.transportSecurity.peerVerified, true);
  assert.equal(response.transportSecurity.serverName, "partner.test");
  assert.ok(["TLSv1.2", "TLSv1.3"].includes(response.transportSecurity.tlsProtocol));
  assert.match(response.transportSecurity.peerCertificateSha256, /^[a-f0-9]{64}$/);
  assert.match(response.transportSecurity.clientCertificateSha256, /^[a-f0-9]{64}$/);
  assert.match(response.transportSecurity.destinationAddressSetSha256, /^[a-f0-9]{64}$/);
  assert.match(response.transportSecurity.networkPolicySha256, /^[a-f0-9]{64}$/);
  assert.match(response.transportSecurity.destinationAddressSha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(await response.json(), { resourceType: "Encounter", id: "enc-synth-0042" });
  assert.equal(observations.length, 1);
  assert.equal(observations[0].authorized, true);
  assert.equal(observations[0].clientName, "MEDFLOW Synthetic Client");
  assert.equal(observations[0].path, "/fhir/Encounter/enc-synth-0042");
  assert.equal(observations[0].accept, "application/fhir+json");
  assert.equal(observations[0].authorizationHeaderPresent, false);
});

test("mTLS transport rejects an untrusted server certificate and never follows redirects", {
  skip: !opensslAvailable ? "requires OpenSSL to create ephemeral synthetic test certificates" : false
}, async t => {
  const temp = await mkdtemp(join(tmpdir(), "medflow-mtls-reject-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const credentials = await makeCertificates(join(temp, "generated"));
  const server = await startMutualTlsServer(credentials, (_request, response) => {
    response.writeHead(302, { location: "https://attacker.test/steal" });
    response.end();
  });
  t.after(() => closeServer(server));
  const connector = createConnector(server.address().port);
  const wrongCaProvider = {
    async resolve() {
      return {
        cert: credentials.clientCert,
        key: Buffer.from(credentials.clientKey),
        ca: credentials.clientCert,
        clientCertificateSha256: "c".repeat(64),
        release() {}
      };
    }
  };
  const wrongTrust = createMtlsFhirTransport({
    connector, profile, credentialProvider: wrongCaProvider, lookup: loopbackLookup, networkPolicy: loopbackNetworkPolicy, allowLoopbackForTests: true
  });
  await assert.rejects(
    () => wrongTrust.request(
      new URL("https://partner.test:" + server.address().port + "/fhir/Encounter/enc-1"),
      {
        method: "GET",
        headers: { accept: "application/fhir+json" },
        redirect: "error",
        cache: "no-store",
        signal: new AbortController().signal
      }
    ),
    error => error.code === "MTLS_PEER_VERIFICATION_FAILED"
  );

  const validProvider = {
    async resolve() {
      return {
        cert: credentials.clientCert,
        key: Buffer.from(credentials.clientKey),
        ca: credentials.ca,
        clientCertificateSha256: "d".repeat(64),
        release() {}
      };
    }
  };
  const validTransport = createMtlsFhirTransport({
    connector, profile, credentialProvider: validProvider, lookup: loopbackLookup, networkPolicy: loopbackNetworkPolicy, allowLoopbackForTests: true
  });
  const redirected = await validTransport.request(
    new URL("https://partner.test:" + server.address().port + "/fhir/Encounter/enc-1"),
    {
      method: "GET",
      headers: { accept: "application/fhir+json" },
      redirect: "error",
      cache: "no-store",
      signal: new AbortController().signal
    }
  );
  assert.equal(redirected.status, 302);
  assert.equal(redirected.headers.get("location"), null);
});

test("mTLS transport rejects non-allowlisted hosts and caller-supplied authorization headers before reading credentials", {
  skip: !opensslAvailable ? "requires OpenSSL to create ephemeral synthetic test certificates" : false
}, async t => {
  const temp = await mkdtemp(join(tmpdir(), "medflow-mtls-policy-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const credentials = await makeCertificates(join(temp, "generated"));
  let credentialReads = 0;
  const provider = {
    async resolve() {
      credentialReads += 1;
      return {
        cert: credentials.clientCert,
        key: Buffer.from(credentials.clientKey),
        ca: credentials.ca,
        clientCertificateSha256: "e".repeat(64),
        release() {}
      };
    }
  };
  const connector = createConnector(4443);
  const transport = createMtlsFhirTransport({ connector, profile, credentialProvider: provider, networkPolicy: loopbackNetworkPolicy, allowLoopbackForTests: true });
  await assert.rejects(
    () => transport.request(new URL("https://attacker.test/fhir/Encounter/enc-1"), {
      method: "GET", headers: { accept: "application/fhir+json" },
      redirect: "error", cache: "no-store", signal: new AbortController().signal
    }),
    error => error.code === "MTLS_REQUEST_ORIGIN_REJECTED"
  );
  await assert.rejects(
    () => transport.request(new URL(new URL("Encounter/enc-1", connector.endpointBaseUrl + "/")), {
      method: "GET", headers: {
        accept: "application/fhir+json",
        authorization: "Bearer never-allowed"
      },
      redirect: "error", cache: "no-store", signal: new AbortController().signal
    }),
    error => error.code === "MTLS_REQUEST_HEADER_REJECTED"
  );
  assert.equal(credentialReads, 0);
});
