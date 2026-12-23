import test from "node:test";
import assert from "node:assert/strict";
import { createScopeCircuitBreaker } from "../../src/integration/partner-sandbox/worker-resilience.js";

test("scope breakers are independent and open after consecutive failures", () => {
  let now = 1000;
  const breaker = createScopeCircuitBreaker({
    failureThreshold: 2,
    baseCooldownMs: 5000,
    maxCooldownMs: 20000,
    now: () => now
  });
  breaker.recordFailure("tenant-a:facility-a");
  assert.equal(breaker.acquire("tenant-a:facility-a").allowed, true);
  breaker.recordFailure("tenant-a:facility-a");
  assert.equal(breaker.acquire("tenant-a:facility-a").allowed, false);
  assert.equal(breaker.acquire("tenant-b:facility-b").allowed, true);
  assert.deepEqual(breaker.snapshot(), {
    trackedScopes: 2, openScopes: 1, halfOpenScopes: 0
  });
});

test("half-open permits only one probe and success closes the circuit", () => {
  let now = 1000;
  const breaker = createScopeCircuitBreaker({
    failureThreshold: 1,
    baseCooldownMs: 2000,
    maxCooldownMs: 8000,
    now: () => now
  });
  breaker.recordFailure("scope-a");
  assert.equal(breaker.acquire("scope-a").allowed, false);
  now += 2000;
  assert.deepEqual(breaker.acquire("scope-a"), {
    allowed: true, probe: true, retryAt: null, state: "half_open"
  });
  assert.equal(breaker.acquire("scope-a").allowed, false);
  breaker.recordSuccess("scope-a");
  assert.equal(breaker.acquire("scope-a").state, "closed");
  assert.deepEqual(breaker.snapshot(), {
    trackedScopes: 1, openScopes: 0, halfOpenScopes: 0
  });
});

test("authorization failures open immediately and abandoned probes can be retried", () => {
  let now = 0;
  const breaker = createScopeCircuitBreaker({
    failureThreshold: 3,
    baseCooldownMs: 1000,
    now: () => now
  });
  breaker.recordFailure("scope-a", { openImmediately: true });
  assert.equal(breaker.acquire("scope-a").allowed, false);
  now = 1000;
  assert.equal(breaker.acquire("scope-a").probe, true);
  assert.equal(breaker.acquire("scope-a").allowed, false);
  breaker.abandon("scope-a");
  assert.equal(breaker.acquire("scope-a").probe, true);
});
