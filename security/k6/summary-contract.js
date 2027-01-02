import { expectedRolePopulation } from "./user-population.js";
import { WORKSPACE_STATUS_BUCKETS, workspaceStatusMetricName } from "./workspace-status.js";
const EXPECTED_THRESHOLDS = [
  {metric:"http_req_failed",expression:"rate<0.01",key:"value",operator:"<",limit:0.01,consoleKey:"rate",scale:0.01},
  {metric:"checks",expression:"rate>0.99",key:"value",operator:">",limit:0.99,consoleKey:"rate",scale:0.01},
  {metric:"http_req_duration",expression:"p(95)<1500",key:"p(95)",operator:"<",limit:1500,consoleKey:"p(95)",scale:1},
  {metric:"http_req_duration",expression:"p(99)<3000",key:"p(99)",operator:"<",limit:3000,consoleKey:"p(99)",scale:1},
  {metric:"synthetic_journey_duration",expression:"p(95)<1000",key:"p(95)",operator:"<",limit:1000,consoleKey:"p(95)",scale:1}
];

const EXPECTED_ITERATIONS = 10000;
const EXPECTED_MAX_VUS = 20;

function compare(value,operator,limit) {
  if(!Number.isFinite(value))return false;
  return operator==="<"?value<limit:value>limit;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
}

export function verifyK6Summary(summary,consoleOutput) {
  if(!summary || typeof summary!=="object" || !summary.metrics || typeof consoleOutput!=="string") {
    throw new TypeError("A k6 summary object and its console output are required.");
  }
  const lines=consoleOutput.split(/\r?\n/);
  const completedIterations=summary.metrics.iterations?.count;
  if(completedIterations!==EXPECTED_ITERATIONS) {
    throw new Error("The k6 run completed "+String(completedIterations)+" journeys; expected 10000.");
  }
  const maxVus=summary.metrics.vus_max?.max;
  if(maxVus!==EXPECTED_MAX_VUS) {
    throw new Error("The k6 run reached "+String(maxVus)+" VUs; expected exactly 20.");
  }
  const parseConsoleCount=(label)=>{
    const expression=new RegExp("^\\s*"+label+"[. ]*:");
    const line=lines.find(item=>expression.test(item));
    if(!line) throw new Error("The k6 console output does not contain "+label+".");
    const match=line.match(new RegExp("^\\s*"+label+"[. ]*:\\s*([0-9,]+)"));
    if(!match) throw new Error("Cannot parse the k6 console count for "+label+".");
    return Number(match[1].replaceAll(",",""));
  };
  if(parseConsoleCount("iterations")!==EXPECTED_ITERATIONS) {
    throw new Error("The k6 console does not confirm exactly 10000 completed journeys.");
  }
  if(parseConsoleCount("vus_max")!==EXPECTED_MAX_VUS) {
    throw new Error("The k6 console does not confirm exactly 20 maximum VUs.");
  }
  const checks=[];
  for(const expected of EXPECTED_THRESHOLDS) {
    const metric=summary.metrics[expected.metric];
    if(!metric || typeof metric!=="object")throw new Error("Missing k6 metric: "+expected.metric);
    const observed=metric[expected.key];
    const passed=compare(observed,expected.operator,expected.limit);
    const exceeded=metric.thresholds?.[expected.expression];
    if(typeof exceeded!=="boolean") {
      throw new Error("Missing summary-export threshold flag: "+expected.metric+" "+expected.expression);
    }
    // In k6's legacy --summary-export format, true means a threshold was exceeded (failed).
    if(exceeded===passed) {
      throw new Error("The summary-export threshold flag contradicts its measured value: "+expected.metric+" "+expected.expression);
    }
    const outputLine=lines.find(line=>line.includes("'"+expected.expression+"'"));
    if(!outputLine)throw new Error("The k6 console output does not contain threshold "+expected.expression);
    if(!outputLine.includes(passed?"✓":"✗")) {
      throw new Error("The k6 console threshold status contradicts the measured value: "+expected.expression);
    }
    const consoleMatch=outputLine.match(new RegExp(escapeRegex(expected.consoleKey)+"=([0-9]+(?:\\.[0-9]+)?)(ms|s|%)?"));
    if(!consoleMatch)throw new Error("Cannot parse the console observation for "+expected.expression);
    const consoleNumber=Number(consoleMatch[1]);
    const consoleUnit=consoleMatch[2]||"";
    const unitScale=consoleUnit==="s"?1000:consoleUnit==="%"?0.01:1;
    const consoleValue=consoleNumber*unitScale;
    const decimalPlaces=(consoleMatch[1].split(".")[1]||"").length;
    const displayPrecisionTolerance=Math.pow(10,-decimalPlaces)*unitScale;
    const floatingPointTolerance=Math.max(
      Number.EPSILON*Math.max(1,Math.abs(consoleValue),Math.abs(observed))*8,
      1e-9
    );
    const tolerance=displayPrecisionTolerance+floatingPointTolerance;
    if(Math.abs(consoleValue-observed)>tolerance) {
      throw new Error("The k6 console and JSON metric values disagree for "+expected.metric+" "+expected.expression);
    }
    checks.push({
      metric:expected.metric,
      expression:expected.expression,
      observed,
      threshold_result:passed?"PASS":"FAIL",
      summary_export_threshold_boolean:exceeded,
      summary_export_semantics:"true_means_threshold_exceeded",
      console_result:passed?"PASS":"FAIL"
    });
  }
  const failed=checks.filter(item=>item.threshold_result!=="PASS"||item.console_result!=="PASS");
  if(failed.length)throw new Error("One or more k6 thresholds failed.");
  return {
    schema_version:"medflow.k6-threshold-verification.v1",
    result:"PASS",
    source:"k6 --summary-export JSON cross-checked against k6 CLI threshold output",
    verified_thresholds:checks,
    execution_profile:{
      completed_journeys:completedIterations,
      maximum_virtual_users:maxVus,
      concurrency_contract:"20 fixed VUs; 10000 shared full-journey iterations"
    },
    note:"Legacy k6 summary-export booleans are inverted from pass/fail labels: false means not exceeded; true means exceeded."
  };
}


