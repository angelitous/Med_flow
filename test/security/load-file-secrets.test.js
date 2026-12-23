import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadFileSecrets } from "../../src/infrastructure/config/load-file-secrets.js";

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "medflow-secrets-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
test("reads allowlisted absolute secret files and removes path variables", async t => {
  const directory = await fixture(t);
  const secretPath = join(directory, "database-url");
  await writeFile(secretPath, "postgres://medflow:secret@db/medflow\n", { mode: 0o600 });
  const env = { MEDFLOW_DATABASE_URL_FILE: secretPath };
  await loadFileSecrets(env);
  assert.equal(env.MEDFLOW_DATABASE_URL, "postgres://medflow:secret@db/medflow");
  assert.equal(Object.hasOwn(env, "MEDFLOW_DATABASE_URL_FILE"), false);
});
test("rejects inline and file configuration conflicts", async t => {
  const directory = await fixture(t);
  const secretPath = join(directory, "secret");
  await writeFile(secretPath, "value");
  await assert.rejects(loadFileSecrets({ MEDFLOW_DATABASE_URL: "inline", MEDFLOW_DATABASE_URL_FILE: secretPath }), /cannot both be configured/);
});
test("rejects relative paths and symbolic links", async t => {
  await assert.rejects(loadFileSecrets({ MEDFLOW_DATABASE_URL_FILE: "relative-secret" }), /absolute file path/);
  const directory = await fixture(t);
  const actual = join(directory, "actual"), link = join(directory, "link");
  await writeFile(actual, "value");
  try {
    await symlink(actual, link);
  } catch (error) {
    // Creating symbolic links on Windows requires Developer Mode or an
    // elevated process. Keep the relative-path assertion active everywhere,
    // and skip only the symlink-specific assertion when the OS denies creation.
    if (process.platform === "win32" && ["EPERM", "EACCES"].includes(error.code)) {
      return;
    }
    throw error;
  }
  await assert.rejects(loadFileSecrets({ MEDFLOW_DATABASE_URL_FILE: link }), /regular file/);
});
test("rejects empty, oversized and NUL-containing files", async t => {
  const directory = await fixture(t);
  const emptyPath = join(directory, "empty");
  await writeFile(emptyPath, "");
  await assert.rejects(loadFileSecrets({ MEDFLOW_DATABASE_URL_FILE: emptyPath }), /non-empty regular file/);
  const nulPath = join(directory, "nul");
  await writeFile(nulPath, "secret\0value");
  await assert.rejects(loadFileSecrets({ MEDFLOW_DATABASE_URL_FILE: nulPath }), /empty or invalid secret/);
  const largePath = join(directory, "large");
  await writeFile(largePath, "x".repeat(65537));
  await assert.rejects(loadFileSecrets({ MEDFLOW_DATABASE_URL_FILE: largePath }), /non-empty regular file/);
});


test("loads SCIM connector registry from a protected secret file", async t => {
  const directory = await fixture(t);
  const secretPath = join(directory, "scim-connectors.json");
  const registry = JSON.stringify({ version: 1, connectors: [] });
  await writeFile(secretPath, registry, { mode: 0o600 });
  const env = { MEDFLOW_SCIM_CONNECTORS_JSON_FILE: secretPath };
  await loadFileSecrets(env);
  assert.equal(env.MEDFLOW_SCIM_CONNECTORS_JSON, registry);
  assert.equal(Object.hasOwn(env, "MEDFLOW_SCIM_CONNECTORS_JSON_FILE"), false);
});
