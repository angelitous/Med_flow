import test from "node:test";
import assert from "node:assert/strict";
import {summarizePoolDiagnostics} from "../../security/k6/pool-diagnostics-contract.js";

function sample(timestamp,waiting,total=10,idle=0,user=1000000) {
  return JSON.stringify({
    environment:"SYNTHETIC_ONLY",
    sampled_at:timestamp,
    postgres_pool:{max:10,total_count:total,idle_count:idle,waiting_count:waiting},
    process:{
      uptime_seconds:120,
      cpu_microseconds:{user,system:300000},
      memory_bytes:{rss:200000000,heap_used:90000000,heap_total:120000000,external:5000000,array_buffers:1000000}
    }
  });
}

test("captures peak node-postgres total, idle and waiting pool counts",()=>{
  const input=[
    sample("2027-01-02T19:00:00Z",0,10,0,1000000),
    sample("2027-01-02T19:00:02Z",6,10,0,1300000),
    sample("2027-01-02T19:00:04Z",2,10,1,1700000)
  ].join("\n");
  const result=summarizePoolDiagnostics(input);
  assert.equal(result.result,"CAPTURED");
  assert.equal(result.sample_count,3);
  assert.equal(result.pool.peak_total_count,10);
  assert.equal(result.pool.peak_idle_count,1);
  assert.equal(result.pool.peak_waiting_count,6);
  assert.equal(result.pool.samples_with_waiters,2);
  assert.equal(result.diagnosis.pool_waiting_observed,true);
  assert.equal(result.process.cpu_user_delta_microseconds,700000);
});

test("does not claim a pool queue when no sampled waiting clients are present",()=>{
  const input=sample("2027-01-02T19:00:00Z",0,8,3);
  const result=summarizePoolDiagnostics(input);
  assert.equal(result.pool.peak_waiting_count,0);
  assert.equal(result.diagnosis.pool_waiting_observed,false);
  assert.match(result.diagnosis.interpretation,/No node-postgres pool queue/);
});

test("skips sampler error lines but requires at least one valid sample",()=>{
  const input=[
    JSON.stringify({sample_error:"request_timeout",sampled_at:"2027-01-02T19:00:00Z"}),
    sample("2027-01-02T19:00:02Z",1,10,0)
  ].join("\n");
  const result=summarizePoolDiagnostics(input);
  assert.equal(result.invalid_sample_count,1);
  assert.equal(result.sample_count,1);
  assert.throws(()=>summarizePoolDiagnostics(""),/No valid synthetic PostgreSQL pool/);
});

test("rejects impossible pool snapshots",()=>{
  const invalid=JSON.parse(sample("2027-01-02T19:00:00Z",0,11,0));
  assert.throws(()=>summarizePoolDiagnostics(JSON.stringify(invalid)),/No valid synthetic PostgreSQL pool/);
});
