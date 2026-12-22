import { access, readFile, readdir } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
export const DEFAULT_ROOT = resolve(dirname(SCRIPT_PATH), "..");
const REQUIRED_PLANES = [
  "institution_execution",
  "federated_network",
  "medflow_operator",
  "engineering_governance"
];
const REQUIRED_PRODUCTS = [
  "medflow_os",
  "medflow_network",
  "medflow_intelligence",
  "medflow_access",
  "medflow_research",
  "medflow_infrastructure_operations"
];
const REQUIRED_EVENT_FIELDS = {
  "v1/event-envelope.schema.json": [
    "event_id", "event_type", "schema_version", "tenant_id",
    "aggregate_type", "aggregate_id", "occurred_at", "recorded_at",
    "actor", "correlation_id", "payload_ref"
  ],
  "v2/event-envelope.schema.json": [
    "specversion", "id", "source", "type", "subject", "time",
    "datacontenttype", "dataschema", "tenantid", "facilityid",
    "correlationid", "causationid", "aggregatetype", "aggregateid",
    "aggregateversion", "actorid", "actortype", "classification",
    "recordedat", "data"
  ]
};
const FORBIDDEN_EVENT_FIELDS = new Set([
  "patient_name", "first_name", "last_name", "date_of_birth", "dob",
  "national_id", "curp", "nss", "medical_record_number",
  "diagnosis", "clinical_note", "clinical_narrative", "narrative",
  "image_bytes", "audio_bytes", "waveform", "ecg_samples"
]);

function addError(errors, message) {
  errors.push(message);
}

function topLevelSection(source, key) {
  const lines = source.split(/\r?\n/);
  const index = lines.findIndex(line => line.trimEnd() === key + ":");
  if (index < 0) return null;

  const result = [];
  for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
    const line = lines[cursor];
    if (line.trim() && !/^\s/.test(line) && !line.trimStart().startsWith("#")) break;
    result.push(line);
  }
  return result;
}

export function parseYamlScalarList(source, key) {
  const section = topLevelSection(source, key);
  if (!section) return null;

  const values = [];
  for (const line of section) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const match = line.match(/^  - ([a-z][a-z0-9_-]*)\s*$/);
    if (match) values.push(match[1]);
  }
  return values;
}

