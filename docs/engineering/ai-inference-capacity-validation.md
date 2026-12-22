# MEDFLOW AI Inference Capacity and Saturation Validation

**Status:** Load-test harness prepared; model-runtime execution blocked until a local inference adapter/runtime is selected and deployed.  
**Scope:** Synthetic, non-clinical workload against an institution-controlled local inference endpoint.  
**Related decisions:** ADR-014; `docs/architecture/ai-agent-runtime-and-governance.md`; `docs/engineering/capacity-and-delivery-guardrails.md`.

## 1. Current implementation boundary

The current MEDFLOW branch does **not** contain an operational AI Gateway, LLM provider adapter, local inference server, or model-generation HTTP route. The AI runtime document is a target architecture and explicitly keeps model/runtime selection implementation-gated. `src/server.js` currently exposes health, synthetic demonstration and institutional workflow routes; it does not perform LLM inference.

The existing `security/k6/medflow-synthetic-load.js` is an isolated application/API probe capped at 20 virtual users. It is not an LLM benchmark. The historical 20-VU result therefore cannot be used as evidence of model concurrency, generated-token throughput, TTFT, or GPU capacity.

This new harness calls an **OpenAI-compatible local model runtime directly** at `/v1/chat/completions`. It measures raw runtime behavior. It bypasses the future MEDFLOW AI Gateway, queue, authorization and domain workflow. After those components exist, a second end-to-end test must enter through the MEDFLOW Gateway and exercise its actual durable queue and policy controls.

## 2. Why two load models are required

The k6 script provides two mutually exclusive profiles:

- `concurrency`: a closed-loop `ramping-vus` test. Each virtual user issues another request after the previous response completes. This discovers how latency and throughput behave as concurrent in-flight generations increase.
- `arrival`: an open-loop `ramping-arrival-rate` test. New iterations are scheduled independently of response time. This exposes queue growth and overload behavior at a controlled request rate. Track `dropped_iterations`: it can mean the load generator cannot allocate enough VUs to sustain the requested rate, not necessarily that the inference server rejected work.

Do not compare these profiles as if they were the same workload. The arrival-rate executor is intentionally independent of system response time; the concurrency profile is not. See the k6 executor guidance in References.

## 3. Guardrails built into the harness

File: `security/k6/medflow-model-inference-load.js`.

- The target defaults to `http://medflow-model-runtime:8000`.
- The target allowlist is isolated in a pure helper and covered by Node regression tests, including rejection of public provider URLs and public IP addresses.
- Only loopback, RFC1918/ULA, `.internal`, `.local`, or explicitly recognized local service hosts are accepted. Public DNS hosts and public addresses are rejected before traffic starts.
- No hospital hostname or external provider URL is a valid target. Run only on an isolated, private test network with the model runtime attached to that same network.
- The prompt is generated synthetic filler. It contains no patient record, PHI, credential or institutional document.
- Defaults are 64 concurrent VUs / 32 iterations per second; hard bounds are 256 VUs / 128 iterations per second. Output generation defaults to 256 tokens and is capped at 1,024 tokens. These are test safety ceilings, not claims about MEDFLOW capacity.
- No pass/fail latency threshold is hard-coded into the saturation run. Overload is an expected observation. The run reports rates, latency, failures and dropped iterations rather than hiding the saturation knee behind a premature green/red threshold.
- Bearer tokens are optional and must be injected through a protected environment file/secret store. Never commit them, print them, or place them in test artifacts.

The harness requires the runtime's served model name in `MEDFLOW_MODEL_NAME` and expects a standard JSON response containing `choices[0].message.content` and `usage.prompt_tokens` / `usage.completion_tokens`.

## 4. Run the local runtime test

Prerequisites: a selected local inference runtime exposing the OpenAI-compatible chat-completions endpoint; Docker; k6 1.8.2; a private Docker network created with `--internal`; and a served model name.

Attach the local inference service to the isolated network using the alias `medflow-model-runtime` (or use a permitted private host). Do not publish the model port to the public internet. The load generator container must join the same internal network.

```bash
docker network create --internal medflow-ai-capacity

# Attach the institution-controlled local model runtime to medflow-ai-capacity
# with the network alias medflow-model-runtime before running k6.

mkdir -p security/reports

docker run --rm \\
  --network medflow-ai-capacity \\
  -e MEDFLOW_MODEL_BASE_URL=http://medflow-model-runtime:8000 \\
  -e MEDFLOW_MODEL_NAME="$MEDFLOW_MODEL_NAME" \\
  -e MEDFLOW_LOAD_PROFILE=concurrency \\
  -e MEDFLOW_MAX_VUS=64 \\
  -e MEDFLOW_RAMP_STAGE_SECONDS=30 \\
  -e MEDFLOW_SOAK_SECONDS=60 \\
  -e MEDFLOW_RECOVERY_SECONDS=30 \\
  -e MEDFLOW_PROMPT_CHARS=2048 \\
  -e MEDFLOW_MAX_OUTPUT_TOKENS=256 \\
  -v "$PWD/security/k6:/scripts:ro" \\
  -v "$PWD/security/reports:/reports:rw" \\
  grafana/k6:1.8.2 \\
  run --summary-export=/reports/inference-concurrency-summary.json \\
  /scripts/medflow-model-inference-load.js
```

For the open arrival-rate profile, change `MEDFLOW_LOAD_PROFILE=arrival`, configure `MEDFLOW_MAX_RPS` (1–128) and size `MEDFLOW_MAX_VUS` (1–256) high enough for the observed request duration. A rising `dropped_iterations` value means the requested arrival rate was not generated; verify load-generator CPU and VU allocation before attributing it to the model.

