export const WORKSPACE_STATUS_BUCKETS = Object.freeze([
  "0","200","400","401","403","404","408","429","500","502","503","504","other"
]);

const WORKSPACE_STATUS_SET = new Set(WORKSPACE_STATUS_BUCKETS.filter(value=>value!=="other"));

export function workspaceStatusBucket(status) {
  if(!Number.isSafeInteger(status)||status<0) return "other";
  const normalized=String(status);
  if(status===0||WORKSPACE_STATUS_SET.has(normalized))return normalized;
  return "other";
}

export function workspaceStatusMetricName(role,bucket) {
  if(typeof role!=="string"||!/^([a-z][a-z0-9_]{1,31})$/.test(role)) {
    throw new TypeError("A valid synthetic role is required for workspace status metrics.");
  }
  if(!WORKSPACE_STATUS_BUCKETS.includes(bucket)) {
    throw new TypeError("A supported workspace HTTP status bucket is required.");
  }
  return "synthetic_workspace_status_"+role+"_"+bucket;
}
