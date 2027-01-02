import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

function resolveLocalDemoOrigin(value) {
  let url;
  try { url = new URL(value); }
  catch { throw new Error("MEDFLOW_DEMO_ORIGIN must be an absolute loopback URL"); }
  const rawHostname = url.hostname.toLowerCase();
  const hostname = rawHostname.startsWith("[") && rawHostname.endsWith("]")
    ? rawHostname.slice(1, -1)
    : rawHostname;
  if (!["http:", "https:"].includes(url.protocol) ||
      !["127.0.0.1", "localhost", "::1"].includes(hostname) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("MEDFLOW_DEMO_ORIGIN is restricted to a local loopback origin");
  }
  return url.origin;
}

const origin = resolveLocalDemoOrigin(process.env.MEDFLOW_DEMO_ORIGIN || "http://127.0.0.1:4173");
const args = process.argv.slice(2);
const exercise = args.includes("--exercise");
const verifyArg = args.find((arg) => arg.startsWith("--verify-encounter="));
const verifyEncounterId = verifyArg ? verifyArg.slice("--verify-encounter=".length) : null;
const verifyTaskArg = args.find((arg) => arg.startsWith("--verify-task="));
const verifyTaskId = verifyTaskArg ? verifyTaskArg.slice("--verify-task=".length) : null;
const verifyVoiceArg = args.find((arg) => arg.startsWith("--verify-voice-session="));
const verifyVoiceSessionId = verifyVoiceArg ? verifyVoiceArg.slice("--verify-voice-session=".length) : null;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(path, options = {}) {
  const { timeoutMs = 10000, ...fetchOptions } = options;
  const response = await fetch(origin + path, {
    ...fetchOptions,
    headers: {
      accept: "application/json",
      "x-demo-role": "director",
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error("Expected JSON from " + path + ", received HTTP " + response.status);
    }
  }
  if (!response.ok) {
    throw new Error(path + ": " + (payload?.error?.message || ("HTTP " + response.status)));
  }
  return payload;
}

async function page(path) {
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(10000) });
  assert(response.ok, "Presentation page " + path + " returned HTTP " + response.status);
  const html = await response.text();
  assert(html.includes("MEDFLOW"), "Presentation page " + path + " does not contain the MEDFLOW shell");
}

