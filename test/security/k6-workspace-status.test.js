import test from "node:test";
import assert from "node:assert/strict";
import {WORKSPACE_STATUS_BUCKETS,workspaceStatusBucket,workspaceStatusMetricName} from "../../security/k6/workspace-status.js";

test("classifies expected API status codes and transport failures",()=>{
  assert.equal(workspaceStatusBucket(0),"0");
  assert.equal(workspaceStatusBucket(200),"200");
  assert.equal(workspaceStatusBucket(403),"403");
  assert.equal(workspaceStatusBucket(503),"503");
  assert.equal(workspaceStatusBucket(599),"other");
  assert.equal(workspaceStatusBucket(undefined),"other");
  assert.equal(workspaceStatusBucket(-1),"other");
});

test("defines a stable bounded status metric namespace for each synthetic role",()=>{
  assert.ok(WORKSPACE_STATUS_BUCKETS.includes("0"));
  assert.ok(WORKSPACE_STATUS_BUCKETS.includes("403"));
  assert.ok(WORKSPACE_STATUS_BUCKETS.includes("503"));
  assert.ok(WORKSPACE_STATUS_BUCKETS.includes("other"));
  assert.equal(workspaceStatusMetricName("doctor","503"),"synthetic_workspace_status_doctor_503");
  assert.throws(()=>workspaceStatusMetricName("invalid role","200"),TypeError);
  assert.throws(()=>workspaceStatusMetricName("doctor","418"),TypeError);
});
