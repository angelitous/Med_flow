import http from "k6/http";
import { check } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

function boundedInteger(name, fallback, minimum, maximum) {
  const raw = __ENV[name];
  const value = raw === undefined || raw === "" ? fallback : Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(name + " must be an integer between " + minimum + " and " + maximum);
  }
  return value;
}

function stageLevels(maximum) {
  const levels = [1];
  for (let value = 2; value < maximum; value *= 2) levels.push(value);
  if (levels[levels.length - 1] !== maximum) levels.push(maximum);
  return levels;
}

function isPrivateIpv4(host) {
  const octets = host.split(".").map(Number);
  if (octets.length !== 4 || octets.some(value => !Number.isInteger(value) || value < 0 || value > 255)) {
    return false;
  }
  return octets[0] === 10 ||
    octets[0] === 127 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168);
}

function assertPrivateModelTarget(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("MEDFLOW_MODEL_BASE_URL must be a valid URL");
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const approvedHostname = new Set([
    "localhost",
    "127.0.0.1",
    "::1",
    "medflow-model-runtime",
    "model-runtime",
    "vllm",
    "ollama",
    "host.docker.internal"
  ]).has(host);
  const approvedSuffix = host.endsWith(".internal") || host.endsWith(".local");
  const approvedAddress = isPrivateIpv4(host) || host === "::1" || (host.includes(":") && /^(fc|fd)/i.test(host));

  if (!approvedHostname && !approvedSuffix && !approvedAddress) {
    throw new Error("Model load tests may target only loopback or private/local inference hosts; public hosts are blocked");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== "/") {
    throw new Error("MEDFLOW_MODEL_BASE_URL must be an origin without credentials, path, query parameters or fragments");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("MEDFLOW_MODEL_BASE_URL must use HTTP or HTTPS");
  }
  return parsed.origin.replace(/\/$/, "");
}

const LOAD_PROFILE = __ENV.MEDFLOW_LOAD_PROFILE || "concurrency";
if (!["concurrency", "arrival"].includes(LOAD_PROFILE)) {
  throw new Error("MEDFLOW_LOAD_PROFILE must be 'concurrency' or 'arrival'");
}

const MODEL_BASE_URL = assertPrivateModelTarget(
  __ENV.MEDFLOW_MODEL_BASE_URL || "http://medflow-model-runtime:8000"
);
const MODEL_NAME = (__ENV.MEDFLOW_MODEL_NAME || "").trim();
if (!MODEL_NAME) {
  throw new Error("MEDFLOW_MODEL_NAME is required and must match the model name served by the local runtime");
}

const MAX_VUS = boundedInteger("MEDFLOW_MAX_VUS", 64, 1, 256);
const MAX_RPS = boundedInteger("MEDFLOW_MAX_RPS", 32, 1, 128);
const RAMP_STAGE_SECONDS = boundedInteger("MEDFLOW_RAMP_STAGE_SECONDS", 30, 5, 300);
const SOAK_SECONDS = boundedInteger("MEDFLOW_SOAK_SECONDS", 60, 10, 1800);
const RECOVERY_SECONDS = boundedInteger("MEDFLOW_RECOVERY_SECONDS", 30, 5, 300);
const PROMPT_CHARS = boundedInteger("MEDFLOW_PROMPT_CHARS", 2048, 256, 32768);
const MAX_OUTPUT_TOKENS = boundedInteger("MEDFLOW_MAX_OUTPUT_TOKENS", 256, 16, 1024);
const TIMEOUT_SECONDS = boundedInteger("MEDFLOW_TIMEOUT_SECONDS", 180, 10, 600);

const promptUnit = "MEDFLOW_SYNTHETIC_LOAD_FIXTURE alpha beta gamma delta epsilon zeta. ";
const padding = promptUnit.repeat(Math.ceil(PROMPT_CHARS / promptUnit.length)).slice(0, PROMPT_CHARS);
const prompt = [
  "This request is a synthetic performance fixture. It contains no patient data, protected health information, or real clinical record.",
  "Generate a detailed but neutral synthetic systems-status report with multiple numbered sections. Do not make clinical recommendations or stop after a one-line acknowledgement.",
  "Synthetic context:",
  padding,
  "End the response with the literal marker SYNTHETIC_LOAD_COMPLETE."
].join("\n");

