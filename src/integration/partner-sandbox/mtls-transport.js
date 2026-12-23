import https from "node:https";
import { constants } from "node:fs";
import { lookup as dnsLookup } from "node:dns";
import { lstat, open, realpath } from "node:fs/promises";
import { createHash, createPrivateKey, X509Certificate } from "node:crypto";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { validateSandboxConnector } from "./connector-contract.js";
import { createPinnedDnsLookup, isPinnedSocketAddress, resolvePinnedPartnerAddresses } from "./egress-policy.js";

const PEM_CERTIFICATE = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/;
const PEM_PRIVATE_KEY = /-----BEGIN (?:PRIVATE KEY|RSA PRIVATE KEY|EC PRIVATE KEY)-----[\s\S]+?-----END (?:PRIVATE KEY|RSA PRIVATE KEY|EC PRIVATE KEY)-----/;
const MAX_CERTIFICATE_BYTES = 128 * 1024;
const MAX_PRIVATE_KEY_BYTES = 64 * 1024;
const RESPONSE_HEADERS = ["content-type", "content-length", "etag", "retry-after", "last-modified"];
const ALLOWED_REQUEST_HEADERS = new Set(["accept", "if-none-match"]);

function transportError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function assertAbsoluteRoot(rootDirectory) {
  if (typeof rootDirectory !== "string" || !isAbsolute(rootDirectory)) {
    throw transportError("MTLS_SECRET_ROOT_INVALID", "The mTLS credential root must be an absolute directory");
  }
  return resolve(rootDirectory);
}

async function assertNoSymlinkPath(rootDirectory, targetPath) {
  const rootInfo = await lstat(rootDirectory).catch(() => null);
  if (!rootInfo?.isDirectory() || rootInfo.isSymbolicLink()) {
    throw transportError("MTLS_SECRET_ROOT_UNSAFE", "The mTLS credential root must be a real directory");
  }
  const rootRealPath = await realpath(rootDirectory);
  if (rootRealPath !== rootDirectory) {
    throw transportError("MTLS_SECRET_ROOT_UNSAFE", "The mTLS credential root cannot resolve through a symlink");
  }
  const relativePath = relative(rootDirectory, targetPath);
  if (!relativePath || relativePath === ".." || relativePath.startsWith(".." + sep) || isAbsolute(relativePath)) {
    throw transportError("MTLS_SECRET_PATH_ESCAPE", "The mTLS credential path escaped its configured root");
  }
  let current = rootDirectory;
  for (const segment of relativePath.split(sep)) {
    current = resolve(current, segment);
    const info = await lstat(current).catch(() => null);
    if (!info || info.isSymbolicLink()) {
      throw transportError("MTLS_SECRET_PATH_UNSAFE", "mTLS credential paths must exist and cannot contain symbolic links");
    }
  }
}

