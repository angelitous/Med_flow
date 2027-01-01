import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const runnerPath = fileURLToPath(new URL("../../simulation/strategic/run.js", import.meta.url));

test("strategic CLI writes a reproducible manifest and annual projection bundle", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "medflow-strategic-"));
  try {
    await execFileAsync(process.execPath, [
      runnerPath,
      "--seed=707",
      "--replications=2",
      "--years=2",
      "--scenarios=baseline,combined_stress",
      "--out=" + outputDir
    ], { timeout: 30000 });

    const [projectionText, csv, manifestText] = await Promise.all([
      readFile(join(outputDir, "projection.json"), "utf8"),
      readFile(join(outputDir, "annual-metrics.csv"), "utf8"),
      readFile(join(outputDir, "reproduction-manifest.json"), "utf8")
    ]);
    const projection = JSON.parse(projectionText);
    const manifest = JSON.parse(manifestText);

    assert.equal(projection.metadata.dataClassification, "synthetic_only");
    assert.equal(projection.scenarios.length, 2);
    assert.equal(projection.scenarios[0].years.length, 2);
    assert.equal(projection.scenarios[1].years.length, 2);
    assert.match(manifest.configSha256, /^[a-f0-9]{64}$/);
    assert.equal(manifest.replications, 2);
    assert.equal(manifest.institutionalValidation, "not_assessed");
    assert.equal(csv.trim().split(/\r?\n/).length, 5);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