export function parseYamlObjectList(source, key) {
  const section = topLevelSection(source, key);
  if (!section) return null;

  const objects = [];
  let current = null;
  for (const line of section) {
    const item = line.match(/^  - id:\s*([a-z][a-z0-9_-]*)\s*$/);
    if (item) {
      current = { id: item[1], dependencies: [], capabilities: [] };
      objects.push(current);
      continue;
    }
    if (!current) continue;

    const field = line.match(/^    ([a-z][a-z0-9_-]*):\s*(.*?)\s*$/);
    if (field) {
      const name = field[1];
      const raw = field[2];
      if (name === "dependencies") {
        const values = raw.match(/^\[(.*)\]$/);
        current.dependencies = values && values[1].trim()
          ? values[1].split(",").map(value => value.trim()).filter(Boolean)
          : [];
      } else if (name === "capabilities") {
        current.capabilities = raw ? raw.split(",").map(value => value.trim()) : [];
      } else {
        current[name] = raw.replace(/^["']|["']$/g, "");
      }
      continue;
    }

    const nestedItem = line.match(/^      - ([a-z][a-z0-9_-]*)\s*$/);
    if (nestedItem && current.capabilities) current.capabilities.push(nestedItem[1]);
  }
  return objects;
}

export function parseYamlInlineListMap(source, key) {
  const section = topLevelSection(source, key);
  if (!section) return null;

  const result = {};
  for (const line of section) {
    if (!line.trim()) continue;
    const match = line.match(/^  ([a-z][a-z0-9_-]*):\s*\[([^\]]*)\]\s*$/);
    if (!match) continue;
    result[match[1]] = match[2].trim()
      ? match[2].split(",").map(value => value.trim()).filter(Boolean)
      : [];
  }
  return result;
}

function parseYamlScalarMap(source, key) {
  const section = topLevelSection(source, key);
  if (!section) return null;
  const result = {};
  for (const line of section) {
    const match = line.match(/^  ([a-z][a-z0-9_-]*):\s*([^\s#]+)\s*$/);
    if (match) result[match[1]] = match[2];
  }
  return result;
}

function findDuplicates(values) {
  const seen = new Set();
  const duplicates = new Set();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
}

export function validateDependencyGraph(contexts) {
  const errors = [];
  const byId = new Map(contexts.map(context => [context.id, context]));
  const state = new Map();

  for (const context of contexts) {
    for (const dependency of context.dependencies ?? []) {
      if (!byId.has(dependency)) {
        errors.push(context.id + ' references unknown dependency "' + dependency + '".');
      }
      if (dependency === context.id) {
        errors.push(context.id + " cannot depend on itself.");
      }
    }
  }

  function visit(id, stack) {
    const currentState = state.get(id);
    if (currentState === "done") return;
    if (currentState === "visiting") {
      errors.push("Dependency cycle detected: " + [...stack, id].join(" -> ") + ".");
      return;
    }
    state.set(id, "visiting");
    const context = byId.get(id);
    for (const dependency of context?.dependencies ?? []) {
      if (byId.has(dependency)) visit(dependency, [...stack, id]);
    }
    state.set(id, "done");
  }

  for (const context of contexts) visit(context.id, []);
  return errors;
}

export function inspectEventEnvelope(schema, relativePath) {
  const errors = [];
  const requiredFields = REQUIRED_EVENT_FIELDS[relativePath];
  if (!requiredFields) return errors;

  const properties = schema?.properties ?? {};
  for (const field of requiredFields) {
    if (!schema.required?.includes(field)) {
      errors.push(relativePath + ' must require "' + field + '".');
    }
    if (!Object.hasOwn(properties, field)) {
      errors.push(relativePath + ' must define property "' + field + '".');
    }
  }

  for (const name of Object.keys(properties)) {
    if (FORBIDDEN_EVENT_FIELDS.has(name.toLowerCase())) {
      errors.push(relativePath + ' exposes forbidden direct clinical/identity field "' + name + '".');
    }
  }

  if (relativePath === "v1/event-envelope.schema.json") {
    if (properties.actor?.additionalProperties !== false) {
      errors.push(relativePath + " actor object must reject unknown properties.");
    }
    if (properties.payload_ref?.type !== "string") {
      errors.push(relativePath + " must carry an opaque payload_ref, not inline clinical content.");
    }
  }

  if (relativePath === "v2/event-envelope.schema.json") {
    const data = properties.data;
    const dataProperties = data?.properties ?? {};
    const allowedDataFields = ["payload_ref", "sha256"];
    if (data?.additionalProperties !== false) {
      errors.push(relativePath + " data object must reject unknown properties.");
    }
    if (!Array.isArray(data?.required) || allowedDataFields.some(field => !data.required.includes(field))) {
      errors.push(relativePath + " data must require payload_ref and sha256.");
    }
    if (JSON.stringify(Object.keys(dataProperties).sort()) !== JSON.stringify([...allowedDataFields].sort())) {
      errors.push(relativePath + " data may contain only payload_ref and sha256.");
    }
  }
  return errors;
}

async function walkFiles(directory, output = []) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return output;
    throw error;
  }

  const skipped = new Set(["node_modules", ".git", "dist", "build", "coverage"]);
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (!skipped.has(entry.name)) await walkFiles(path, output);
    } else if (entry.isFile()) {
      output.push(path);
    }
  }
  return output;
}

function resolveJsonPointer(document, pointer) {
  if (pointer === "#" || pointer === "") return document;
  if (!pointer.startsWith("#/")) return undefined;
  return pointer.slice(2).split("/").reduce((value, rawPart) => {
    const part = rawPart.replace(/~1/g, "/").replace(/~0/g, "~");
    return value && Object.hasOwn(value, part) ? value[part] : undefined;
  }, document);
}

function collectRefs(value, path = "$", output = []) {
  if (!value || typeof value !== "object") return output;
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      collectRefs(item, path + "[" + index + "]", output);
    });
    return output;
  }
  for (const [key, nested] of Object.entries(value)) {
    if (key === "$ref" && typeof nested === "string") output.push([nested, path + ".$ref"]);
    else collectRefs(nested, path + "." + key, output);
  }
  return output;
}