async function smoke() {
  const health = await request("/healthz");
  assert(health?.status === "ok", "/healthz did not report status=ok");

  const apiHealth = await request("/api/health");
  const apiHealthData = apiHealth?.data || apiHealth;
  assert(apiHealthData?.status === "ok", "/api/health did not report status=ok");
  assert(apiHealthData?.syntheticVoiceCustody === "local-aes256gcm",
    "The local synthetic voice custody store and key must be configured");
  assert(apiHealthData?.syntheticOperationsPersistence === "dedicated-postgresql-schema",
    "The synthetic operations PostgreSQL persistence is not configured");

  const [overviewResponse, hospitalsResponse, workforceResponse, taskBoardResponse] = await Promise.all([
    request("/api/synthetic-operations/overview"),
    request("/api/synthetic-operations/hospitals"),
    request("/api/synthetic-operations/workforce"),
    request("/api/synthetic-operations/tasks")
  ]);
  const overview = overviewResponse?.data;
  const hospitals = hospitalsResponse?.data;
  const campusProjectionResponse = await request("/api/synthetic-operations/campus-projection");
  const campusProjection = campusProjectionResponse?.data;
  assert(campusProjectionResponse?.environment === "SYNTHETIC_ONLY", "Campus projection must identify its synthetic environment");
  assert(campusProjection?.persistence === "postgresql-dedicated-synthetic-schema" &&
    campusProjection?.sourceSchema === "synthetic_demo", "Campus projection must use canonical PostgreSQL operations");
  assert(campusProjection?.hospitals?.length === hospitals?.length, "Dashboard and campus projection must expose the same hospital registry");
  assert(campusProjection?.beds?.length === overview?.totals?.inventoryBeds, "Campus live bed inventory must match the canonical PostgreSQL overview");
  assert(overviewResponse?.environment === "SYNTHETIC_ONLY", "Synthetic operations did not identify its environment");
  assert(overview?.persistence === "postgresql-dedicated-synthetic-schema", "Synthetic operations is not PostgreSQL-backed");
  assert(overview?.clinicalCoreWriteback === false, "Synthetic operations must not write to the clinical Core");
  assert(overview?.reconciliation?.bedStatusDiscrepancies === 0, "Synthetic bed reconciliation is inconsistent");
  assert(Array.isArray(hospitals) && hospitals.length >= 3, "The synthetic hospital network must expose at least three modeled hospitals");
  assert(hospitals.every((hospital) => Array.isArray(hospital.services) && hospital.services.length > 0),
    "A modeled hospital has no service catalogue");
  assert(workforceResponse?.environment === "SYNTHETIC_ONLY" && workforceResponse?.data,
    "The synthetic Workforce projection is unavailable");
  assert(taskBoardResponse?.environment === "SYNTHETIC_ONLY" &&
    taskBoardResponse?.data?.persistence === "postgresql-dedicated-synthetic-schema" &&
    taskBoardResponse?.data?.clinicalCoreWriteback === false &&
    Array.isArray(taskBoardResponse?.data?.tasks) && taskBoardResponse.data.tasks.length >= 9,
    "The persisted synthetic task queue is unavailable or incomplete");

  await request("/api/demo/manifest");
  await request("/api/synthetic-hospital/overview");
  const planningManifest = await request("/api/strategic-planning/manifest");
  assert(planningManifest?.environment === "DEMO", "The Querétaro strategic planning lab must identify its synthetic environment");
  assert(planningManifest?.data?.geographicModel?.municipalities?.length === 18, "The strategic planning lab must expose the 18 declared municipal planning nodes");
  const planningRun = await request("/api/strategic-planning/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ seed: 20270102, horizonYears: 5, replications: 10, scenarioIds: ["baseline", "supplier_disruption", "combined_stress"] }),
    timeoutMs: 30000
  });
  assert(planningRun?.environment === "DEMO" && planningRun?.data?.interpretation?.calibration === "NOT_CALIBRATED",
    "The bounded Querétaro strategic scenario did not return its public-data-seeded synthetic/not-calibrated governance metadata");
  assert(planningRun?.data?.metadata?.horizonYears === 5 && planningRun?.data?.metadata?.replications === 10,
    "The strategic planning lab did not complete the default interactive horizon and replication count");
  assert(typeof planningRun?.data?.metadata?.sourceCommit === "string" &&
    planningRun.data.metadata.sourceCommit !== "not-provided",
    "The strategic planning image did not embed its source commit for result reproducibility");
  assert(planningRun?.data?.scenarios?.length === 3 && planningRun.data.scenarios.every(scenario => scenario.years?.length === 5),
    "The strategic planning lab did not return the three five-year default scenarios");
  const scenarios = await request("/api/synthetic-hospital/scenarios");
  assert(scenarios?.data || Array.isArray(scenarios), "The campus scenario catalogue is unavailable");

  await Promise.all([
    page("/"),
    page("/synthetic-operations.html"),
    page("/synthetic-hospital.html"),
    page("/strategic-planning.html"),
    page("/synthetic-voice.html")
  ]);

  return {
    hospitals: hospitals.length,
    inventoryBeds: overview.totals.inventoryBeds,
    persistedTasks: taskBoardResponse.data.tasks.length,
    strategicPlanning: {
      modelVersion: planningManifest.data.modelVersion,
      municipalityPlanningNodes: planningManifest.data.planningNodeCount,
      seed: planningRun.data.metadata.seed,
      scenarios: planningRun.data.scenarios.length,
      calibration: planningRun.data.interpretation.calibration
    }
  };
}


