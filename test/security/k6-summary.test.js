import test from "node:test";
import assert from "node:assert/strict";
import { verifyK6Summary } from "../../security/k6/summary-contract.js";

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
