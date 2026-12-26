import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { runDataSourceCommand } from "../../scripts/data-source-connect.js";
import { verifyProvenanceChain } from "../../src/data-sources/acquisition-resilience.js";

async function withCapturedStdout(operation) {
  const originalWrite = process.stdout.write;
  let output = "";
  process.stdout.write = function (chunk, ...args) {
    output += Buffer.isBuffer(chunk) ? chunk.toString() : String(chunk);
    const callback = args.find(item => typeof item === "function");
    if (callback) callback();
    return true;
  };
  try { await operation(); }
  finally { process.stdout.write = originalWrite; }
  return output;
}

test("data-source stage records duplicate-content audit without deleting source files", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-stage-integrity-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const packageRoot = join(root, "package");
  await mkdir(packageRoot);
  const content = gzipSync(Buffer.from("id,value\n1,42\n"));
  await writeFile(join(packageRoot, "one.csv.gz"), content);
  await writeFile(join(packageRoot, "two.csv.gz"), content);
  const manifestPath = join(root, "manifest.json");
  const stdout = await withCapturedStdout(() => runDataSourceCommand([
    "stage", "--source=eicu_demo", "--path=" + packageRoot, "--version=2.0.1", "--output=" + manifestPath
  ]));
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  assert.equal(JSON.parse(stdout).status, "STAGED_LOCAL_METADATA_ONLY");
  assert.equal(manifest.package.integrityAudit.filesInspected, 2);
  assert.equal(manifest.package.integrityAudit.corruptFiles, 0);
  assert.equal(manifest.package.integrityAudit.duplicateContentGroups.length, 1);
  assert.equal(manifest.package.integrityAudit.duplicateContentGroups[0].count, 2);
  assert.equal(manifest.provenance.artifactLineage.length, 2);
  for (const lineage of manifest.provenance.artifactLineage) {
    assert.equal(lineage.nodes.length, 1);
    assert.equal(lineage.nodes[0].nodeType, "SOURCE_FILE");
    assert.equal(lineage.nodes[0].contentSha256, lineage.sourceFileSha256);
    assert.equal(manifest.package.files.find(file => file.fileIndex === lineage.fileIndex).sha256, lineage.sourceFileSha256);
    assert.equal(verifyProvenanceChain(lineage.nodes).valid, true);
  }
});

test("data-source stage blocks corrupt compressed content before publishing any manifest", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-stage-corrupt-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const packageRoot = join(root, "package");
  await mkdir(packageRoot);
  const corrupt = gzipSync(Buffer.from("id,value\n1,42\n")).subarray(0, -4);
  await writeFile(join(packageRoot, "broken.csv.gz"), corrupt);
  const manifestPath = join(root, "manifest.json");
  await assert.rejects(runDataSourceCommand([
    "stage", "--source=eicu_demo", "--path=" + packageRoot, "--version=2.0.1", "--output=" + manifestPath
  ]), error => error.code === "PACKAGE_INTEGRITY_REJECTED");
  await assert.rejects(readFile(manifestPath), error => error.code === "ENOENT");
});