A longer soak can be run by setting `MEDFLOW_SOAK_SECONDS` up to 3,600 seconds. Increase only one pressure dimension at a time: concurrency, arrival rate, input size, or output token budget. Record the exact model digest/version, quantization, inference-runtime version, serving flags, GPU/CPU, VRAM/RAM, power/thermal state, context length, input-size distribution, output-size budget, warm-up policy and load-generator hardware with every result.

## 5. Metrics and interpretation

The k6 output includes:

- request latency distribution: average, p50, p90, p95, p99 and maximum;
- HTTP response waiting time (for a non-streaming request, this is **not** TTFT);
- successful request rate;
- input and output token counters/rates when the runtime returns usage;
- HTTP 429, HTTP 5xx, malformed response and missing-usage counters;
- total iterations, VUs and, for arrival-rate tests, dropped iterations.

A capacity knee is not simply the point at which the server finally fails. It is the point where additional concurrency or arrival rate stops producing useful throughput while p95/p99 latency, queue wait, pending requests, throttling, timeouts, memory pressure or failures rise sharply. Select an operational admission limit below that knee, leaving measured headroom for critical hospital workflows and burst recovery.

The following must also be collected from the inference runtime / host because k6 cannot infer them reliably from HTTP responses:

- queue depth, queue wait time, in-flight generations and rejected/admitted work;
- prompt tokens/sec and output tokens/sec at the server level;
- GPU utilization, VRAM, KV-cache occupancy, memory fragmentation, power and thermal throttling;
- CPU, RAM, disk/network I/O, process restarts and OOM kills;
- batch size, prefill/decode scheduling, cancellation latency and model-load time.

For streaming-specific metrics—time to first token (TTFT), time to second token, inter-token latency (ITL/TPOT), and streaming output-token throughput—use NVIDIA AIPerf or another streaming-aware LLM benchmark. The k6 harness deliberately uses non-streaming responses, so its waiting-time metric must not be relabeled as TTFT. NVIDIA's current Triton documentation says GenAI-Perf is being phased out and recommends AIPerf for new benchmarking work.

## 6. Proposed validation sequence

1. **Functional baseline:** one user, warm-up separated from measured runs, short/medium/long synthetic input profiles, fixed output-token budget.
2. **Concurrency ladder:** 1 → 2 → 4 → 8 → 16 → 32 → 64 and higher only after inspecting memory and queue behavior. Hold each step, then allow recovery.
3. **Arrival-rate ladder:** 1 → 2 → 4 → 8 → 16 → 32 requests/sec, increasing only while the load generator can sustain the schedule and the model's queue remains bounded.
4. **Spike and recovery:** after identifying sustainable load, perform a separately documented short burst above it, then verify queue drain, latency recovery and absence of stuck jobs.
5. **Soak:** hold a declared production-like workload for 30–60 minutes (or longer where justified) and inspect leaks, thermal throttling, queue drift, restart count and error accumulation.
6. **End-to-end Gateway/queue test:** implement only after the MEDFLOW AI Gateway and durable inference job runtime exist. Validate per-tenant/facility limits, fair scheduling, bounded queue, cancellation, idempotency, retry budget, dead-letter handling, model circuit breaker, failover and continued availability of core workflows while model capacity is exhausted.
7. **Controlled degradation:** when the inference budget is exhausted, defer or reject low-priority work explicitly. Never starve admissions, identity, emergency operational tasks or human-authored workflows to keep background AI jobs running.

Do not run a destructive overload, ZAP active scan, or high-rate load against a live hospital system, public URL, third-party model provider, or system without written scope and a maintenance window. This test is a laboratory capacity measurement, not a production guarantee, model-quality evaluation, clinical validation, or penetration-test certification.

## 7. Unresolved prerequisites before a true MEDFLOW model-capacity claim

- Select and deploy an institution-controlled local inference runtime and specific model.
- Publish model artifact digest, license, tokenizer, quantization, serving configuration and tested hardware.
- Implement the provider-neutral MEDFLOW AI Gateway, including server-side policy, scoped identity, model allowlist, request limits, token/compute budgets, bounded concurrency and queue admission control.
- Implement durable inference jobs with timeout, cancellation, bounded retries, idempotency, checkpoint/status, dead-letter and recovery semantics.
- Add model telemetry without recording prompt/response bodies or PHI in ordinary logs.
- Define task-specific quality gates and latency budgets from the actual mix of administrative, document-extraction, summarization and clinical-draft workflows. No single global latency target should be invented before those tasks and hardware are selected.

Until these prerequisites exist, the correct statement is: **MEDFLOW has a model-runtime capacity test harness ready, but model saturation capacity has not yet been measured.**

## References

- Grafana k6, *Ramping arrival rate executor*: https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/ramping-arrival-rate/ (open-model arrival scheduling and VU allocation).
- Grafana k6, *Arrival-rate VU allocation*: https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/arrival-rate-vu-allocation/ (dropped iterations and load-generator allocation).
- NVIDIA Triton Inference Server, *GenAI-Perf*: https://docs.nvidia.com/deeplearning/triton-inference-server/user-guide/docs/perf_analyzer/genai-perf/README.html (lists LLM inference metrics and notes the transition to AIPerf).
- NVIDIA AIPerf, *Metrics reference*: https://docs.nvidia.com/aiperf/reference/ai-perf-metrics-reference (TTFT and ITL definitions).