async function validateSchemas(root, errors) {
  const contractsRoot = join(root, "contracts");
  const files = (await walkFiles(contractsRoot)).filter(path => path.endsWith(".schema.json")).sort();
  if (files.length === 0) {
    addError(errors, "No JSON Schema contract files were found under contracts/.");
    return 0;
  }

  const ids = new Map();
  for (const file of files) {
    const relative = file.slice(contractsRoot.length + 1).replaceAll("\\", "/");
    let schema;
    try {
      schema = JSON.parse(await readFile(file, "utf8"));
    } catch (error) {
      addError(errors, relative + " is not valid JSON: " + error.message);
      continue;
    }

    if (!schema || typeof schema !== "object" || Array.isArray(schema) || schema.type !== "object") {
      addError(errors, relative + " must define an object-root contract.");
    }
    if (schema.$schema !== "https://json-schema.org/draft/2020-12/schema") {
      addError(errors, relative + " must declare JSON Schema 2020-12.");
    }
    if (schema.additionalProperties !== false) {
      addError(errors, relative + " must reject undeclared root properties.");
    }
    if (schema.required !== undefined && !Array.isArray(schema.required)) {
      addError(errors, relative + " must define required as an array when present.");
    }
    if (typeof schema.$id === "string") {
      if (ids.has(schema.$id)) {
        addError(errors, relative + " duplicates schema $id from " + ids.get(schema.$id) + ".");
      } else {
        ids.set(schema.$id, relative);
      }
    }

    for (const [ref, refPath] of collectRefs(schema)) {
      if (ref.startsWith("#/")) {
        if (resolveJsonPointer(schema, ref) === undefined) {
          addError(errors, relative + " contains unresolved JSON pointer " + ref + ".");
        }
        continue;
      }
      if (ref.startsWith("#")) continue;
      if (/^[a-z][a-z0-9+.-]*:/i.test(ref)) continue;
      const targetPath = resolve(dirname(file), ref.split("#", 1)[0]);
      try {
        await access(targetPath, constants.R_OK);
      } catch {
        addError(errors, relative + ' contains unresolved local $ref "' + ref + '" at ' + refPath + ".");
      }
    }

    if (relative === "v1/event-envelope.schema.json" || relative === "v2/event-envelope.schema.json") {
      for (const error of inspectEventEnvelope(schema, relative)) addError(errors, error);
    }
  }

  return files.length;
}

export function inspectArchitectureModel({ domainCatalog, capabilityMap, referenceArchitecture, domainBoundaries }) {
  const errors = [];
  const domainArchitecture = parseYamlScalarMap(domainCatalog, "architecture");
  const legacyDomains = parseYamlScalarList(domainCatalog, "bounded_contexts") ?? [];
  const planes = parseYamlObjectList(capabilityMap, "planes") ?? [];
  const products = parseYamlObjectList(capabilityMap, "product_lines") ?? [];
  const contexts = parseYamlObjectList(capabilityMap, "bounded_contexts") ?? [];
  const productContexts = parseYamlInlineListMap(capabilityMap, "product_contexts") ?? {};

  if (!domainArchitecture) addError(errors, "domain-catalog.yaml is missing the architecture section.");
  if (domainArchitecture?.style !== "modular_monolith") {
    addError(errors, "The core architecture style must remain modular_monolith.");
  }
  if (domainArchitecture?.tenant_isolation !== "mandatory") {
    addError(errors, "Tenant isolation must remain mandatory in the domain catalogue.");
  }
  if (domainArchitecture?.analytics_default !== "no_cross_tenant_identifiable_data") {
    addError(errors, "Cross-tenant identifiable analytics must remain prohibited by default.");
  }
  if (legacyDomains.length === 0) addError(errors, "domain-catalog.yaml must enumerate bounded_contexts.");
  for (const duplicate of findDuplicates(legacyDomains)) {
    addError(errors, 'domain-catalog.yaml contains duplicate bounded context "' + duplicate + '".');
  }

  const planeIds = planes.map(item => item.id);
  for (const required of REQUIRED_PLANES) {
    if (!planeIds.includes(required)) addError(errors, 'Enterprise map is missing required plane "' + required + '".');
  }
  for (const duplicate of findDuplicates(planeIds)) addError(errors, 'Enterprise map duplicates plane "' + duplicate + '".');

  const productIds = products.map(item => item.id);
  for (const required of REQUIRED_PRODUCTS) {
    if (!productIds.includes(required)) addError(errors, 'Enterprise map is missing product line "' + required + '".');
  }
  for (const duplicate of findDuplicates(productIds)) addError(errors, 'Enterprise map duplicates product line "' + duplicate + '".');
  for (const product of products) {
    if (!product.capabilities?.length) {
      addError(errors, 'Product line "' + product.id + '" must declare capabilities.');
    }
  }

  const contextIds = contexts.map(item => item.id);
  const contextIndex = new Map(contexts.map(context => [context.id, context]));
  for (const duplicate of findDuplicates(contextIds)) {
    addError(errors, 'Enterprise map duplicates bounded context "' + duplicate + '".');
  }
  for (const context of contexts) {
    for (const field of ["owner", "primary_data", "risk_class"]) {
      if (!context[field]) addError(errors, 'Context "' + context.id + '" is missing ' + field + ".");
    }
    if (!["critical", "high", "medium", "low"].includes(context.risk_class)) {
      addError(errors, 'Context "' + context.id + '" has invalid risk_class "' + context.risk_class + '".');
    }
  }
  for (const error of validateDependencyGraph(contexts)) addError(errors, error);

  const mappedProducts = Object.keys(productContexts);
  for (const productId of productIds) {
    if (!mappedProducts.includes(productId)) {
      addError(errors, 'Product line "' + productId + '" has no product_contexts mapping.');
    }
  }
  for (const productId of mappedProducts) {
    if (!productIds.includes(productId)) {
      addError(errors, 'product_contexts references unknown product "' + productId + '".');
    }
    const mappedContexts = productContexts[productId];
    if (!mappedContexts.length) addError(errors, 'Product "' + productId + '" maps to no bounded contexts.');
    for (const contextId of mappedContexts) {
      if (!contextIndex.has(contextId)) {
        addError(errors, 'Product "' + productId + '" references unknown context "' + contextId + '".');
      }
    }
  }
  for (const contextId of contextIds) {
    if (!mappedProducts.some(productId => productContexts[productId]?.includes(contextId))) {
      addError(errors, 'Context "' + contextId + '" is not assigned to any product line.');
    }
  }

  const requiredArchitectureClaims = [
    "modular monolith",
    "institution-controlled",
    "shadow patient database",
    "no default",
    "source evidence",
    "human authority"
  ];
  const architectureText = referenceArchitecture.toLowerCase();
  for (const claim of requiredArchitectureClaims) {
    if (!architectureText.includes(claim)) {
      addError(errors, 'Reference architecture is missing required architectural constraint "' + claim + '".');
    }
  }

  const requiredBoundaryRules = [
    "one bounded context owns each authoritative write model",
    "a cross-context operation is a command to the owning context",
    "no query/update/export/object dereference is performed without tenant, facility and purpose scope"
  ];
  const boundaryText = domainBoundaries.toLowerCase();
  for (const rule of requiredBoundaryRules) {
    if (!boundaryText.includes(rule)) {
      addError(errors, 'Core domain-boundary standard is missing: "' + rule + '".');
    }
  }

  return {
    errors,
    counts: {
      legacyDomains: legacyDomains.length,
      planes: planes.length,
      products: products.length,
      contexts: contexts.length
    }
  };
}

