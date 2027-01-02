import test from "node:test";
import assert from "node:assert/strict";
import { verifyK6Summary, verifyK6UserScaleSummary } from "../../security/k6/summary-contract.js";
import { workspaceStatusMetricName } from "../../security/k6/workspace-status.js";

function fixture(overrides={}) {
  const metrics={
    http_req_failed:{value:0,thresholds:{"rate<0.01":false}},
    checks:{value:1,thresholds:{"rate>0.99":false}},
    http_req_duration:{"p(95)":291.5,"p(99)":391.19,thresholds:{"p(95)<1500":false,"p(99)<3000":false}},
    synthetic_journey_duration:{"p(95)":691,thresholds:{"p(95)<1000":false}},
    iterations:{count:10000,rate:100},
    vus_max:{value:20,min:20,max:20}
  };
  return {metrics:{...metrics,...overrides}};
}
const consoleOutput=[
  "✓ 'rate<0.01' rate=0.00%",
  "✓ 'rate>0.99' rate=100.00%",
  "✓ 'p(95)<1500' p(95)=291.5ms",
  "✓ 'p(99)<3000' p(99)=391.19ms",
  "✓ 'p(95)<1000' p(95)=691ms",
  "iterations.....................: 10000  100.0/s",
  "vus_max........................: 20"
].join("\n");

test("interprets legacy k6 summary-export false as not exceeded",()=>{
  const result=verifyK6Summary(fixture(),consoleOutput);
  assert.equal(result.result,"PASS");
  assert.equal(result.verified_thresholds.length,5);
  assert.ok(result.verified_thresholds.every(item=>item.summary_export_threshold_boolean===false));
  assert.ok(result.note.includes("false means not exceeded"));
});

test("rejects a run that completes fewer than 10000 journeys",()=>{
  const partial=fixture();
  partial.metrics.iterations.count=9999;
  assert.throws(()=>verifyK6Summary(partial,consoleOutput),/expected 10000/);
});

test("rejects a run that exceeds the requested 20 concurrent VUs",()=>{
  const unexpectedConcurrency=fixture();
  unexpectedConcurrency.metrics.vus_max.max=50;
  assert.throws(()=>verifyK6Summary(unexpectedConcurrency,consoleOutput),/expected exactly 20/);
});

test("accepts rounded seconds in console output while evaluating exact JSON milliseconds",()=>{
  const almostPassing=fixture({
    synthetic_journey_duration:{"p(95)":999.3,thresholds:{"p(95)<1000":false}}
  });
  const roundedConsole=consoleOutput.replace("✓ 'p(95)<1000' p(95)=691ms","✓ 'p(95)<1000' p(95)=1s");
  const result=verifyK6Summary(almostPassing,roundedConsole);
  assert.equal(result.result,"PASS");
  assert.equal(result.verified_thresholds.at(-1).observed,999.3);
});

test("reports a real JSON threshold failure when console seconds are rounded",()=>{
  const failedJourney=fixture({
    synthetic_journey_duration:{"p(95)":1009.3,thresholds:{"p(95)<1000":true}}
  });
  const roundedConsole=consoleOutput.replace("✓ 'p(95)<1000' p(95)=691ms","✗ 'p(95)<1000' p(95)=1s");
  assert.throws(()=>verifyK6Summary(failedJourney,roundedConsole),/One or more k6 thresholds failed/);
});

test("fails closed when JSON threshold status contradicts measured values",()=>{
  const invalid=fixture();
  invalid.metrics.http_req_failed.thresholds["rate<0.01"]=true;
  assert.throws(()=>verifyK6Summary(invalid,consoleOutput),/contradicts its measured value/);
});

test("fails closed when console threshold output disagrees with the numeric metrics",()=>{
  const invalid=consoleOutput.replace("✓ 'p(95)<1500' p(95)=291.5ms","✗ 'p(95)<1500' p(95)=291.5ms");
  assert.throws(()=>verifyK6Summary(fixture(),invalid),/console threshold status contradicts/);
});

