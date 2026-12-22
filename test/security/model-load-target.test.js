import assert from "node:assert/strict";
import test from "node:test";
import { assertPrivateModelTarget } from "../../security/k6/local-model-target.js";

test("accepts the default isolated inference service alias", () => {
  assert.equal(
    assertPrivateModelTarget("http://medflow-model-runtime:8000"),
    "http://medflow-model-runtime:8000"
  );
});

test("accepts loopback and RFC1918 model hosts", () => {
  assert.equal(assertPrivateModelTarget("http://127.0.0.1:8000"), "http://127.0.0.1:8000");
  assert.equal(assertPrivateModelTarget("http://10.24.0.8:8000"), "http://10.24.0.8:8000");
  assert.equal(assertPrivateModelTarget("https://192.168.20.7:8443"), "https://192.168.20.7:8443");
});

test("rejects public model providers and public IP addresses", () => {
  assert.throws(() => assertPrivateModelTarget("https://api.openai.com"), /public hosts are blocked/);
  assert.throws(() => assertPrivateModelTarget("http://8.8.8.8:8000"), /public hosts are blocked/);
});

test("rejects credentials, paths, query parameters and fragments", () => {
  assert.throws(() => assertPrivateModelTarget("http://user:secret@127.0.0.1:8000"), /without credentials/);
  assert.throws(() => assertPrivateModelTarget("http://127.0.0.1:8000/v1"), /without credentials/);
  assert.throws(() => assertPrivateModelTarget("http://127.0.0.1:8000?token=secret"), /without credentials/);
  assert.throws(() => assertPrivateModelTarget("http://127.0.0.1:8000#fragment"), /without credentials/);
});

test("rejects unsupported URL schemes", () => {
  assert.throws(() => assertPrivateModelTarget("ftp://127.0.0.1:8000"), /HTTP or HTTPS/);
});
