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

await check("synthetic hospital endpoint explicitly identifies synthetic data", async () => {
  const response = await request("/api/synthetic-hospital/overview");
  assert.equal(response.status, 200);
  assert.match(response.body, /SYNTHETIC_ONLY/);
});

await check("demo form query parameters are not reflected into HTML attributes", async () => {
  const marker = "MEDFLOW_ZAP_REFLECTION_PROBE_7f9d2c";
  const response = await request("/synthetic-operations.html?ageYears=" + encodeURIComponent(marker) + "&consultationSpecialty=" + encodeURIComponent(marker));
  assert.equal(response.status, 200);
  assert.doesNotMatch(response.body, new RegExp(marker));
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