const requestLatency = new Trend("inference_request_latency_ms", true);
const responseWait = new Trend("inference_http_response_wait_ms", true);
const promptTokens = new Counter("inference_prompt_tokens_total");
const outputTokens = new Counter("inference_output_tokens_total");
const successfulRequests = new Rate("inference_success_rate");
const rateLimitedResponses = new Counter("inference_http_429_total");
const serverErrorResponses = new Counter("inference_http_5xx_total");
const missingUsageResponses = new Counter("inference_missing_usage_total");
const malformedResponses = new Counter("inference_malformed_response_total");

const stageDuration = RAMP_STAGE_SECONDS + "s";
const soakDuration = SOAK_SECONDS + "s";
const recoveryDuration = RECOVERY_SECONDS + "s";

const scenarios = LOAD_PROFILE === "concurrency"
  ? {
      inference_concurrency_ramp: {
        executor: "ramping-vus",
        startVUs: 1,
        stages: [
          ...stageLevels(MAX_VUS).map(target => ({ duration: stageDuration, target })),
          { duration: soakDuration, target: MAX_VUS },
          { duration: recoveryDuration, target: 0 }
        ],
        gracefulRampDown: "30s"
      }
    }
  : {
      inference_arrival_rate_ramp: {
        executor: "ramping-arrival-rate",
        startRate: 1,
        timeUnit: "1s",
        preAllocatedVUs: Math.min(MAX_VUS, 32),
        maxVUs: MAX_VUS,
        stages: [
          ...stageLevels(MAX_RPS).map(target => ({ duration: stageDuration, target })),
          { duration: soakDuration, target: MAX_RPS },
          { duration: recoveryDuration, target: 0 }
        ],
        gracefulStop: "30s"
      }
    };

export const options = {
  scenarios,
  noConnectionReuse: false,
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"]
};

export default function () {
  const headers = {
    "content-type": "application/json",
    accept: "application/json"
  };
  if (__ENV.MEDFLOW_MODEL_BEARER_TOKEN) {
    headers.authorization = "Bearer " + __ENV.MEDFLOW_MODEL_BEARER_TOKEN;
  }

  const payload = {
    model: MODEL_NAME,
    messages: [
      {
        role: "user",
        content: prompt
      }
    ],
    max_tokens: MAX_OUTPUT_TOKENS,
    temperature: 0,
    stream: false
  };

  const response = http.post(
    MODEL_BASE_URL + "/v1/chat/completions",
    JSON.stringify(payload),
    {
      headers,
      timeout: TIMEOUT_SECONDS + "s",
      tags: { component: "local-inference", profile: LOAD_PROFILE, model: MODEL_NAME }
    }
  );

  requestLatency.add(response.timings.duration);
  responseWait.add(response.timings.waiting);

  if (response.status === 429) rateLimitedResponses.add(1);
  if (response.status >= 500) serverErrorResponses.add(1);

  let body;
  try {
    body = JSON.parse(response.body || "{}");
  } catch {
    body = null;
    malformedResponses.add(1);
  }

  const content = body?.choices?.[0]?.message?.content;
  const hasContent = typeof content === "string" && content.length > 0;
  const hasUsage = Number.isFinite(body?.usage?.prompt_tokens) &&
    Number.isFinite(body?.usage?.completion_tokens);
  const successful = response.status === 200 && hasContent;

  successfulRequests.add(successful);
  if (successful && hasUsage) {
    promptTokens.add(body.usage.prompt_tokens);
    outputTokens.add(body.usage.completion_tokens);
  } else if (successful && !hasUsage) {
    missingUsageResponses.add(1);
  }

  check(response, {
    "local inference returns HTTP 200": result => result.status === 200,
    "local inference returns non-empty message content": () => hasContent,
    "local inference returns token usage": () => hasUsage
  });
}