function buildSyntheticWav(durationMs = 1000) {
  const sampleRate = 16000;
  const frameCount = Math.floor(sampleRate * durationMs / 1000);
  const dataBytes = frameCount * 2;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write("RIFF", 0, "ascii");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVE", 8, "ascii");
  wav.write("fmt ", 12, "ascii");
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36, "ascii");
  wav.writeUInt32LE(dataBytes, 40);
  for (let frame = 0; frame < frameCount; frame++) {
    const sample = Math.round(Math.sin(2 * Math.PI * 440 * frame / sampleRate) * 6000);
    wav.writeInt16LE(sample, 44 + frame * 2);
  }
  return wav;
}

async function createAndCustodySyntheticVoice(encounterId) {
  const sessionResponse = await request("/api/synthetic-voice/sessions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      encounterId,
      captureMode: "push_to_talk",
      locale: "es-MX",
      demoNoticeAcknowledged: true,
      fictionalContentAcknowledged: true
    })
  });
  const session = sessionResponse?.data;
  assert(session?.voiceSessionId && session.status === "authorized",
    "Synthetic voice session authorization failed: " + JSON.stringify({
      environment: sessionResponse?.environment,
      dataKeys: Object.keys(session || {}),
      status: session?.status
    }));
  const wav = buildSyntheticWav(1200);
  const uploadResponse = await fetch(origin + "/api/synthetic-voice/sessions/" + session.voiceSessionId + "/audio", {
    method: "POST",
    headers: { "content-type": "audio/wav", "x-demo-role": "director" },
    body: wav,
    signal: AbortSignal.timeout(10000)
  });
  const uploadPayload = await uploadResponse.json().catch(() => ({}));
  assert(uploadResponse.status === 201 && uploadPayload?.data?.status === "source_available",
    "Synthetic original audio was not custodied: " + (uploadPayload.error?.message || uploadResponse.status));
  const expectedSha = createHash("sha256").update(wav).digest("hex");
  assert(uploadPayload.data.source.sha256 === expectedSha,
    "Custody manifest SHA-256 does not match the original PCM WAV");
  assert(uploadPayload.data.source.encryptionAlgorithm === "AES-256-GCM",
    "Synthetic audio must be encrypted with AES-256-GCM");
  assert(uploadPayload.data.source.durationMs === 1200,
    "Custody manifest duration does not match the original PCM WAV");

  const playback = await fetch(origin + "/api/synthetic-voice/sessions/" + session.voiceSessionId + "/audio", {
    headers: { "x-demo-role": "director" },
    signal: AbortSignal.timeout(10000)
  });
  assert(playback.status === 200, "Custodied audio cannot be decrypted for local playback");
  const restoredBytes = Buffer.from(await playback.arrayBuffer());
  assert(createHash("sha256").update(restoredBytes).digest("hex") === expectedSha,
    "Decrypted playback does not match the original source SHA-256");
  assert(playback.headers.get("x-medflow-audio-sha256") === expectedSha,
    "Decrypted playback response omitted the verified source hash");

  const transcriptResponse = await request("/api/synthetic-voice/sessions/" + session.voiceSessionId + "/transcript-candidate", {
    method: "POST",
    body: JSON.stringify({ text: "Narración ficticia de prueba MEDFLOW: escenario sintético de admisión y coordinación hospitalaria." })
  });
  const transcript = transcriptResponse?.data;
  assert(transcript?.status === "candidate_pending_review" && transcript.transcript?.kind === "manual_candidate",
    "Manual transcript candidate was not saved as a candidate");
  const reviewResponse = await request("/api/synthetic-voice/sessions/" + session.voiceSessionId + "/demo-review", {
    method: "POST",
    body: JSON.stringify({ decision: "accept" })
  });
  const review = reviewResponse?.data;
  assert(review?.status === "demo_reviewed" && review.review?.type === "SIMULATED_DEMO_REVIEW",
    "Synthetic voice transcript was not recorded as a simulated review");
  assert(review.review.clinicalAttestation === false,
    "Synthetic voice review must never create a clinical attestation");
  return {
    voiceSessionId: session.voiceSessionId,
    sourceSha256: expectedSha,
    encryptionAlgorithm: review.source.encryptionAlgorithm,
    sourceDurationMs: review.source.durationMs,
    transcriptKind: review.transcript.kind,
    transcriptRevision: review.transcript.revision,
    reviewType: review.review.type,
    clinicalAttestation: review.review.clinicalAttestation
  };
}

