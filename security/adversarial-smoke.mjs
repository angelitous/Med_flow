import assert from "node:assert/strict";
import http from "node:http";

const host = process.env.MEDFLOW_TEST_HOST || "127.0.0.1";
const port = Number(process.env.MEDFLOW_TEST_PORT || 4173);

function request(path, { method = "GET", body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host,
      port,
      method,
      path,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...headers
      },
      timeout: 5000
    }, res => {
      const chunks = [];
      res.on("data", chunk => chunks.push(chunk));
      res.on("end", () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString("utf8")
      }));
    });
    req.on("timeout", () => req.destroy(new Error("Request timed out")));
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

const results = [];
async function check(name, fn) {
  await fn();
  results.push(name);
  process.stdout.write("PASS " + name + "\n");
}

await check("health endpoint responds", async () => {
  const response = await request("/healthz");
  assert.equal(response.status, 200);
  assert.equal(response.headers["x-content-type-options"], "nosniff");
});

await check("institutional API stays closed in synthetic demo even with spoofed demo role", async () => {
  const response = await request("/core/v1/patients", {
    headers: { "x-demo-role": "director" }
  });
  assert.equal(response.status, 404);
});

await check("internal load diagnostics are hidden without the ephemeral token", async () => {
  const missing = await request("/_internal/medflow/load-diagnostics");
  assert.equal(missing.status, 404);
  const invalid = await request("/_internal/medflow/load-diagnostics", {
    headers: { "x-medflow-load-diagnostics-token": "invalid-token" }
  });
  assert.equal(invalid.status, 404);
});

await check("synthetic hospital endpoint explicitly identifies synthetic data", async () => {
  const response = await request("/api/synthetic-hospital/overview");
  assert.equal(response.status, 200);
  assert.match(response.body, /SYNTHETIC_ONLY/);
});

await check("synthetic-operation query parameters cannot reflect into HTML attributes or elements", async () => {
  const baseline = await request("/synthetic-operations.html");
  assert.equal(baseline.status, 200);
  const marker = "MEDFLOW_ZAP_REFLECTION_PROBE_7f9d2c";
  const attributeBreakout = '42" autofocus onfocus="alert(1)" data-zap="' + marker;
  const elementBreakout = '</option><img src=x onerror=alert(1) data-zap="' + marker + '">';
  const response = await request(
    "/synthetic-operations.html?ageYears=" + encodeURIComponent(attributeBreakout) +
    "&consultationSpecialty=" + encodeURIComponent(elementBreakout)
  );
  assert.equal(response.status, 200);
  assert.match(response.headers["content-type"] || "", /text\/html/i);
  assert.equal(response.body, baseline.body, "query parameters must not change the static HTML response");
  assert.doesNotMatch(response.body, new RegExp(marker));
  assert.doesNotMatch(response.body, /<img\b[^>]*onerror\s*=/i);
  assert.doesNotMatch(response.body, /autofocus\s+onfocus\s*=/i);
  assert.match(response.body, /<input name="ageYears" type="number" min="0" max="120" value="42">/);
  assert.match(response.body, /<option value="MEDICINA_INTERNA" selected>/);
});

await check("oversized request body is rejected", async () => {
  const response = await request("/api/synthetic-hospital/run", {
    method: "POST",
    body: JSON.stringify({ scenarioId: "baseline", padding: "x".repeat(9000) })
  });
  assert.equal(response.status, 413);
});

await check("malformed JSON is rejected", async () => {
  const response = await request("/api/synthetic-hospital/run", {
    method: "POST",
    body: "{"
  });
  assert.equal(response.status, 400);
});

await check("unsupported synthetic API method is rejected", async () => {
  const response = await request("/api/synthetic-hospital/overview", {
    method: "PATCH",
    body: "{}"
  });
  assert.equal(response.status, 405);
});

await check("path traversal cannot return system or environment files", async () => {
  const response = await request("/%2e%2e/%2e%2e/etc/passwd");
  assert.notEqual(response.status, 200);
  assert.doesNotMatch(response.body, /root:x:/);
  assert.doesNotMatch(response.body, /MEDFLOW_DATABASE_URL/);
});

process.stdout.write("\n" + results.length + " adversarial boundary checks passed. Synthetic environment only.\n");
