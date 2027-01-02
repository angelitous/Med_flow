import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import {
  auditPackageFiles, buildIngestionPlan, buildProvenanceChain,
  downloadResumableArtifact, sha256File, verifyProvenanceChain
} from "../src/data-sources/acquisition-resilience.js";

const digest = value => createHash("sha256").update(value).digest("hex");

export async function runDataAcquisitionResilienceCampaign() {
  const root = await mkdtemp(join(tmpdir(), "medflow-acquisition-resilience-"));
  const bytes = Buffer.from("MEDFLOW-LOCAL-RESUMABLE-DOWNLOAD-FIXTURE");
  let requests = 0;
  const server = createServer((request, response) => {
    requests += 1;
    response.setHeader("ETag", '"medflow-fixture-v1"');
    if (!request.headers.range) {
      response.statusCode = 200;
      response.setHeader("Content-Length", String(bytes.length));
      response.write(bytes.subarray(0, 12));
      setTimeout(() => response.destroy(new Error("synthetic socket interruption")), 15);
      return;
    }
    const match = /^bytes=(\d+)-$/.exec(request.headers.range);
    if (!match || request.headers["if-range"] !== '"medflow-fixture-v1"') {
      response.statusCode = 200;
      response.setHeader("Content-Length", String(bytes.length));
      response.end(bytes);
      return;
    }
    const offset = Number(match[1]);
    response.statusCode = 206;
    response.setHeader("Content-Range", "bytes " + offset + "-" + (bytes.length - 1) + "/" + bytes.length);
    response.setHeader("Content-Length", String(bytes.length - offset));
    response.end(bytes.subarray(offset));
  });

  try {
    await new Promise((resolveListen, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolveListen);
    });
    const address = server.address();
    const artifactPath = join(root, "source.bin");
    const download = await downloadResumableArtifact({
      url: "http://127.0.0.1:" + address.port + "/source.bin",
      destination: artifactPath, expectedSha256: digest(bytes),
      allowedHosts: ["127.0.0.1"], allowLoopbackHttp: true,
      maxRetries: 2, baseDelayMs: 5, maxDelayMs: 10, idleTimeoutMs: 3000
    });

    const packageRoot = join(root, "package");
    await mkdir(packageRoot);
    const csvGzip = gzipSync(Buffer.from("source_event_id,value\nevent-1,42\n"));
    const corruptGzip = csvGzip.subarray(0, csvGzip.length - 4);
    await writeFile(join(packageRoot, "events.csv.gz"), csvGzip);
    await writeFile(join(packageRoot, "events-copy.csv.gz"), csvGzip);
    await writeFile(join(packageRoot, "corrupt.csv.gz"), corruptGzip);
    const files = [];
    for (const name of ["events.csv.gz", "events-copy.csv.gz", "corrupt.csv.gz"]) {
      const data = await readFile(join(packageRoot, name));
      files.push({ relativePath: name, sizeBytes: data.length, sha256: digest(data) });
    }
    const packageAudit = await auditPackageFiles(packageRoot, files);
    const originalSha = await sha256File(artifactPath);
    const provenance = buildProvenanceChain({
      sourceId: "synthetic_public_fixture", sourceVersion: "1.0", sourceFileSha256: originalSha,
      transformations: [{
        name: "parse-fixture", version: "git:campaign-fixture", outputSha256: digest(csvGzip),
        rowCount: 1, executedAt: new Date().toISOString()
      }]
    });
    const receivedAt = new Date().toISOString();
    const ingestion = buildIngestionPlan({
      batchId: "campaign-batch-001", sourceId: "synthetic_public_fixture", sourceVersion: "1.0",
      sourceFileSha256: originalSha, receivedAt,
      events: [{ sourceEventId: "event-1", eventTime: new Date(Date.now() - 60_000).toISOString(), payload: { value: 42 } }]
    });
    const report = {
      schemaVersion: "medflow.data-acquisition-resilience-report.v1",
      classification: "SYNTHETIC_ENGINEERING_ONLY",
      download: {
        status: download.status, attempts: download.attempts, resumedFromBytes: download.resumedFromBytes,
        sha256MatchedIndependentFixtureDigest: download.verificationMode === "PROVIDER_SHA256_MATCHED",
        localServerRequests: requests
      },
      archiveAudit: {
        valid: packageAudit.valid, errors: packageAudit.errors.map(item => item.code),
        exactDuplicateGroups: packageAudit.duplicateContentGroups.length,
        corruptArtifactRejected: packageAudit.errors.some(item => item.code === "ARCHIVE_INTEGRITY_FAILED")
      },
      ingestionSemantics: {
        batchId: ingestion.batchId, eventTimePreserved: ingestion.events[0].eventTime,
        receivedAtPreserved: ingestion.events[0].receivedAt, stableEventKey: ingestion.events[0].eventKey,
        idempotencyContentSha256: ingestion.contentSha256
      },
      provenance: { nodeCount: provenance.length, chainValid: verifyProvenanceChain(provenance).valid },
      postgres: {
        status: process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL ? "RUN_POSTGRES_TESTS_WITH_NODE_TEST" : "SKIPPED_NO_DISPOSABLE_LOOPBACK_DATABASE",
        testFile: "test/data-sources/acquisition-resilience-postgres.integration.test.js"
      },
      safeguards: {
        loopbackFixtureOnly: true, noExternalDatasetDownload: true, noClinicalCoreWrite: true,
        noRestrictedRows: true, noProductionDatabaseSelected: true, noAutomaticDuplicateRowDeletion: true
      }
    };
    if (download.resumedFromBytes <= 0 || download.attempts < 2 ||
        !packageAudit.errors.some(item => item.code === "ARCHIVE_INTEGRITY_FAILED") ||
        packageAudit.duplicateContentGroups.length !== 1 || !report.provenance.chainValid) {
      throw new Error("One or more acquisition resilience campaign invariants failed");
    }
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    return report;
  } finally {
    await new Promise(resolveClose => server.close(resolveClose));
    await rm(root, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runDataAcquisitionResilienceCampaign().catch(error => {
    process.stderr.write((error?.stack || error.message) + "\n");
    process.exitCode = 1;
  });
}
