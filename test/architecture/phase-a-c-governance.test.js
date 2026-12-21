import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: true });
addFormats(ajv);

async function readJson(relativePath) {
  return JSON.parse(await readFile(new URL(relativePath, import.meta.url), "utf8"));
}

async function assertRepositoryPathExists(repositoryPath) {
  const target = new URL("../../" + repositoryPath, import.meta.url);
  const info = await stat(target);
  assert.ok(info.isDirectory() || info.isFile(), repositoryPath + " must resolve to a repository file or directory");
}

test("Phase A institution assessment schema compiles and its template remains explicitly incomplete", async () => {
  const schema = await readJson("../../contracts/architecture/v1/institution-assessment.schema.json");
  const template = await readJson("../../docs/architecture/institution-assessment.template.json");
  const validate = ajv.compile(schema);
  assert.equal(validate(template), true, JSON.stringify(validate.errors));
  assert.equal(template.assessment_status, "incomplete");
  assert.equal(template.patient_data_embedded, false);
  const missingPrivacyFlag = structuredClone(template);
  delete missingPrivacyFlag.patient_data_embedded;
  assert.equal(validate(missingPrivacyFlag), false, "the privacy declaration must be explicit");
  const falselyApproved = structuredClone(template);
  falselyApproved.assessment_status = "approved";
  assert.equal(validate(falselyApproved), false, "approval requires all institutional sign-offs");
  assert.equal(template.workflow_inventory.length, 0);
  assert.equal(template.asset_inventory.length, 0);
  assert.equal(template.dependency_inventory.length, 0);
  assert.equal(template.data_flows.length, 0);
  assert.equal(template.risk_register.length, 0);
  assert.ok(template.approvals.length >= 5);
  assert.ok(template.approvals.every(item => item.status === "pending"));
});

test("Phase C module registry compiles, maps existing code paths and has one owner per database schema", async () => {
  const schema = await readJson("../../contracts/architecture/v1/module-boundary-registry.schema.json");
  const registry = await readJson("../../docs/architecture/module-boundary-registry.v1.json");
  const validate = ajv.compile(schema);
  assert.equal(validate(registry), true, JSON.stringify(validate.errors));

  const ids = registry.modules.map(module => module.module_id);
  assert.equal(new Set(ids).size, ids.length, "module IDs must be unique");

  const schemaOwners = new Map();
  for (const module of registry.modules) {
    if (module.lifecycle_state === "planned") {
      assert.equal(module.code_paths.length, 0, module.module_id + " is planned and cannot claim source paths");
      assert.equal(module.database_schemas.length, 0, module.module_id + " is planned and cannot claim database schemas");
    }
    for (const codePath of module.code_paths) await assertRepositoryPathExists(codePath);
    for (const databaseSchema of module.database_schemas) {
      assert.equal(schemaOwners.has(databaseSchema), false,
        databaseSchema + " is assigned to both " + schemaOwners.get(databaseSchema) + " and " + module.module_id);
      schemaOwners.set(databaseSchema, module.module_id);
    }
  }

  assert.deepEqual(
    [...schemaOwners.keys()].sort(),
    ["audit","capture","identity","organization","patient_administration","integration","intelligence","workflow"].sort(),
    "the current persisted schema inventory must have exactly one module owner"
  );
});

test("Phase B RLS registry compiles and every table has an owner and migration reference", async () => {
  const schema = await readJson("../../contracts/architecture/v1/rls-coverage.schema.json");
  const registry = await readJson("../../docs/architecture/rls-coverage.v1.json");
  const moduleRegistry = await readJson("../../docs/architecture/module-boundary-registry.v1.json");
  const validate = ajv.compile(schema);
  assert.equal(validate(registry), true, JSON.stringify(validate.errors));

  const moduleIds = new Set(moduleRegistry.modules.map(module => module.module_id));
  const expectedTables = new Set();
  for (const entry of registry.tables) {
    const qualifiedName = entry.schema + "." + entry.table;
    assert.equal(expectedTables.has(qualifiedName), false, qualifiedName + " must not be duplicated");
    expectedTables.add(qualifiedName);
    assert.ok(moduleIds.has(entry.owner_module_id), qualifiedName + " must have a registered owner");
    assert.ok(registry.protected_schemas.includes(entry.schema), qualifiedName + " schema must be protected");
    await assertRepositoryPathExists(entry.introduced_by_migration);
  }
});
