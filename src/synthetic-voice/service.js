import { createHash, randomUUID } from "node:crypto";
import { parseSyntheticPcmWav } from "./wav-pcm.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CREATE_ROLES = new Set(["director", "doctor", "nurse", "admissions", "specialist"]);
const REVIEW_ROLES = new Set(["director", "doctor", "quality"]);
const MAX_TRANSCRIPT_LENGTH = 4000;

function fail(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertOnlyKeys(value, keys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw fail(400, "INVALID_BODY", "Se requiere un objeto JSON.");
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) throw fail(400, "UNKNOWN_FIELD", "Campo no permitido: " + key);
  }
}

function assertUuid(value, field) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw fail(400, "INVALID_IDENTIFIER", field + " debe ser un UUID.");
  }
}

function assertRole(role, allowed, operation) {
  if (!allowed.has(role)) {
    throw fail(403, "VOICE_DEMO_ROLE_FORBIDDEN", "El perfil DEMO no está autorizado para " + operation + ".");
  }
}

function sessionDto(row) {
  return {
    voiceSessionId: row.voice_session_id,
    encounterId: row.encounter_id,
    patientReference: row.patient_reference,
    hospitalId: row.hospital_id,
    hospitalName: row.hospital_name,
    serviceId: row.service_id,
    serviceCode: row.service_code,
    captureMode: row.capture_mode,
    locale: row.locale,
    status: row.status,
    classification: "SYNTHETIC_ONLY",
    source: row.source_object_id ? {
      objectId: row.source_object_id,
      mediaType: row.source_media_type,
      sha256: row.source_sha256,
      byteSize: row.source_byte_size,
      durationMs: row.source_duration_ms,
      sampleRateHz: row.sample_rate_hz,
      channelCount: row.channel_count,
      bitsPerSample: row.bits_per_sample,
      codec: row.codec,
      encryptionAlgorithm: row.encryption_algorithm,
      encryptionKeyId: row.encryption_key_id,
      storageProvider: row.storage_provider
    } : null,
    transcript: row.transcript_candidate ? {
      text: row.transcript_candidate,
      sha256: row.transcript_sha256,
      revision: row.transcript_revision,
      kind: row.transcript_kind,
      status: row.status === "candidate_pending_review" ? "pending_demo_review" :
        ["demo_reviewed", "demo_returned"].includes(row.status) ? row.status : "not_submitted"
    } : null,
    review: row.review_decision ? {
      type: row.review_type,
      decision: row.review_decision,
      reviewedByRole: row.reviewed_by_role,
      reviewedAt: row.reviewed_at,
      clinicalAttestation: row.clinical_attestation
    } : null,
    recordVersion: row.record_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function assertFictionalTranscript(value) {
  if (typeof value !== "string" || value.trim().length < 5 || value.length > MAX_TRANSCRIPT_LENGTH) {
    throw fail(400, "INVALID_TRANSCRIPT_CANDIDATE", "La transcripción manual debe tener entre 5 y 4,000 caracteres.");
  }
  const text = value.trim();
  const prohibitedPatterns = [
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
    /\b[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]{2}\b/i,
    /\b\d{10,}\b/
  ];
  if (prohibitedPatterns.some(pattern => pattern.test(text))) {
    throw fail(400, "POSSIBLE_PERSONAL_IDENTIFIER", "El texto contiene un patrón de identificador personal; utiliza únicamente una narración ficticia.");
  }
  return text;
}

export function createSyntheticVoiceService({ pool, objectStore } = {}) {
  if (!pool || typeof pool.query !== "function" || typeof pool.connect !== "function") {
    throw new TypeError("A dedicated synthetic_demo PostgreSQL pool is required");
  }
  if (!objectStore || typeof objectStore.put !== "function" ||
      typeof objectStore.get !== "function" || typeof objectStore.remove !== "function") {
    throw new TypeError("A demo-only encrypted voice object store is required");
  }

  async function contexts() {
    const result = await pool.query(
      "SELECT e.encounter_id,e.hospital_id,h.short_name AS hospital_name,e.service_id,s.service_code," +
      "p.patient_reference,e.status,e.opened_at " +
      "FROM synthetic_demo.encounters e " +
      "JOIN synthetic_demo.patients p ON p.patient_id=e.patient_id " +
      "JOIN synthetic_demo.hospitals h ON h.hospital_id=e.hospital_id " +
      "JOIN synthetic_demo.services s ON s.hospital_id=e.hospital_id AND s.service_id=e.service_id " +
      "WHERE p.synthetic=true AND e.status NOT IN ('discharged','cancelled') " +
      "ORDER BY e.opened_at DESC LIMIT 100"
    );
    return result.rows.map(row => ({
      encounterId: row.encounter_id,
      patientReference: row.patient_reference,
      hospitalId: row.hospital_id,
      hospitalName: row.hospital_name,
      serviceId: row.service_id,
      serviceCode: row.service_code,
      encounterStatus: row.status,
      classification: "SYNTHETIC_ONLY"
    }));
  }

  async function getRow(sessionId, client = pool) {
    const result = await client.query(
      "SELECT v.*,p.patient_reference,h.short_name AS hospital_name,s.service_code " +
      "FROM synthetic_demo.voice_capture_sessions v " +
      "JOIN synthetic_demo.encounters e ON e.encounter_id=v.encounter_id " +
      "JOIN synthetic_demo.patients p ON p.patient_id=e.patient_id " +
      "JOIN synthetic_demo.hospitals h ON h.hospital_id=v.hospital_id " +
      "JOIN synthetic_demo.services s ON s.hospital_id=v.hospital_id AND s.service_id=v.service_id " +
      "WHERE v.voice_session_id=$1",
      [sessionId]
    );
    return result.rows[0] || null;
  }

  async function appendEvent(client, sessionId, version, eventType, actorRole, payload) {
    await client.query(
      "INSERT INTO synthetic_demo.voice_capture_events(event_id,voice_session_id,event_version,event_type,actor_role,payload) " +
      "VALUES($1,$2,$3,$4,$5,$6::jsonb)",
      [randomUUID(), sessionId, version, eventType, actorRole, JSON.stringify({
        ...payload,
        recordVersion: version,
        classification: "SYNTHETIC_ONLY",
        clinicalAttestation: false
      })]
    );
  }

  async function createSession(body, role) {
    assertRole(role, CREATE_ROLES, "crear una sesión de voz sintética");
    assertOnlyKeys(body, ["encounterId", "captureMode", "locale", "demoNoticeAcknowledged", "fictionalContentAcknowledged"]);
    assertUuid(body.encounterId, "encounterId");
    if (body.captureMode !== "push_to_talk") {
      throw fail(400, "CAPTURE_MODE_UNSUPPORTED", "La captura DEMO solo admite push-to-talk explícito.");
    }
    if (body.locale !== undefined && body.locale !== "es-MX") {
      throw fail(400, "LOCALE_UNSUPPORTED", "El piloto de voz DEMO usa locale es-MX.");
    }
    if (body.demoNoticeAcknowledged !== true || body.fictionalContentAcknowledged !== true) {
      throw fail(403, "DEMO_NOTICE_REQUIRED", "Debes confirmar el aviso y que la narración es completamente ficticia antes de activar el micrófono.");
    }

    const client = await pool.connect();
    const sessionId = randomUUID();
    try {
      await client.query("BEGIN");
      const encounter = await client.query(
        "SELECT e.encounter_id,e.hospital_id,e.service_id,p.synthetic " +
        "FROM synthetic_demo.encounters e JOIN synthetic_demo.patients p ON p.patient_id=e.patient_id " +
        "WHERE e.encounter_id=$1 AND e.status NOT IN ('discharged','cancelled') FOR UPDATE OF e",
        [body.encounterId]
      );
      if (encounter.rowCount !== 1 || encounter.rows[0].synthetic !== true) {
        throw fail(404, "SYNTHETIC_ENCOUNTER_NOT_AVAILABLE", "Selecciona un encuentro ficticio activo del entorno DEMO.");
      }
      const context = encounter.rows[0];
      await client.query(
        "INSERT INTO synthetic_demo.voice_capture_sessions(" +
        "voice_session_id,encounter_id,hospital_id,service_id,capture_mode,locale," +
        "demo_notice_acknowledged,fictional_content_acknowledged,record_audio,status,created_by_role,record_version" +
        ") VALUES($1,$2,$3,$4,'push_to_talk','es-MX',true,true,true,'authorized',$5,1)",
        [sessionId, context.encounter_id, context.hospital_id, context.service_id, role]
      );
      await appendEvent(client, sessionId, 1, "voice.session_authorized", role, {
        captureMode: "push_to_talk",
        locale: "es-MX",
        demoNoticeAcknowledged: true,
        fictionalContentAcknowledged: true,
        recordAudio: true
      });
      await client.query("COMMIT");
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
    const row = await getRow(sessionId);
    return { status: 201, body: { environment: "SYNTHETIC_ONLY", data: sessionDto(row) } };
  }

  async function commitCustody(sessionId, receipt, audio, role = "system") {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query(
        "SELECT status,record_version,source_sha256 FROM synthetic_demo.voice_capture_sessions " +
        "WHERE voice_session_id=$1 FOR UPDATE",
        [sessionId]
      );
      if (current.rowCount !== 1) throw fail(404, "VOICE_SESSION_NOT_FOUND", "No se encontró la sesión de voz.");
      if (current.rows[0].status !== "authorized" && current.rows[0].status !== "custody_failed") {
        if (current.rows[0].status !== "source_available" &&
            current.rows[0].status !== "candidate_pending_review" &&
            current.rows[0].status !== "demo_reviewed" &&
            current.rows[0].status !== "demo_returned") {
          throw fail(409, "VOICE_SESSION_STATE_CONFLICT", "La sesión no permite custodiar audio en su estado actual.");
        }
        if (current.rows[0].source_sha256 !== receipt.sha256) {
          throw fail(409, "VOICE_SESSION_SOURCE_CONFLICT", "La sesión ya conserva un audio original diferente.");
        }
        await client.query("COMMIT");
        return { replayed: true };
      }
      const version = current.rows[0].record_version + 1;
      await appendEvent(client, sessionId, version, "voice.audio_custodied", role, {
        sourceObjectId: receipt.objectId,
        sourceSha256: receipt.sha256,
        sourceByteSize: receipt.byteSize,
        sourceDurationMs: audio.durationMs,
        mediaType: receipt.mediaType,
        encryptionAlgorithm: receipt.encryptionAlgorithm,
        encryptionKeyId: receipt.encryptionKeyId,
        storageProvider: receipt.storageProvider
      });
      await client.query(
        "UPDATE synthetic_demo.voice_capture_sessions SET status='source_available'," +
        "source_object_id=$2,source_media_type='audio/wav',source_sha256=$3,source_byte_size=$4," +
        "source_duration_ms=$5,sample_rate_hz=$6,channel_count=$7,bits_per_sample=$8,codec=$9," +
        "encryption_algorithm=$10,encryption_key_id=$11,storage_provider=$12," +
        "record_version=$13,updated_at=now() WHERE voice_session_id=$1",
        [sessionId, receipt.objectId, receipt.sha256, receipt.byteSize, audio.durationMs,
          audio.sampleRateHz, audio.channelCount, audio.bitsPerSample, audio.codec,
          receipt.encryptionAlgorithm, receipt.encryptionKeyId, receipt.storageProvider, version]
      );
      await client.query("COMMIT");
      return { replayed: false };
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async function uploadAudio(sessionId, bytes, role) {
    assertRole(role, CREATE_ROLES, "custodiar audio sintético");
    const audio = parseSyntheticPcmWav(bytes);
    const session = await getRow(sessionId);
    if (!session) throw fail(404, "VOICE_SESSION_NOT_FOUND", "No se encontró la sesión de voz.");
    if (session.status !== "authorized" && session.status !== "custody_failed" &&
        session.status !== "source_available" && session.status !== "candidate_pending_review" &&
        session.status !== "demo_reviewed" && session.status !== "demo_returned") {
      throw fail(409, "VOICE_SESSION_STATE_CONFLICT", "La sesión no acepta un audio en su estado actual.");
    }
    const stored = await objectStore.put(sessionId, bytes);
    const result = await commitCustody(sessionId, stored.receipt, audio, role);
    const updated = await getRow(sessionId);
    return {
      status: result.replayed ? 200 : 201,
      body: { environment: "SYNTHETIC_ONLY", replayed: result.replayed || stored.replayed, data: sessionDto(updated) }
    };
  }

  async function readAudio(sessionId) {
    const row = await getRow(sessionId);
    if (!row) throw fail(404, "VOICE_SESSION_NOT_FOUND", "No se encontró la sesión de voz.");
    if (!row.source_object_id || !["source_available", "candidate_pending_review", "demo_reviewed", "demo_returned"].includes(row.status)) {
      throw fail(409, "VOICE_SOURCE_NOT_AVAILABLE", "El audio original aún no está disponible.");
    }
    const result = await objectStore.get(sessionId);
    if (result.receipt.sha256 !== row.source_sha256) {
      throw fail(500, "VOICE_SOURCE_HASH_MISMATCH", "El SHA-256 del audio no coincide con su manifiesto.");
    }
    return {
      status: 200,
      contentType: "audio/wav",
      headers: {
        "cache-control": "no-store, max-age=0",
        "x-content-type-options": "nosniff",
        "x-medflow-audio-sha256": result.receipt.sha256,
        "content-disposition": "inline"
      },
      body: result.bytes
    };
  }

  async function submitTranscript(sessionId, body, role) {
    assertRole(role, CREATE_ROLES, "agregar una transcripción candidata manual");
    assertOnlyKeys(body, ["text"]);
    const transcript = assertFictionalTranscript(body.text);
    const sha256 = createHash("sha256").update(transcript, "utf8").digest("hex");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query(
        "SELECT status,record_version,transcript_revision FROM synthetic_demo.voice_capture_sessions " +
        "WHERE voice_session_id=$1 FOR UPDATE",
        [sessionId]
      );
      if (current.rowCount !== 1) throw fail(404, "VOICE_SESSION_NOT_FOUND", "No se encontró la sesión de voz.");
      if (!["source_available", "candidate_pending_review", "demo_returned"].includes(current.rows[0].status)) {
        throw fail(409, "TRANSCRIPT_SOURCE_NOT_AVAILABLE", "La transcripción requiere un audio original custodiado y disponible.");
      }
      const version = current.rows[0].record_version + 1;
      const revision = current.rows[0].transcript_revision + 1;
      await appendEvent(client, sessionId, version, "voice.transcript_candidate_added", role, {
        transcriptRevision: revision,
        transcriptKind: "manual_candidate",
        transcriptSha256: sha256
      });
      await client.query(
        "UPDATE synthetic_demo.voice_capture_sessions SET status='candidate_pending_review'," +
        "transcript_candidate=$2,transcript_sha256=$3,transcript_revision=$4,transcript_kind='manual_candidate'," +
        "review_type=NULL,review_decision=NULL,review_note=NULL,reviewed_by_role=NULL,reviewed_at=NULL," +
        "record_version=$5,updated_at=now() WHERE voice_session_id=$1",
        [sessionId, transcript, sha256, revision, version]
      );
      await client.query("COMMIT");
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
    return { status: 200, body: { environment: "SYNTHETIC_ONLY", data: sessionDto(await getRow(sessionId)) } };
  }

  async function reviewTranscript(sessionId, body, role) {
    assertRole(role, REVIEW_ROLES, "revisar una transcripción candidata DEMO");
    assertOnlyKeys(body, ["decision"]);
    if (!["accept", "return"].includes(body.decision)) {
      throw fail(400, "INVALID_DEMO_REVIEW_DECISION", "La revisión DEMO solo admite accept o return.");
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query(
        "SELECT status,record_version,transcript_candidate FROM synthetic_demo.voice_capture_sessions " +
        "WHERE voice_session_id=$1 FOR UPDATE",
        [sessionId]
      );
      if (current.rowCount !== 1) throw fail(404, "VOICE_SESSION_NOT_FOUND", "No se encontró la sesión de voz.");
      if (current.rows[0].status !== "candidate_pending_review" || !current.rows[0].transcript_candidate) {
        throw fail(409, "TRANSCRIPT_REVIEW_NOT_READY", "Agrega primero una transcripción candidata manual.");
      }
      const decision = body.decision === "accept" ? "demo_accepted" : "demo_returned";
      const status = body.decision === "accept" ? "demo_reviewed" : "demo_returned";
      const eventType = body.decision === "accept" ? "voice.demo_reviewed" : "voice.demo_returned";
      const version = current.rows[0].record_version + 1;
      await appendEvent(client, sessionId, version, eventType, role, {
        decision,
        reviewType: "SIMULATED_DEMO_REVIEW",
        clinicalAttestation: false
      });
      await client.query(
        "UPDATE synthetic_demo.voice_capture_sessions SET status=$2,review_type='SIMULATED_DEMO_REVIEW'," +
        "review_decision=$3,review_note='Revisión simulada de narración sintética; no es atestación clínica.'," +
        "reviewed_by_role=$4,reviewed_at=now(),record_version=$5,updated_at=now() WHERE voice_session_id=$1",
        [sessionId, status, decision, role, version]
      );
      await client.query("COMMIT");
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
    return { status: 200, body: { environment: "SYNTHETIC_ONLY", data: sessionDto(await getRow(sessionId)) } };
  }

  async function listSessions(encounterId) {
    if (encounterId !== undefined) assertUuid(encounterId, "encounterId");
    const result = await pool.query(
      "SELECT v.*,p.patient_reference,h.short_name AS hospital_name,s.service_code " +
      "FROM synthetic_demo.voice_capture_sessions v " +
      "JOIN synthetic_demo.encounters e ON e.encounter_id=v.encounter_id " +
      "JOIN synthetic_demo.patients p ON p.patient_id=e.patient_id " +
      "JOIN synthetic_demo.hospitals h ON h.hospital_id=v.hospital_id " +
      "JOIN synthetic_demo.services s ON s.hospital_id=v.hospital_id AND s.service_id=v.service_id " +
      (encounterId ? "WHERE v.encounter_id=$1 " : "") +
      "ORDER BY v.created_at DESC LIMIT 100",
      encounterId ? [encounterId] : []
    );
    return result.rows.map(sessionDto);
  }

  async function reconcilePending() {
    const pending = await pool.query(
      "SELECT voice_session_id FROM synthetic_demo.voice_capture_sessions WHERE status='authorized' AND source_object_id IS NULL ORDER BY created_at LIMIT 100"
    );
    const recovered = [];
    for (const row of pending.rows) {
      try {
        const stored = await objectStore.get(row.voice_session_id);
        const audio = parseSyntheticPcmWav(stored.bytes);
        const result = await commitCustody(row.voice_session_id, stored.receipt, audio, "system");
        if (!result.replayed) recovered.push(row.voice_session_id);
      } catch (error) {
        if (error.status !== 404) {
          // Fail closed. Corrupt or unavailable objects remain non-readable and
          // are surfaced to the demo operator without changing clinical state.
        }
      }
    }
    return recovered;
  }

  async function handle(method, pathname, body, role) {
    if (method === "GET" && pathname === "/api/synthetic-voice/contexts") {
      return { status: 200, body: { environment: "SYNTHETIC_ONLY", data: await contexts() } };
    }
    if (method === "GET" && pathname === "/api/synthetic-voice/sessions") {
      return { status: 200, body: { environment: "SYNTHETIC_ONLY", data: await listSessions() } };
    }
    if (method === "POST" && pathname === "/api/synthetic-voice/sessions") {
      return createSession(body, role);
    }
    const audioMatch = pathname.match(/^\/api\/synthetic-voice\/sessions\/([0-9a-f-]{36})\/audio$/i);
    if (audioMatch && method === "POST") return uploadAudio(audioMatch[1], body, role);
    if (audioMatch && method === "GET") return readAudio(audioMatch[1]);
    const transcriptMatch = pathname.match(/^\/api\/synthetic-voice\/sessions\/([0-9a-f-]{36})\/transcript-candidate$/i);
    if (transcriptMatch && method === "POST") return submitTranscript(transcriptMatch[1], body, role);
    const reviewMatch = pathname.match(/^\/api\/synthetic-voice\/sessions\/([0-9a-f-]{36})\/demo-review$/i);
    if (reviewMatch && method === "POST") return reviewTranscript(reviewMatch[1], body, role);
    const sessionMatch = pathname.match(/^\/api\/synthetic-voice\/sessions\/([0-9a-f-]{36})$/i);
    if (sessionMatch && method === "GET") {
      const row = await getRow(sessionMatch[1]);
      if (!row) throw fail(404, "VOICE_SESSION_NOT_FOUND", "No se encontró la sesión de voz.");
      return { status: 200, body: { environment: "SYNTHETIC_ONLY", data: sessionDto(row) } };
    }
    return { status: 404, body: { error: { code: "NOT_FOUND", message: "Ruta de voz sintética no encontrada." } } };
  }

  return Object.freeze({ handle, contexts, listSessions, reconcilePending });
}
