import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const htmlFiles = [
  "index.html",
  "core/piset.html",
  "synthetic-hospital.html",
  "core/identity-review.html",
  "core/institution-setup.html"
];
const scriptFiles = [
  "app.js",
  "core/piset.js",
  "synthetic-hospital.js",
  "core/identity-review.js",
  "core/institution-setup.js",
  "core/oidc-pkce-client.js"
];

for (const path of htmlFiles) {
  test(`served HTML has no inline style element or attribute: ${path}`, async () => {
    const source = await readFile(new URL(`../../public/${path}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /<style\\b/i);
    assert.doesNotMatch(source, /\\sstyle\\s*=/i);
  });
}

for (const path of scriptFiles) {
  test(`browser entrypoint does not mutate inline styles: ${path}`, async () => {
    const source = await readFile(new URL(`../../public/${path}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\\.style(?:\\s*\\.|\\s*\\[|\\s*=)/i);
    assert.doesNotMatch(source, /\\sstyle\\s*=/i);
  });
}