const EXPECTED_USER_SCALE_VUS = 10000;
const USER_SCALE_THRESHOLDS = [
  {metric:"http_req_failed",expression:"rate<0.01",key:"value",operator:"<",limit:0.01,consoleKey:"rate"},
  {metric:"checks",expression:"rate>0.99",key:"value",operator:">",limit:0.99,consoleKey:"rate"},
  {metric:"http_req_duration",expression:"p(95)<1500",key:"p(95)",operator:"<",limit:1500,consoleKey:"p(95)"},
  {metric:"http_req_duration",expression:"p(99)<3000",key:"p(99)",operator:"<",limit:3000,consoleKey:"p(99)"}
];

export function verifyK6UserScaleSummary(summary,consoleOutput) {
  if(!summary || typeof summary!=="object" || !summary.metrics || typeof consoleOutput!=="string") {
    throw new TypeError("A k6 user-scale summary object and its console output are required.");
  }

  const lines=consoleOutput.split(/\r?\n/);
  const observedMaxVus=summary.metrics.vus_max?.max;
  const completedIterations=summary.metrics.iterations?.count;
  if(!Number.isFinite(observedMaxVus) || observedMaxVus<1) {
    throw new Error("The k6 user-scale summary does not contain a valid maximum VU count.");
  }
  if(!Number.isInteger(completedIterations) || completedIterations<1) {
    throw new Error("The k6 user-scale run completed no measurable user-session iterations.");
  }

  const parseConsoleCount=(label)=>{
    const expression=new RegExp("^\\s*"+label+"[. ]*:");
    const line=lines.find(item=>expression.test(item));
    if(!line) throw new Error("The k6 console output does not contain "+label+".");
    const match=line.match(new RegExp("^\\s*"+label+"[. ]*:\\s*([0-9,]+)"));
    if(!match) throw new Error("Cannot parse the k6 console count for "+label+".");
    return Number(match[1].replaceAll(",",""));
  };

  if(parseConsoleCount("iterations")!==completedIterations) {
    throw new Error("The k6 console and JSON iteration counts disagree.");
  }
  if(parseConsoleCount("vus_max")!==observedMaxVus) {
    throw new Error("The k6 console and JSON maximum VU counts disagree.");
  }

  const checks=[];
  for(const expected of USER_SCALE_THRESHOLDS) {
    const metric=summary.metrics[expected.metric];
    if(!metric || typeof metric!=="object") {
      throw new Error("Missing k6 user-scale metric: "+expected.metric);
    }
    const observed=metric[expected.key];
    const passed=compare(observed,expected.operator,expected.limit);
    const exceeded=metric.thresholds?.[expected.expression];
    if(typeof exceeded!=="boolean") {
      throw new Error("Missing user-scale threshold flag: "+expected.metric+" "+expected.expression);
    }
    if(exceeded===passed) {
      throw new Error("The user-scale summary threshold flag contradicts its measured value: "+expected.metric+" "+expected.expression);
    }

    const outputLine=lines.find(line=>line.includes("'"+expected.expression+"'"));
    if(!outputLine) {
      throw new Error("The k6 console output does not contain user-scale threshold "+expected.expression);
    }
    if(!outputLine.includes(passed?"✓":"✗")) {
      throw new Error("The k6 console threshold status contradicts the measured user-scale value: "+expected.expression);
    }
    const consoleMatch=outputLine.match(new RegExp(escapeRegex(expected.consoleKey)+"=([0-9]+(?:\\.[0-9]+)?)(ms|s|%)?"));
    if(!consoleMatch) {
      throw new Error("Cannot parse the console observation for user-scale threshold "+expected.expression);
    }
    const consoleNumber=Number(consoleMatch[1]);
    const consoleUnit=consoleMatch[2]||"";
    const unitScale=consoleUnit==="s"?1000:consoleUnit==="%"?0.01:1;
    const decimalPlaces=(consoleMatch[1].split(".")[1]||"").length;
    const consoleValue=consoleNumber*unitScale;
    const displayPrecisionTolerance=Math.pow(10,-decimalPlaces)*unitScale;
    const floatingPointTolerance=Math.max(
      Number.EPSILON*Math.max(1,Math.abs(consoleValue),Math.abs(observed))*8,
      1e-9
    );
    const tolerance=displayPrecisionTolerance+floatingPointTolerance;
    if(Math.abs(consoleValue-observed)>tolerance) {
      throw new Error("The k6 console and JSON user-scale values disagree for "+expected.metric+" "+expected.expression);
    }
    checks.push({
      metric:expected.metric,
      expression:expected.expression,
      observed,
      threshold_result:passed?"PASS":"FAIL",
      summary_export_threshold_boolean:exceeded,
      summary_export_semantics:"true_means_threshold_exceeded",
      console_result:passed?"PASS":"FAIL"
    });
  }

  const rolePopulation=expectedRolePopulation(observedMaxVus);
  const roleIterationCounts={};
  for(const role of Object.keys(rolePopulation)) {
    const metric=summary.metrics["synthetic_role_iterations_"+role];
    const count=metric?.count;
    if(!Number.isFinite(count)||count<0) {
      throw new Error("Missing per-role synthetic iteration metric for "+role);
    }
    roleIterationCounts[role]=count;
  }

  const workspaceStatusCountsByRole={};
  const workspaceStatusTotals=Object.fromEntries(WORKSPACE_STATUS_BUCKETS.map(bucket=>[bucket,0]));
  for(const role of Object.keys(rolePopulation)) {
    const roleCounts={};
    for(const bucket of WORKSPACE_STATUS_BUCKETS) {
      const metric=summary.metrics[workspaceStatusMetricName(role,bucket)];
      const count=metric===undefined?0:metric?.count;
      if(!Number.isSafeInteger(count)||count<0) {
        throw new Error("Invalid workspace HTTP status counter for "+role+" status "+bucket);
      }
      roleCounts[bucket]=count;
      workspaceStatusTotals[bucket]+=count;
    }
    workspaceStatusCountsByRole[role]=roleCounts;
  }
  const workspaceResponseTotal=Object.values(workspaceStatusTotals).reduce((total,count)=>total+count,0);
  if(workspaceResponseTotal===0) {
    throw new Error("The k6 user-scale summary does not contain workspace HTTP status counters.");
  }

  const failed=checks.filter(item=>item.threshold_result!=="PASS"||item.console_result!=="PASS");
  const targetReached=observedMaxVus>=EXPECTED_USER_SCALE_VUS;
  const result=failed.length
    ?"CAPACITY_LIMIT_REACHED"
    :!targetReached
      ?"TARGET_NOT_REACHED"
      :"CAPACITY_WITHIN_ENVELOPE";

  return {
    schema_version:"medflow.k6-user-scale-verification.v1",
    result,
    source:"k6 summary-export JSON cross-checked against k6 CLI output",
    execution_profile:{
      target_virtual_users:EXPECTED_USER_SCALE_VUS,
      observed_max_virtual_users:observedMaxVus,
      target_reached:targetReached,
      completed_session_iterations:completedIterations,
      expected_concurrent_users_by_role:rolePopulation,
      role_iteration_counts:roleIterationCounts,
      role_iteration_counts_are_unique_users:false,
      role_mix_assumption:"Synthetic workload scenario only; not derived from a real hospital staffing roster.",
      workspace_http_status_counts_by_role:workspaceStatusCountsByRole,
      workspace_http_status_totals:workspaceStatusTotals,
      workspace_http_response_count:workspaceResponseTotal,
      intentional_rbac_denials_are_excluded_from_http_failure_rate:true,
      concurrency_contract:"Ramp to 10000 simultaneous synthetic client sessions; one k6 VU represents one independent client session."
    },
    performance_thresholds:checks,
    note:"Read-only synthetic DEMO traffic. x-medflow-synthetic-vu is a load-test correlation header; x-demo-role does not validate OIDC or real user-account authentication. No encounters are created and no beds or inventory are mutated."
  };
}