async function readRegularSecret(filePath, { maxBytes, privateKey = false }) {
  let handle;
  try {
    // O_NOFOLLOW prevents a final-component symlink swap between lstat and read.
    handle = await open(filePath, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    const info = await handle.stat();
    if (!info.isFile() || info.size < 1 || info.size > maxBytes) {
      throw transportError("MTLS_SECRET_FILE_INVALID", "An mTLS credential file is missing or outside its size limit");
    }
    if (privateKey && (info.mode & 0o077) !== 0) {
      throw transportError("MTLS_PRIVATE_KEY_PERMISSIONS", "The mTLS private key file must not be accessible by group or other users");
    }
    const value = await handle.readFile();
    const after = await handle.stat();
    if (value.length !== info.size || value.includes(0) ||
        after.dev !== info.dev || after.ino !== info.ino ||
        after.size !== info.size || after.mtimeMs !== info.mtimeMs) {
      throw transportError("MTLS_SECRET_FILE_CHANGED", "An mTLS credential file changed while being read");
    }
    return value;
  } catch (error) {
    if (typeof error?.code === "string" && error.code.startsWith("MTLS_")) throw error;
    throw transportError(
      error?.code === "ELOOP" ? "MTLS_SECRET_SYMLINK_REJECTED" : "MTLS_SECRET_FILE_UNSAFE",
      "An mTLS credential file could not be safely opened"
    );
  } finally {
    await handle?.close().catch(() => {});
  }
}

/**
 * Maps a Vault-shaped reference to an institution-controlled, read-only directory:
 *   <root>/<reference path>/client-cert.pem
 *   <root>/<reference path>/client-key.pem
 *   <root>/<reference path>/server-ca.pem
 *
 * The path mapping is deliberately local and deterministic. It is a deployment
 * adapter for an institution-managed secret mount, not a Vault API client.
 */
export function createFileBackedMtlsCredentialProvider({ rootDirectory }) {
  const root = assertAbsoluteRoot(rootDirectory);
  return Object.freeze({
    async resolve({ credentialRef }) {
      if (typeof credentialRef !== "string" ||
          !/^vault:\/\/[A-Za-z0-9._/-]{8,180}$/.test(credentialRef)) {
        throw transportError("MTLS_CREDENTIAL_REFERENCE_INVALID", "The mTLS credential reference is invalid");
      }
      const segments = credentialRef.slice("vault://".length).split("/");
      if (segments.some(segment => !segment || segment === "." || segment === "..")) {
        throw transportError("MTLS_CREDENTIAL_REFERENCE_INVALID", "The mTLS credential reference contains an unsafe path segment");
      }
      const credentialDirectory = resolve(root, ...segments);
      await assertNoSymlinkPath(root, credentialDirectory);

      const certPath = resolve(credentialDirectory, "client-cert.pem");
      const keyPath = resolve(credentialDirectory, "client-key.pem");
      const caPath = resolve(credentialDirectory, "server-ca.pem");
      await Promise.all([
        assertNoSymlinkPath(root, certPath),
        assertNoSymlinkPath(root, keyPath),
        assertNoSymlinkPath(root, caPath)
      ]);

      const [cert, key, ca] = await Promise.all([
        readRegularSecret(certPath, { maxBytes: MAX_CERTIFICATE_BYTES }),
        readRegularSecret(keyPath, { maxBytes: MAX_PRIVATE_KEY_BYTES, privateKey: true }),
        readRegularSecret(caPath, { maxBytes: MAX_CERTIFICATE_BYTES })
      ]);

      let certificate;
      let privateKey;
      try {
        const certificatePem = cert.toString("utf8");
        const privateKeyPem = key.toString("utf8");
        const caPem = ca.toString("utf8");
        const caBlocks = caPem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
        if (!PEM_CERTIFICATE.test(certificatePem) ||
            !PEM_PRIVATE_KEY.test(privateKeyPem) ||
            caBlocks.length < 1) {
          throw transportError("MTLS_CREDENTIAL_PEM_INVALID", "The client certificate, private key or CA bundle does not contain valid PEM material");
        }
        certificate = new X509Certificate(cert);
        const caCertificates = caBlocks.map(block => new X509Certificate(block));
        if (caCertificates.some(authority => authority.ca !== true)) {
          throw transportError("MTLS_CA_BUNDLE_INVALID", "The partner trust bundle must contain only CA certificates");
        }
        privateKey = createPrivateKey(key);
        if (!certificate.checkPrivateKey(privateKey)) {
          throw transportError("MTLS_CERTIFICATE_KEY_MISMATCH", "The partner client certificate does not match its private key");
        }
        const now = Date.now();
        if (now < Date.parse(certificate.validFrom)) {
          throw transportError("MTLS_CLIENT_CERTIFICATE_NOT_YET_VALID", "The client certificate is not valid yet");
        }
        if (now >= Date.parse(certificate.validTo)) {
          throw transportError("MTLS_CLIENT_CERTIFICATE_EXPIRED", "The client certificate has expired");
        }
      } catch (error) {
        key.fill(0);
        if (typeof error?.code === "string" && error.code.startsWith("MTLS_")) throw error;
        throw transportError("MTLS_CREDENTIAL_MATERIAL_INVALID", "The mTLS client certificate, key or CA bundle is invalid");
      }

      let released = false;
      return Object.freeze({
        cert,
        key,
        ca,
        clientCertificateSha256: createHash("sha256").update(certificate.raw).digest("hex"),
        release() {
          if (released) return;
          released = true;
          key.fill(0);
        }
      });
    }
  });
}

function validateRequest(connector, url, init) {
  if (!(url instanceof URL) || url.protocol !== "https:" ||
      url.origin !== new URL(connector.endpointBaseUrl).origin ||
      url.hostname !== connector.auth.expectedServerName ||
      url.username || url.password || url.search || url.hash) {
    throw transportError("MTLS_REQUEST_ORIGIN_REJECTED", "The mTLS transport rejected a URL outside the connector's exact HTTPS origin");
  }
  if (!url.pathname.startsWith(new URL(connector.endpointBaseUrl).pathname)) {
    throw transportError("MTLS_REQUEST_PATH_REJECTED", "The mTLS transport rejected a path outside the configured FHIR base URL");
  }
  if (init?.method !== "GET" || init.redirect !== "error" ||
      init.cache !== "no-store" || !(init.signal instanceof AbortSignal)) {
    throw transportError("MTLS_REQUEST_POLICY_REJECTED", "The mTLS transport accepts only abortable GET requests without redirects");
  }
  const headers = new Headers(init.headers || {});
  for (const [name] of headers) {
    if (!ALLOWED_REQUEST_HEADERS.has(name.toLowerCase())) {
      throw transportError("MTLS_REQUEST_HEADER_REJECTED", "The mTLS transport rejected an unsupported request header");
    }
  }
  if (headers.get("accept") !== "application/fhir+json") {
    throw transportError("MTLS_REQUEST_HEADER_REJECTED", "FHIR JSON Accept is required");
  }
  const conditional = headers.get("if-none-match");
  if (conditional && !/^W\/"[A-Za-z0-9.-]{1,64}"$/.test(conditional)) {
    throw transportError("MTLS_REQUEST_HEADER_REJECTED", "The conditional FHIR ETag is invalid");
  }
  return Object.fromEntries(headers.entries());
}

function defaultLookup(hostname, options, callback) {
  dnsLookup(hostname, options, callback);
}

function buildResponse(incoming, transportSecurity) {
  const headers = new Headers();
  for (const name of RESPONSE_HEADERS) {
    const value = incoming.headers[name];
    if (typeof value === "string" || typeof value === "number") headers.set(name, String(value));
  }
  const noBody = incoming.statusCode === 204 || incoming.statusCode === 304;
  const body = noBody ? null : Readable.toWeb(incoming);
  const response = new Response(body, {
    status: incoming.statusCode || 502,
    headers
  });
  Object.defineProperty(response, "transportSecurity", {
    configurable: false,
    enumerable: false,
    writable: false,
    value: Object.freeze(transportSecurity)
  });
  return response;
}

/**
 * Concrete HTTPS client transport. TLS hostname and chain validation are
 * performed by Node's TLS stack for every new connection. A per-response
 * attestation is attached only after TLSSocket.authorized is true.
 */
export function createMtlsFhirTransport({
  connector: connectorRecord,
  profile,
  credentialProvider,
  networkPolicy,
  lookup = defaultLookup,
  allowLoopbackForTests = false
}) {
  const connector = validateSandboxConnector(connectorRecord, profile);
  if (typeof credentialProvider?.resolve !== "function") {
    throw transportError("MTLS_CREDENTIAL_PROVIDER_MISSING", "An institution-managed mTLS credential provider is required");
  }
  if (typeof networkPolicy?.resolveAllowedCidrs !== "function") {
    throw transportError("MTLS_EGRESS_POLICY_REJECTED", "An institution-owned destination CIDR policy provider is required");
  }
  if (typeof lookup !== "function") throw new TypeError("A DNS lookup function is required");

  return Object.freeze({
    security: Object.freeze({
      scheme: "mtls",
      credentialRef: connector.auth.credentialRef,
      peerVerified: false,
      peerVerification: "per-response",
      destinationPolicy: "institution-cidr-pinned",
      serverName: connector.auth.expectedServerName
    }),
    async request(url, init) {
      const headers = validateRequest(connector, url, init);
      if (init.signal.aborted) throw transportError("MTLS_REQUEST_ABORTED", "The partner request was aborted before connection");
      let allowedCidrs;
      try {
        allowedCidrs = await networkPolicy.resolveAllowedCidrs({
          tenantId: connector.tenantId,
          facilityId: connector.facilityId,
          connectorId: connector.connectorId,
          hostname: url.hostname.toLowerCase(),
          port: Number(url.port || 443)
        });
      } catch {
        throw transportError("MTLS_EGRESS_POLICY_REJECTED", "The institution destination policy could not authorize this connector, facility, hostname and port");
      }
      const pinned = await resolvePinnedPartnerAddresses({
        hostname: url.hostname.toLowerCase(),
        lookup,
        allowedCidrs,
        timeoutMs: connector.timeoutMs,
        allowLoopbackForTests
      });
      const pinnedLookup = createPinnedDnsLookup(url.hostname, pinned.addresses);
      const credentials = await credentialProvider.resolve({
        credentialRef: connector.auth.credentialRef,
        tenantId: connector.tenantId,
        facilityId: connector.facilityId,
        connectorId: connector.connectorId
      });
      if (!credentials || !Buffer.isBuffer(credentials.cert) ||
          !Buffer.isBuffer(credentials.key) || !Buffer.isBuffer(credentials.ca) ||
          typeof credentials.release !== "function") {
        credentials?.release?.();
        throw transportError("MTLS_CREDENTIAL_MATERIAL_INVALID", "The institution credential provider returned incomplete mTLS material");
      }

      return new Promise((resolvePromise, rejectPromise) => {
        let settled = false;
        let tlsEvidence = null;
        let released = false;
        const releaseMaterial = () => {
          if (released) return;
          released = true;
          credentials.release();
        };
        const fail = error => {
          if (settled) return;
          settled = true;
          releaseMaterial();
          rejectPromise(error);
        };
        const request = https.request({
          protocol: "https:",
          hostname: url.hostname,
          port: url.port ? Number(url.port) : 443,
          path: url.pathname,
          method: "GET",
          headers,
          agent: false,
          cert: credentials.cert,
          key: credentials.key,
          ca: credentials.ca,
          servername: connector.auth.expectedServerName,
          rejectUnauthorized: true,
          minVersion: "TLSv1.2",
          maxHeaderSize: 16 * 1024,
          lookup: pinnedLookup,
          autoSelectFamily: true,
          timeout: connector.timeoutMs
        });

        const abort = () => request.destroy(transportError("MTLS_REQUEST_ABORTED", "The partner request was aborted"));
        request.once("timeout", () => request.destroy(transportError("MTLS_TRANSPORT_TIMEOUT", "The partner request exceeded its transport timeout")));
        init.signal.addEventListener("abort", abort, { once: true });
        request.once("socket", socket => {
          socket.once("secureConnect", () => {
            const peer = socket.getPeerCertificate?.();
            const protocol = socket.getProtocol?.();
            const destinationAuthorized = isPinnedSocketAddress(socket.remoteAddress, pinned.addresses);
            if (!destinationAuthorized) {
              request.destroy(transportError("MTLS_EGRESS_POLICY_REJECTED", "The connected socket address was not present in the validated DNS snapshot"));
              return;
            }
            const authorized = socket.authorized === true &&
              !socket.authorizationError &&
              socket.servername === connector.auth.expectedServerName &&
              typeof peer?.fingerprint256 === "string" &&
              (protocol === "TLSv1.2" || protocol === "TLSv1.3");
            if (!authorized) {
              request.destroy(transportError("MTLS_PEER_VERIFICATION_FAILED", "The partner server certificate or hostname was not verified by TLS"));
              return;
            }
            tlsEvidence = {
              scheme: "mtls",
              credentialRef: connector.auth.credentialRef,
              peerVerified: true,
              destinationPolicy: "institution-cidr-pinned",
              destinationAddressSetSha256: pinned.destinationAddressSetSha256,
              networkPolicySha256: pinned.networkPolicySha256,
              destinationAddressSha256: createHash("sha256").update(String(socket.remoteAddress)).digest("hex"),
              serverName: socket.servername,
              tlsProtocol: protocol,
              peerCertificateSha256: createHash("sha256").update(peer.raw).digest("hex"),
              clientCertificateSha256: credentials.clientCertificateSha256 || null
            };
            releaseMaterial();
          });
        });

        request.once("response", incoming => {
          if (!tlsEvidence) {
            incoming.destroy();
            fail(transportError("MTLS_PEER_VERIFICATION_FAILED", "The HTTPS response arrived without a verified TLS peer attestation"));
            return;
          }
          if (settled) {
            incoming.destroy();
            return;
          }
          settled = true;
          init.signal.removeEventListener("abort", abort);
          incoming.once("close", releaseMaterial);
          resolvePromise(buildResponse(incoming, tlsEvidence));
        });
        request.once("error", error => {
          const sourceCode = typeof error?.code === "string" ? error.code : "";
          if (sourceCode === "MTLS_EGRESS_POLICY_REJECTED") {
            fail(transportError("MTLS_EGRESS_POLICY_REJECTED", "The partner destination failed institution network policy verification"));
            return;
          }
          if (sourceCode === "MTLS_TRANSPORT_TIMEOUT" || sourceCode === "MTLS_REQUEST_ABORTED") {
            fail(transportError(sourceCode, "The institution-managed partner request was interrupted"));
            return;
          }
          const tlsTrustFailure =
            sourceCode === "MTLS_PEER_VERIFICATION_FAILED" ||
            sourceCode.startsWith("ERR_TLS_") ||
            sourceCode.startsWith("ERR_SSL_") ||
            sourceCode.startsWith("CERT_") ||
            ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN"].includes(sourceCode);
          fail(transportError(
            tlsTrustFailure ? "MTLS_PEER_VERIFICATION_FAILED" : "MTLS_TRANSPORT_FAILED",
            tlsTrustFailure
              ? "The partner TLS certificate, hostname or client-certificate handshake could not be verified"
              : "The institution-managed partner network request failed"
          ));
        });
        request.once("close", () => {
          init.signal.removeEventListener("abort", abort);
          releaseMaterial();
        });
        request.end();
      });
    }
  });
}