async function verifyPersistedVoiceSession(sessionId, expectedSha) {
  assert(/^[0-9a-f-]{36}$/i.test(sessionId), "Invalid synthetic voice session UUID");
  const sessionResponse = await request("/api/synthetic-voice/sessions/" + sessionId);
  const session = sessionResponse?.data;
  assert(session?.status === "demo_reviewed", "Voice custody lifecycle did not survive application restart");
  assert(session?.source?.sha256 === expectedSha, "Voice session metadata SHA-256 changed after restart");
  assert(session?.review?.clinicalAttestation === false, "Voice review must remain non-clinical after restart");
  const response = await fetch(origin + "/api/synthetic-voice/sessions/" + sessionId + "/audio", {
    headers: { "x-demo-role": "director" },
    signal: AbortSignal.timeout(10000)
  });
  assert(response.status === 200, "Encrypted audio object was not recoverable after application restart");
  const bytes = Buffer.from(await response.arrayBuffer());
  const restoredSha = createHash("sha256").update(bytes).digest("hex");
  assert(restoredSha === expectedSha, "Audio recovered after restart failed SHA-256 verification");
  return {
    voiceSessionId: sessionId,
    status: session.status,
    sourceSha256: restoredSha,
    encryptionAlgorithm: session.source.encryptionAlgorithm,
    transcriptKind: session.transcript.kind,
    reviewType: session.review.type,
    clinicalAttestation: session.review.clinicalAttestation
  };
}

