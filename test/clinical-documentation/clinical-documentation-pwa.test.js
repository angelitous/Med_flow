import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const serviceWorker = readFileSync(
  new URL("../../public/core/clinical-documentation-sw.js", import.meta.url),
  "utf8"
);

test("PWA service worker never caches query-bearing URLs such as OIDC callbacks", () => {
  const queryGuard = serviceWorker.indexOf("if (url.search) return;");
  const staticCacheGuard = serviceWorker.indexOf("if (!STATIC_ASSETS.includes(url.pathname)) return;");
  assert.notEqual(queryGuard, -1, "query-string requests must bypass CacheStorage");
  assert.ok(staticCacheGuard > queryGuard, "the query guard must run before static-asset cache matching");
});

test("PWA service worker keeps authenticated clinical and OIDC configuration requests network-only", () => {
  for (const route of [
    'url.pathname.startsWith("/core/v1/")',
    'url.pathname === "/core/clinical-documentation/config"',
    'url.pathname.startsWith("/oauth/")',
    'url.pathname.startsWith("/token/")'
  ]) {
    assert.ok(serviceWorker.includes(route), "missing network-only exclusion: " + route);
  }
});

test("PWA static cache list contains only the fixed app shell", () => {
  const staticAssetBlock = serviceWorker.match(/const STATIC_ASSETS = \[([\s\S]*?)\];/);
  assert.ok(staticAssetBlock);
  assert.doesNotMatch(staticAssetBlock[1], /\/core\/v1|clinical-documentation\/config|oauth|token/i);
});