test("fails closed when the JSON omits p99 or a required threshold",()=>{
  const invalid=fixture();
  delete invalid.metrics.http_req_duration["p(99)"];
  assert.throws(()=>verifyK6Summary(invalid,consoleOutput),/contradicts its measured value/);
});


function userScaleFixture(overrides={}) {
  const metrics={
    http_req_failed:{value:0.001,thresholds:{"rate<0.01":false}},
    checks:{value:1,thresholds:{"rate>0.99":false}},
    http_req_duration:{"p(95)":500,"p(99)":800,thresholds:{"p(95)<1500":false,"p(99)<3000":false}},
    iterations:{count:3000,rate:80},
    vus_max:{value:10000,min:100,max:10000}
  };
  const roleMetrics={
    synthetic_role_iterations_doctor:{count:1200,rate:40},
    synthetic_role_iterations_nurse:{count:1000,rate:33},
    synthetic_role_iterations_admissions:{count:350,rate:12},
    synthetic_role_iterations_medical_records:{count:250,rate:8},
    synthetic_role_iterations_pharmacy:{count:250,rate:8},
    synthetic_role_iterations_quality:{count:180,rate:6},
    synthetic_role_iterations_director:{count:140,rate:5},
    synthetic_role_iterations_it_admin:{count:70,rate:2}
  };
  const workspaceStatusMetrics={};
  for(const [metricName,metric] of Object.entries(roleMetrics)) {
    const role=metricName.replace("synthetic_role_iterations_","");
    const total=metric.count;
    const failed=role==="doctor"?25:0;
    workspaceStatusMetrics[workspaceStatusMetricName(role,"200")]={count:total-failed};
    if(failed>0)workspaceStatusMetrics[workspaceStatusMetricName(role,"503")]={count:failed};
  }
  return {metrics:{...metrics,...roleMetrics,...workspaceStatusMetrics,...overrides}};
}

const userScaleConsoleOutput=[
  "✓ 'rate<0.01' rate=0.10%",
  "✓ 'rate>0.99' rate=100.00%",
  "✓ 'p(95)<1500' p(95)=500ms",
  "✓ 'p(99)<3000' p(99)=800ms",
  "iterations.....................: 3000  80.0/s",
  "vus_max........................: 10000 min=100 max=10000"
].join("\n");

test("verifies 10000 distinct concurrent synthetic client sessions",()=>{
  const result=verifyK6UserScaleSummary(userScaleFixture(),userScaleConsoleOutput);
  assert.equal(result.result,"CAPACITY_WITHIN_ENVELOPE");
  assert.equal(result.execution_profile.target_virtual_users,10000);
  assert.equal(result.execution_profile.observed_max_virtual_users,10000);
  assert.equal(result.execution_profile.target_reached,true);
  assert.deepEqual(result.execution_profile.expected_concurrent_users_by_role,{
    doctor:3500,nurse:3000,admissions:1000,medical_records:700,
    pharmacy:700,quality:500,director:400,it_admin:200
  });
  assert.equal(result.execution_profile.role_iteration_counts_are_unique_users,false);
  assert.equal(result.execution_profile.workspace_http_status_counts_by_role.doctor["503"],25);
  assert.equal(result.execution_profile.workspace_http_status_totals["200"],3415);
  assert.equal(result.execution_profile.workspace_http_status_totals["503"],25);
  assert.equal(result.execution_profile.intentional_rbac_denials_are_excluded_from_http_failure_rate,true);
  assert.ok(result.note.includes("does not validate OIDC"));
});