async function createAndCompleteJourney(hospitals) {
  const source = hospitals[0];
  const destination = hospitals.find((hospital) => hospital.id !== source.id);
  assert(destination, "At least two hospitals are required to demonstrate a transfer");
  const sourceService = source.services[0];
  const destinationService = destination.services[0];

  const createdResponse = await request("/api/synthetic-operations/journeys", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      hospitalId: source.id,
      serviceId: sourceService.id,
      triageAcuity: 3,
      ageYears: 42,
      sexAtRegistration: "F",
      observations: [
        { metricCode: "heart_rate", value: 82, unitCode: "bpm" },
        { metricCode: "oxygen_saturation", value: 97, unitCode: "%" }
      ],
      evolutionNote: "Synthetic E2E journey; no real patient data.",
      consultationSpecialty: "MEDICINA_INTERNA",
      idempotencyKey: "demo-e2e-create-" + randomUUID()
    })
  });
  const created = createdResponse?.data;
  assert(created?.encounter?.id && created?.patient?.reference, "Synthetic encounter creation failed");
  const encounterId = created.encounter.id;
  const voiceCustody = await createAndCustodySyntheticVoice(encounterId);
  const intakeTaskBoard = await request("/api/synthetic-operations/tasks");
  const consultationTask = (intakeTaskBoard?.data?.tasks || []).find(task =>
    task.encounterId === encounterId && task.category === "consultation"
  );
  assert(consultationTask?.id && consultationTask.status === "open" &&
    consultationTask.assignedRole === "specialist",
    "Consultation request did not create its linked specialist task");
  const consultationTaskDetail = await request("/api/synthetic-operations/tasks/" + consultationTask.id);
  assert(consultationTaskDetail?.data?.task?.encounterId === encounterId &&
    consultationTaskDetail?.data?.events?.[0]?.payload?.sourceEvent === "consultation.requested",
    "Consultation task provenance was not persisted");

  const initialDetail = await request("/api/synthetic-operations/journeys/" + encounterId);
  const persistedVoiceSession = (initialDetail?.data?.voiceSessions || []).find(session =>
    session.voice_session_id === voiceCustody.voiceSessionId
  );
  assert(persistedVoiceSession?.status === "demo_reviewed" &&
    persistedVoiceSession?.source_sha256 === voiceCustody.sourceSha256 &&
    persistedVoiceSession?.clinical_attestation === false,
    "The operation detail must expose the exact custodied voice session linked to this encounter");
  const expectedVoiceEventTypes = [
    "voice.session_authorized",
    "voice.audio_custodied",
    "voice.transcript_candidate_added",
    "voice.demo_reviewed"
  ];
  const operationVoiceEventTypes = (initialDetail?.data?.voiceEvents || [])
    .filter(event => event.voice_session_id === voiceCustody.voiceSessionId)
    .map(event => event.event_type);
  for (const eventType of expectedVoiceEventTypes) {
    assert(operationVoiceEventTypes.includes(eventType),
      "The operation detail is missing the linked HPSIE event: " + eventType);
  }
  const campusAfterCreate = (await request("/api/synthetic-operations/campus-projection"))?.data;
  assert(campusAfterCreate?.patients?.some(patient => patient.encounterId === encounterId),
    "The same encounter must appear in the campus projection immediately after durable creation");
  assert(campusAfterCreate?.beds?.some(bed => bed.encounterId === encounterId && bed.status === "occupied"),
    "The campus must project the PostgreSQL bed assignment for the same encounter");
  assert(campusAfterCreate?.events?.some(event => event.data?.encounterId === encounterId && event.type === "encounter.registered"),
    "The campus event feed must expose the encounter registration event");
  const campusVoiceEvents = (campusAfterCreate?.events || []).filter(event =>
    event.data?.encounterId === encounterId &&
    event.data?.voiceSessionId === voiceCustody.voiceSessionId
  );
  for (const eventType of expectedVoiceEventTypes) {
    assert(campusVoiceEvents.some(event => event.type === eventType),
      "The campus projection is missing the linked HPSIE event: " + eventType);
  }
  const commandCenterPatientsResponse = await request("/api/patients");
  const commandCenterPatients = commandCenterPatientsResponse?.data;
  assert(Array.isArray(commandCenterPatients) &&
    commandCenterPatients.some(patient => patient.encounter_id === encounterId),
    "The same encounter must appear in the command-center census");
  const initialEvents = new Set((initialDetail?.data?.events || []).map((event) => event.event_type));
  for (const required of [
    "patient.registered",
    "encounter.registered",
    "encounter.triaged",
    "encounter.service_assigned",
    "encounter.bed_assigned",
    "observation.recorded",
    "evolution.recorded",
    "consultation.requested",
    "review.simulated_deferred",
    "encounter.reviewed"
  ]) {
    assert(initialEvents.has(required), "Missing lifecycle event: " + required);
  }

  const transferResponse = await request("/api/synthetic-operations/journeys/" + encounterId + "/transfer", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      destinationHospitalId: destination.id,
      destinationServiceId: destination.services[0].id,
      idempotencyKey: "demo-e2e-transfer-" + randomUUID()
    })
  });
  const transfer = transferResponse?.data;
  assert(transfer?.destinationHospitalId === destination.id && transfer?.destinationBed?.code,
    "Synthetic inter-hospital transfer failed");

  const dischargeResponse = await request("/api/synthetic-operations/journeys/" + encounterId + "/discharge", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      idempotencyKey: "demo-e2e-discharge-" + randomUUID(),
      dischargeSummary: "Synthetic E2E discharge; no clinical attestation."
    })
  });
  assert(dischargeResponse?.data?.status === "discharged", "Synthetic discharge failed");
  const dischargeFollowUp = dischargeResponse?.data?.followUpTask;
  assert(dischargeFollowUp?.id && dischargeFollowUp.status === "open",
    "Discharge response did not include its committed quality follow-up task: " +
    JSON.stringify(dischargeFollowUp ?? null));

  const finalDetail = await request("/api/synthetic-operations/journeys/" + encounterId);
  assert(finalDetail?.data?.encounter?.status === "discharged", "The final encounter state is not discharged");
  const campusAfterDischarge = (await request("/api/synthetic-operations/campus-projection"))?.data;
  assert(!campusAfterDischarge?.patients?.some(patient => patient.encounterId === encounterId),
    "Discharged encounters must leave the active patient projection");
  assert(campusAfterDischarge?.events?.some(event => event.data?.encounterId === encounterId && event.type === "encounter.discharged"),
    "The discharged encounter must remain visible in the append-only campus event feed");
  const finalEvents = new Set((finalDetail?.data?.events || []).map((event) => event.event_type));
  assert(finalEvents.has("encounter.transferred"), "Transfer event was not persisted");
  assert(finalEvents.has("encounter.discharged"), "Discharge event was not persisted");

  const [bedsResponse, overviewResponse, journeysResponse, taskBoardResponse] = await Promise.all([
    request("/api/synthetic-operations/beds"),
    request("/api/synthetic-operations/overview"),
    request("/api/synthetic-operations/journeys"),
    request("/api/synthetic-operations/tasks")
  ]);
  const releasedBed = (bedsResponse?.data || []).find((bed) =>
    bed.bed_code === transfer.destinationBed.code && bed.hospital_id === destination.id
  );
  assert(releasedBed?.status === "available", "The destination bed was not released after discharge");
  assert(overviewResponse?.data?.reconciliation?.bedStatusDiscrepancies === 0,
    "Bed inventory reconciliation failed after the workflow");
  assert((journeysResponse?.data || []).some((journey) => journey.encounter_id === encounterId),
    "The discharged encounter is missing from the persisted journey list");
  const followUpTask = (taskBoardResponse?.data?.tasks || []).find(task => task.id === dischargeFollowUp.id);
  assert(followUpTask?.id && followUpTask.encounterId === encounterId &&
    followUpTask.category === "quality" && followUpTask.status === "open",
    "Committed discharge task was not present in the persisted queue. " +
    "Response=" + JSON.stringify(dischargeFollowUp) +
    " QueueMatches=" + JSON.stringify((taskBoardResponse?.data?.tasks || [])
      .filter(task => task.encounterId === encounterId)
      .map(task => ({id:task.id,category:task.category,status:task.status}))));
  const followUpDetail = await request("/api/synthetic-operations/tasks/" + followUpTask.id);
  assert(followUpDetail?.data?.task?.encounterId === encounterId,
    "Discharge follow-up task does not retain its encounter link");
  assert((followUpDetail?.data?.events || []).length === 1 &&
    followUpDetail.data.events[0].event_type === "task.created" &&
    followUpDetail.data.events[0].payload.sourceEvent === "encounter.discharged",
    "Discharge follow-up task provenance was not persisted");

  return {
    encounterId,
    voiceSessionId: voiceCustody.voiceSessionId,
    voiceSourceSha256: voiceCustody.sourceSha256,
    voiceCustody,
    consultationTaskId: consultationTask.id,
    followUpTaskId: followUpTask.id,
    patientReference: created.patient.reference,
    sourceHospital: source.shortName,
    destinationHospital: destination.shortName,
    destinationBedCode: transfer.destinationBed.code,
    persistedEvents: finalDetail.data.events.length,
    finalStatus: finalDetail.data.encounter.status
  };
}


