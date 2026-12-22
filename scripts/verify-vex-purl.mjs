import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const [sbomPath, vexPath] = process.argv.slice(2);
if (!sbomPath || !vexPath) {
  throw new Error("Usage: node scripts/verify-vex-purl.mjs <cyclonedx-sbom.json> <openvex.json>");
}

const sbom = JSON.parse(await readFile(resolve(sbomPath), "utf8"));
const vex = JSON.parse(await readFile(resolve(vexPath), "utf8"));

function collectComponents(component, output = []) {
  if (!component || typeof component !== "object") return output;
  if (Array.isArray(component)) {
    for (const item of component) collectComponents(item, output);
    return output;
  }
  if (typeof component.purl === "string") output.push(component);
  if (Array.isArray(component.components)) collectComponents(component.components, output);
  return output;
}

const components = collectComponents(sbom.components ?? []);
const libc6 = components.filter(component =>
  component.name === "libc6" || component.purl?.startsWith("pkg:deb/debian/libc6@")
);

if (libc6.length !== 1) {
  throw new Error("Expected exactly one libc6 component in the runtime SBOM; found " + libc6.length + ".");
}

const component = libc6[0];
const expectedPrefix = "pkg:deb/debian/libc6@2.41-12%2Bdeb13u6";
const packageVersion = decodeURIComponent(component.purl.split("@", 2)[1].split("?", 1)[0]);
if (packageVersion !== "2.41-12+deb13u6") {
  throw new Error("libc6 version changed; the scoped VEX must be re-evaluated. Found " + component.purl);
}
const canonicalPurl = component.purl.replace(/\?.*$/, "");
if (canonicalPurl !== expectedPrefix) {
  throw new Error("libc6 PURL does not match the reviewed exact package/version. Found " + canonicalPurl);
}

if (vex["@context"] !== "https://openvex.dev/ns/v0.2.0") {
  throw new Error("Unsupported OpenVEX context.");
}
if (!Array.isArray(vex.statements) || vex.statements.length !== 1) {
  throw new Error("The MEDFLOW VEX file must contain exactly one narrowly-scoped statement.");
}
const statement = vex.statements[0];
if (statement.vulnerability?.name !== "CVE-2026-146838" ||
    statement.status !== "not_affected" ||
    statement.justification !== "vulnerable_code_not_in_execute_path") {
  throw new Error("VEX statement does not match the reviewed CVE/status/justification.");
}
if (!Array.isArray(statement.products) || statement.products.length !== 1 ||
    statement.products[0]["@id"] !== expectedPrefix) {
  throw new Error("VEX PURL must be scoped to the exact libc6 package version " + expectedPrefix + ".");
}

process.stdout.write(
  "MEDFLOW VEX package binding: PASS\n" +
  "- SBOM package: " + component.purl + "\n" +
  "- VEX package: " + statement.products[0]["@id"] + "\n" +
  "- Qualifier-agnostic PURL matching is documented by Trivy; version remains exact.\n"
);
