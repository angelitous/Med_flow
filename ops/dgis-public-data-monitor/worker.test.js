import test from "node:test";
import assert from "node:assert/strict";
import {
  inspectDgisIndexHtml,
  inspectSinaiscapHtml,
  PINNED_DGIS_SOURCES,
  runMonitor
} from "./worker.js";

test("DGIS index accepts only both exact pinned package URLs", () => {
  const html = PINNED_DGIS_SOURCES.map((source) =>
    '<a href="' + source.url + '">' + source.fileName + "</a>"
  ).join("\n");
  const result = inspectDgisIndexHtml(html);
  assert.equal(result.status, "pinned_releases_match");
  assert.equal(result.sources.length, 5);
  assert.ok(result.sources.every((source) => source.status === "pinned_release_matches"));
});

test("DGIS index includes descriptors, catalogues and the 2025 CLUES registry", () => {
  const expectedIds = [
    "dgis_resource_catalogues",
    "dgis_resource_descriptors",
    "dgis_clues_annual_2025"
  ];
  const actualIds = PINNED_DGIS_SOURCES.map((source) => source.id);
  for (const id of expectedIds) assert.ok(actualIds.includes(id));
  assert.ok(PINNED_DGIS_SOURCES.every((source) => source.url.startsWith("https://www.dgis.salud.gob.mx/")));
});

test("DGIS index fails closed when a package revision changes", () => {
  const html = PINNED_DGIS_SOURCES.map((source, index) => {
    const url = index === 0 ? source.url.replace("2026.09.23", "2027.01.01") : source.url;
    return '<a href="' + url + '">' + source.fileName + "</a>";
  }).join("\n");
  const result = inspectDgisIndexHtml(html);
  assert.equal(result.status, "review_required");
  assert.equal(result.sources[0].status, "release_drift");
});

test("DGIS link parsing does not recursively decode nested character references", () => {
  const html = PINNED_DGIS_SOURCES.map((source, index) => {
    const url = index === 0
      ? source.url + "&amp;marker=&amp;#38;fragment"
      : source.url;
    return '<a href="' + url + '">' + source.fileName + "</a>";
  }).join("\n");
  const result = inspectDgisIndexHtml(html);
  assert.equal(result.status, "review_required");
  assert.equal(result.sources[0].status, "release_drift");
  assert.match(result.sources[0].candidateUrl, /#38;fragment$/);
});

test("DGIS index rejects matching filenames published outside the approved host", () => {
  const html = PINNED_DGIS_SOURCES.map((source) =>
    '<a href="https://mirror.invalid/' + source.fileName + '">' + source.fileName + "</a>"
  ).join("\n");
  const result = inspectDgisIndexHtml(html);
  assert.equal(result.status, "review_required");
  assert.ok(result.sources.every((source) => source.status === "unsafe_published_link"));
});

test("SINAISCAP is classified as a separate summary and not a package replacement", () => {
  const html = "<p>Datos estimados al 31 de diciembre de 2024.</p>";
  const result = inspectSinaiscapHtml(html);
  assert.equal(result.displayedEstimateCutoff, "31 de diciembre de 2024");
  assert.equal(result.usableAsDgisPackageReplacement, false);
});

test("transport certificate failures are reported without disabling TLS verification", async () => {
  let calls = 0;
  const fetchImpl = async (url) => {
    calls += 1;
    if (url.includes("dgis.salud.gob.mx")) {
      throw new TypeError("certificate verify failed: self-signed certificate");
    }
    return new Response("<p>Datos estimados al 31 de diciembre de 2024.</p>", {
      status: 200,
      headers: { "content-type": "text/html" }
    });
  };

  const report = await runMonitor(fetchImpl);
  assert.equal(calls, 2);
  assert.equal(report.dgis.status, "transport_or_fetch_blocked");
  assert.equal(report.dgis.downloadOrImportAllowed, false);
  assert.equal(report.sinaiscap.status, "secondary_dashboard_available");
  assert.equal(report.governance.tlsVerificationDisabled, false);
  assert.equal(report.governance.rawPackageDownloadPerformed, false);
  assert.equal(report.governance.clinicalCoreWritebackAllowed, false);
});

test("DGIS redirect to an unapproved host is rejected before following it", async () => {
  let calls = 0;
  const fetchImpl = async (url) => {
    calls += 1;
    if (url.includes("dgis.salud.gob.mx")) {
      return new Response(null, {
        status: 302,
        headers: { location: "https://attacker.invalid/redirect" }
      });
    }
    return new Response("Datos estimados al 31 de diciembre de 2024.", { status: 200 });
  };

  const report = await runMonitor(fetchImpl);
  assert.equal(calls, 2);
  assert.equal(report.dgis.status, "transport_or_fetch_blocked");
  assert.match(report.dgis.error.message, /approved HTTPS host/);
  assert.equal(report.sinaiscap.status, "secondary_dashboard_available");
});