async function createAndCompleteTask() {
  const boardResponse = await request("/api/synthetic-operations/tasks");
  const task = (boardResponse?.data?.tasks || []).find(item => item.status === "open");
  assert(task?.id && Number.isSafeInteger(task.recordVersion), "No open persisted synthetic task is available");
  const path = "/api/synthetic-operations/tasks/" + task.id;

  const startedResponse = await request(path, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      expectedVersion: task.recordVersion,
      status: "in_progress",
      reasonCode: "demo_user_action",
      idempotencyKey: "demo-e2e-task-start-" + randomUUID()
    })
  });
  assert(startedResponse?.data?.task?.status === "in_progress", "Synthetic task could not enter in_progress");
  assert(startedResponse.data.task.recordVersion === task.recordVersion + 1,
    "Synthetic task version did not increase after the first transition");

  const startedDetail = await request(path);
  const startedTypes = (startedDetail?.data?.events || []).map(event => event.event_type);
  assert(startedTypes.includes("task.created") && startedTypes.includes("task.status_changed"),
    "Synthetic task lifecycle events were not persisted");

  const completedResponse = await request(path, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      expectedVersion: startedResponse.data.task.recordVersion,
      status: "completed",
      reasonCode: "resolution",
      idempotencyKey: "demo-e2e-task-complete-" + randomUUID()
    })
  });
  assert(completedResponse?.data?.task?.status === "completed", "Synthetic task could not be completed");

  const completedDetail = await request(path);
  assert(completedDetail?.data?.task?.status === "completed", "Completed synthetic task is not queryable");
  assert((completedDetail?.data?.events || []).map(event => event.event_type).join(",") ===
    "task.created,task.status_changed,task.status_changed",
    "Synthetic task event history is incomplete or out of order");
  assert((completedDetail?.data?.events || []).map(event => event.event_version).join(",") === "1,2,3",
    "Synthetic task event versions are not consecutive");

  return {
    taskId: task.id,
    taskKey: task.taskKey,
    hospital: task.hospitalShortName,
    initialStatus: task.status,
    finalStatus: completedDetail.data.task.status,
    persistedEvents: completedDetail.data.events.length
  };
}

