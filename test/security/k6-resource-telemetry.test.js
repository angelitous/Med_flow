import test from "node:test";
import assert from "node:assert/strict";
import {summarizeResourceTelemetry} from "../../security/k6/resource-telemetry-contract.js";

const containers=[
  "timestamp|container|cpu_percent|memory_usage|memory_percent|network_io|block_io",
  "2027-01-02T10:00:00Z|medflow-synthetic-demo|45.00%|200MiB / 512MiB|39.06%|1MB / 2MB|3MB / 0B",
  "2027-01-02T10:00:00Z|medflow-synthetic-demo-db|22.00%|100MiB / 384MiB|26.04%|2MB / 1MB|1MB / 0B",
  "2027-01-02T10:00:00Z|medflow-k6-user-scale|60.00%|300MiB / 1GiB|29.30%|10MB / 8MB|2MB / 0B",
  "2027-01-02T10:00:02Z|medflow-synthetic-demo|70.00%|300MiB / 512MiB|58.59%|2MB / 3MB|4MB / 0B",
  "2027-01-02T10:00:02Z|medflow-synthetic-demo-db|35.00%|150MiB / 384MiB|39.06%|4MB / 2MB|2MB / 0B",
  "2027-01-02T10:00:02Z|medflow-k6-user-scale|72.00%|400MiB / 1GiB|39.06%|20MB / 15MB|4MB / 0B"
].join("\n");

const host=[
  "cpu_count=4",
  "memory_total_kb=8192000",
  "memory_available_before_kb=6000000",
  "timestamp|load_1m|memory_available_kb",
  "2027-01-02T10:00:00Z|1.20|5900000",
  "2027-01-02T10:00:02Z|2.40|5700000"
].join("\n");

const postgres=[
  "timestamp|max_connections|total_connections|active_connections|active_waiting_connections|lock_waiting_connections|deadlocks|xact_commit|xact_rollback|database_bytes",
  "2027-01-02T10:00:00Z|100|12|4|0|0|0|1000|3|12000000",
  "2027-01-02T10:00:02Z|100|40|15|2|1|1|1500|5|12100000"
].join("\n");

test("summarizes app postgres and k6 generator CPU and memory peaks",()=>{
  const result=summarizeResourceTelemetry(containers,postgres,host);
  assert.equal(result.result,"CAPTURED");
  assert.equal(result.containers["medflow-synthetic-demo"].peak_cpu_percent,70);
  assert.equal(result.containers["medflow-synthetic-demo"].peak_memory_percent,58.59);
  assert.equal(result.containers["medflow-k6-user-scale"].peak_memory_bytes,400*1024**2);
  assert.equal(result.interpretation.generator_included,true);
  assert.equal(result.host_runner.logical_cpu_count,4);
  assert.equal(result.host_runner.peak_load_average_1m,2.4);
  assert.equal(result.host_runner.minimum_available_memory_bytes,5700000*1024);
});

test("reports postgres connection saturation indicators and transaction deltas",()=>{
  const result=summarizeResourceTelemetry(containers,postgres,host);
  assert.equal(result.postgresql.peak_total_connections,40);
  assert.equal(result.postgresql.peak_active_connections,15);
  assert.equal(result.postgresql.peak_active_waiting_connections,2);
  assert.equal(result.postgresql.peak_lock_waiting_connections,1);
  assert.equal(result.postgresql.peak_connection_utilization_percent,40);
  assert.equal(result.postgresql.deadlock_delta,1);
  assert.equal(result.postgresql.committed_transactions_delta,500);
  assert.equal(result.postgresql.rolled_back_transactions_delta,2);
});

test("fails when telemetry is missing or malformed",()=>{
  assert.throws(()=>summarizeResourceTelemetry("",postgres,host),/No Docker container resource samples/);
  assert.throws(()=>summarizeResourceTelemetry(containers,"",host),/No PostgreSQL resource samples/);
  assert.throws(()=>summarizeResourceTelemetry(containers,postgres,""),/No host runner resource samples/);
  assert.throws(()=>summarizeResourceTelemetry("time|name|bad\\n",postgres,host),/Malformed Docker resource telemetry/);
});