export async function runConformance(root = DEFAULT_ROOT) {
  const errors = [];
  const read = path => readFile(join(root, path), "utf8");
  const requiredPaths = [
    "docs/architecture/domain-catalog.yaml",
    "docs/architecture/enterprise-capability-map.yaml",
    "docs/architecture/medflow-global-healthcare-infrastructure-reference-architecture.md",
    "docs/architecture/core-domain-boundaries.md"
  ];
  const contents = {};
  for (const path of requiredPaths) {
    try {
      contents[path] = await read(path);
    } catch (error) {
      addError(errors, 'Required architecture artifact "' + path + '" is unavailable: ' + error.message);
    }
  }
  if (Object.keys(contents).length !== requiredPaths.length) {
    return { errors, counts: { contracts: 0 } };
  }

  const model = inspectArchitectureModel({
    domainCatalog: contents[requiredPaths[0]],
    capabilityMap: contents[requiredPaths[1]],
    referenceArchitecture: contents[requiredPaths[2]],
    domainBoundaries: contents[requiredPaths[3]]
  });
  errors.push(...model.errors);
  const contracts = await validateSchemas(root, errors);
  return { errors, counts: { ...model.counts, contracts } };
}

async function main() {
  const result = await runConformance();
  if (result.errors.length) {
    process.stderr.write("MEDFLOW ARCHITECTURE CONFORMANCE: FAIL\n");
    for (const error of result.errors) process.stderr.write("- " + error + "\n");
    process.stderr.write("\nChecked " + result.counts.contracts + " JSON Schema contracts.\n");
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    "MEDFLOW ARCHITECTURE CONFORMANCE: PASS\n" +
    "- legacy domain catalogue: " + result.counts.legacyDomains + "\n" +
    "- runtime planes: " + result.counts.planes + "\n" +
    "- product lines: " + result.counts.products + "\n" +
    "- bounded contexts: " + result.counts.contexts + "\n" +
    "- JSON Schema contracts: " + result.counts.contracts + "\n"
  );
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH) {
  main().catch(error => {
    process.stderr.write("MEDFLOW ARCHITECTURE CONFORMANCE: ERROR\n" + (error.stack ?? error.message) + "\n");
    process.exitCode = 1;
  });
}