async function verifyPersistedTask(taskId) {
  assert(/^[0-9a-f-]{36}$/i.test(taskId), "Invalid task UUID supplied for persistence verification");
  const [detailResponse, boardResponse] = await Promise.all([
    request("/api/synthetic-operations/tasks/" + taskId),
    request("/api/synthetic-operations/tasks")
  ]);
  const detail = detailResponse?.data;
  assert(detail?.task?.status === "completed", "Completed task did not survive application restart");
  assert((detail.events || []).map(event => event.event_type).join(",") ===
    "task.created,task.status_changed,task.status_changed",
    "Persisted task event history is missing after application restart");
  assert((boardResponse?.data?.tasks || []).some(task => task.id === taskId && task.status === "completed"),
    "Completed task is missing from the persisted queue after restart");
  return { taskId, finalStatus: detail.task.status, persistedEvents: detail.events.length };
}


async function verifyPersistedEncounter(encounterId, expectedVoiceSessionId = null) {
  assert(/^[0-9a-f-]{36}$/i.test(encounterId), "Invalid encounter UUID supplied for persistence verification");
  const [detailResponse, journeysResponse, overviewResponse, taskBoardResponse, campusResponse] = await Promise.all([
    request("/api/synthetic-operations/journeys/" + encounterId),
    request("/api/synthetic-operations/journeys"),
    request("/api/synthetic-operations/overview"),
    request("/api/synthetic-operations/tasks"),
    request("/api/synthetic-operations/campus-projection")
  ]);
  const detail = detailResponse?.data;
  const campus = campusResponse?.data;
  assert(campus?.persistence === "postgresql-dedicated-synthetic-schema", "Campus projection must still use the canonical PostgreSQL source after restart");
  assert(campus?.events?.some(event => event.data?.encounterId === encounterId && event.type === "encounter.discharged"),
    "Campus event history must preserve the same encounter after application restart");
  assert(!campus?.patients?.some(patient => patient.encounterId === encounterId),
    "Discharged encounter must remain absent from the active campus census after restart");
  assert(detail?.encounter?.status === "discharged", "Encounter did not survive application restart in discharged state");
  if (expectedVoiceSessionId) {
    const voiceSession = (detail.voiceSessions || []).find(item => item.voice_session_id === expectedVoiceSessionId);
    assert(voiceSession?.status === "demo_reviewed" && voiceSession.clinical_attestation === false,
      "The encounter-linked HPSIE session did not survive application restart");
    const voiceEventTypes = (detail.voiceEvents || [])
      .filter(event => event.voice_session_id === expectedVoiceSessionId)
      .map(event => event.event_type);
    for (const eventType of [
      "voice.session_authorized",
      "voice.audio_custodied",
      "voice.transcript_candidate_added",
      "voice.demo_reviewed"
    ]) {
      assert(voiceEventTypes.includes(eventType),
        "The encounter-linked HPSIE event did not survive application restart: " + eventType);
    }
  }
  assert((detail.events || []).some((event) => event.event_type === "encounter.transferred"),
    "Persisted transfer event is missing after application restart");
  assert((detail.events || []).some((event) => event.event_type === "encounter.discharged"),
    "Persisted discharge event is missing after application restart");
  assert((journeysResponse?.data || []).some((journey) => journey.encounter_id === encounterId),
    "Persisted encounter is not present in the journey census after restart");
  assert(overviewResponse?.data?.reconciliation?.bedStatusDiscrepancies === 0,
    "Bed reconciliation failed after application restart");
  const followUpTask = (taskBoardResponse?.data?.tasks || []).find(task => task.encounterId === encounterId && task.category === "quality");
  assert(followUpTask?.id && followUpTask.status === "open",
    "Encounter-linked discharge follow-up task did not survive application restart");
  const taskDetail = await request("/api/synthetic-operations/tasks/" + followUpTask.id);
  assert(taskDetail?.data?.task?.encounterId === encounterId &&
    taskDetail?.data?.events?.[0]?.payload?.sourceEvent === "encounter.discharged",
    "Discharge follow-up task provenance did not survive application restart");
  const consultationTask = (taskBoardResponse?.data?.tasks || []).find(task => task.encounterId === encounterId && task.category === "consultation");
  assert(consultationTask?.id && consultationTask.status === "open" && consultationTask.assignedRole === "specialist",
    "Consultation specialist task did not survive application restart");
  const consultationDetail = await request("/api/synthetic-operations/tasks/" + consultationTask.id);
  assert(consultationDetail?.data?.task?.encounterId === encounterId &&
    consultationDetail?.data?.events?.[0]?.payload?.sourceEvent === "consultation.requested",
    "Consultation task provenance did not survive application restart");
  return {
    encounterId,
    finalStatus: detail.encounter.status,
    persistedEvents: detail.events.length,
    consultationTaskId: consultationTask.id,
    consultationTaskStatus: consultationTask.status,
    followUpTaskId: followUpTask.id,
    followUpTaskStatus: followUpTask.status
  };
}