test("reports the measured saturation point when 10000 users exceed performance thresholds",()=>{
  const overloaded=userScaleFixture({
    http_req_failed:{value:0.02,thresholds:{"rate<0.01":true}},
    checks:{value:0.98,thresholds:{"rate>0.99":true}},
    http_req_duration:{"p(95)":1800,"p(99)":3500,thresholds:{"p(95)<1500":true,"p(99)<3000":true}}
  });
  const output=userScaleConsoleOutput
    .replace("✓ 'rate<0.01' rate=0.10%","✗ 'rate<0.01' rate=2.00%")
    .replace("✓ 'rate>0.99' rate=100.00%","✗ 'rate>0.99' rate=98.00%")
    .replace("✓ 'p(95)<1500' p(95)=500ms","✗ 'p(95)<1500' p(95)=1.8s")
    .replace("✓ 'p(99)<3000' p(99)=800ms","✗ 'p(99)<3000' p(99)=3.5s");
  const result=verifyK6UserScaleSummary(overloaded,output);
  assert.equal(result.result,"CAPACITY_LIMIT_REACHED");
  assert.deepEqual(result.performance_thresholds.map(item=>item.threshold_result),["FAIL","FAIL","FAIL","FAIL"]);
});

test("accepts truncated console seconds while evaluating exact JSON thresholds",()=>{
  const overloaded=userScaleFixture({
    http_req_failed:{value:0.2725,thresholds:{"rate<0.01":true}},
    checks:{value:0.7274,thresholds:{"rate>0.99":true}},
    http_req_duration:{"p(95)":3253.678,"p(99)":3535.7088,thresholds:{"p(95)<1500":true,"p(99)<3000":true}}
  });
  const output=userScaleConsoleOutput
    .replace("✓ 'rate<0.01' rate=0.10%","✗ 'rate<0.01' rate=27.25%")
    .replace("✓ 'rate>0.99' rate=100.00%","✗ 'rate>0.99' rate=72.74%")
    .replace("✓ 'p(95)<1500' p(95)=500ms","✗ 'p(95)<1500' p(95)=3.25s")
    .replace("✓ 'p(99)<3000' p(99)=800ms","✗ 'p(99)<3000' p(99)=3.53s");
  const result=verifyK6UserScaleSummary(overloaded,output);
  assert.equal(result.result,"CAPACITY_LIMIT_REACHED");
  assert.equal(result.performance_thresholds[3].observed,3535.7088);
});

test("still rejects console observations that differ by more than their display precision",()=>{
  const output=userScaleConsoleOutput.replace(
    "✓ 'p(99)<3000' p(99)=800ms",
    "✓ 'p(99)<3000' p(99)=1.2s"
  );
  assert.throws(()=>verifyK6UserScaleSummary(userScaleFixture(),output),/values disagree/);
});

test("distinguishes a run that failed to reach the 10000-user target",()=>{
  const partial=userScaleFixture({
    vus_max:{value:7500,min:100,max:7500}
  });
  const output=userScaleConsoleOutput.replace(
    "vus_max........................: 10000 min=100 max=10000",
    "vus_max........................: 7500 min=100 max=7500"
  );
  const result=verifyK6UserScaleSummary(partial,output);
  assert.equal(result.result,"TARGET_NOT_REACHED");
  assert.equal(result.execution_profile.observed_max_virtual_users,7500);
});

test("fails closed when the user-scale console and JSON VU counts disagree",()=>{
  const output=userScaleConsoleOutput.replace(
    "vus_max........................: 10000 min=100 max=10000",
    "vus_max........................: 9999 min=100 max=9999"
  );
  assert.throws(()=>verifyK6UserScaleSummary(userScaleFixture(),output),/VU counts disagree/);
});

test("fails closed when per-role workspace HTTP status counters are missing",()=>{
  const invalid=userScaleFixture();
  for(const key of Object.keys(invalid.metrics)) {
    if(key.startsWith("synthetic_workspace_status_"))delete invalid.metrics[key];
  }
  assert.throws(()=>verifyK6UserScaleSummary(invalid,userScaleConsoleOutput),/does not contain workspace HTTP status counters/);
});