async function main() {
  let healthy = false;
  let lastHealthError = "no response";
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      const health = await request("/healthz", { timeoutMs: 1000 });
      if (health?.status === "ok") { healthy = true; break; }
      lastHealthError = "health endpoint returned an unexpected payload";
    } catch (error) {
      lastHealthError = error.message;
    }
    await delay(500);
  }
  assert(healthy, "MEDFLOW did not become healthy within 45 seconds. Last error: " + lastHealthError);
  const system = await smoke();
  let journey = null;
  let task = null;
  let persistence = null;
  let taskPersistence = null;
  if (verifyEncounterId) {
    persistence = await verifyPersistedEncounter(verifyEncounterId, verifyVoiceSessionId);
  }
  if (verifyTaskId) {
    taskPersistence = await verifyPersistedTask(verifyTaskId);
  }
  let voicePersistence = null;
  if (verifyVoiceSessionId) {
    const expectedShaArg = args.find((arg) => arg.startsWith("--verify-voice-sha256="));
    const expectedSha = expectedShaArg ? expectedShaArg.slice("--verify-voice-sha256=".length) : null;
    assert(expectedSha, "Voice persistence verification requires --verify-voice-sha256");
    voicePersistence = await verifyPersistedVoiceSession(verifyVoiceSessionId, expectedSha);
  }
  if (!verifyEncounterId && !verifyTaskId && !verifyVoiceSessionId && exercise) {
    const hospitalsResponse = await request("/api/synthetic-operations/hospitals");
    journey = await createAndCompleteJourney(hospitalsResponse.data);
    task = await createAndCompleteTask();
  }
  const result = {
    status: "passed",
    environment: "SYNTHETIC_ONLY",
    checks: ["health", "presentation-pages", "synthetic-postgresql", "hospital-network", "workforce-projection", "persistent-task-queue", "campus-scenarios", "shared-operational-projection", "strategic-planning-lab", "synthetic-voice-custody"],
    system,
    journey,
    task,
    persistence,
    taskPersistence,
    voicePersistence
  };
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
}

main().catch((error) => {
  process.stderr.write("MEDFLOW DEMO CHECK FAILED: " + error.message + "\n");
  process.exitCode = 1;
});
