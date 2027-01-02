const $ = selector => document.querySelector(selector);
const state = {
  role: "director",
  contexts: [],
  session: null,
  stream: null,
  audioContext: null,
  sourceNode: null,
  processorNode: null,
  muteNode: null,
  chunks: [],
  timer: null,
  startedAt: 0,
  recordingSampleRate: 48000,
  busy: false
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  }[char]));
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || "GET",
    headers: {
      "x-demo-role": state.role,
      ...(options.body === undefined ? {} : { "content-type": "application/json" }),
      ...(options.headers || {})
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: "no-store"
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error?.message || "La operación no pudo completarse.");
  return payload.data;
}

function setStatus(element, message, type = "") {
  element.textContent = message;
  element.className = "status" + (type ? " " + type : "");
}

function formatDuration(milliseconds) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" +
    String(seconds % 60).padStart(2, "0");
}

function formatBytes(bytes) {
  return (bytes / 1024).toLocaleString("es-MX", { maximumFractionDigits: 1 }) + " KB";
}

function updateControls() {
  const acknowledged = $("#ack-demo").checked && $("#ack-fictional").checked;
  const contextSelected = Boolean($("#encounter-select").value);
  $("#start-recording").disabled = state.busy || Boolean(state.stream) || !acknowledged || !contextSelected;
  $("#stop-recording").disabled = state.busy || !state.stream;
}

function renderContexts(contexts) {
  state.contexts = contexts;
  const select = $("#encounter-select");
  select.innerHTML = '<option value="">Selecciona un encuentro sintético activo…</option>' +
    contexts.map(item => '<option value="' + escapeHtml(item.encounterId) + '">' +
      escapeHtml(item.patientReference) + " · " + escapeHtml(item.hospitalName) +
      " · " + escapeHtml(item.serviceCode) + " · " + escapeHtml(item.encounterStatus) +
    "</option>").join("");
  updateControls();
}

function renderSession(session) {
  state.session = session;
  $("#custody-state").textContent = session.status.toUpperCase();
  const source = session.source;
  const values = [
    ["Sesión", session.voiceSessionId],
    ["SHA-256", source?.sha256 || "—"],
    ["Formato / duración", source ? source.mediaType + " · " + (source.durationMs / 1000).toFixed(1) + " s · " + formatBytes(source.byteSize) : "—"],
    ["Cifrado / clave", source ? source.encryptionAlgorithm + " · " + source.encryptionKeyId : "—"],
    ["Almacenamiento", source ? source.storageProvider : "—"]
  ];
  $("#custody-metadata").innerHTML = values.map(([label, value]) =>
    "<div><dt>" + escapeHtml(label) + "</dt><dd>" + escapeHtml(value) + "</dd></div>"
  ).join("");
  $("#original-audio").src = source ? "/api/synthetic-voice/sessions/" + encodeURIComponent(session.voiceSessionId) + "/audio" : "";
  const transcript = session.transcript;
  $("#transcript-text").disabled = !source || !["source_available", "candidate_pending_review"].includes(session.status);
  $("#save-transcript").disabled = $("#transcript-text").disabled;
  $("#transcript-text").value = transcript?.text || "";
  $("#transcript-hash").textContent = transcript
    ? "SHA-256: " + transcript.sha256 + " · revisión " + transcript.revision + " · " + transcript.status
    : "Sin candidato";
  $("#review-box").hidden = session.status !== "candidate_pending_review";
  $("#accept-transcript").disabled = session.status !== "candidate_pending_review";
  $("#return-transcript").disabled = session.status !== "candidate_pending_review";
}

function renderHistory(sessions) {
  $("#session-history").innerHTML = sessions.length ? sessions.map(session =>
    '<button type="button" class="history-item" data-session-id="' + escapeHtml(session.voiceSessionId) + '">' +
      '<span><strong>' + escapeHtml(session.patientReference) + " · " + escapeHtml(session.encounterId) + '</strong>' +
      '<small>' + escapeHtml(session.createdAt) + '</small></span>' +
      '<span class="state">' + escapeHtml(session.status) + '</span>' +
    "</button>"
  ).join("") : '<p class="muted">Todavía no hay sesiones de voz sintética.</p>';
  for (const button of $("#session-history").querySelectorAll("[data-session-id]")) {
    button.addEventListener("click", () => loadSession(button.dataset.sessionId));
  }
}

async function refreshContexts() {
  const contexts = await api("/api/synthetic-voice/contexts");
  renderContexts(contexts);
}

async function refreshHistory() {
  const sessions = await api("/api/synthetic-voice/sessions");
  renderHistory(sessions);
}

async function loadSession(sessionId) {
  const session = await api("/api/synthetic-voice/sessions/" + encodeURIComponent(sessionId));
  renderSession(session);
  setStatus($("#transcript-status"), "Sesión recuperada desde PostgreSQL synthetic_demo.", "success");
}

function flattenChunks(chunks) {
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const result = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

function resample(input, sourceRate, targetRate) {
  if (sourceRate === targetRate) return input;
  const outputLength = Math.floor(input.length * targetRate / sourceRate);
  const output = new Float32Array(outputLength);
  const ratio = sourceRate / targetRate;
  for (let index = 0; index < outputLength; index++) {
    const sourceIndex = index * ratio;
    const left = Math.floor(sourceIndex);
    const right = Math.min(left + 1, input.length - 1);
    const fraction = sourceIndex - left;
    output[index] = input[left] * (1 - fraction) + input[right] * fraction;
  }
  return output;
}

function encodePcmWav(samples, sampleRate) {
  const dataBytes = samples.length * 2;
  const wav = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(wav);
  const writeText = (offset, text) => {
    for (let index = 0; index < text.length; index++) view.setUint8(offset + index, text.charCodeAt(index));
  };
  writeText(0, "RIFF");
  view.setUint32(4, wav.byteLength - 8, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataBytes, true);
  let offset = 44;
  for (let index = 0; index < samples.length; index++) {
    const value = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(offset, value < 0 ? value * 32768 : value * 32767, true);
    offset += 2;
  }
  return new Blob([wav], { type: "audio/wav" });
}

async function releaseMicrophone() {
  clearInterval(state.timer);
  state.timer = null;
  state.sourceNode?.disconnect();
  state.processorNode?.disconnect();
  state.muteNode?.disconnect();
  for (const track of state.stream?.getTracks() || []) track.stop();
  state.stream = null;
  state.sourceNode = null;
  state.processorNode = null;
  state.muteNode = null;
  if (state.audioContext && state.audioContext.state !== "closed") {
    await state.audioContext.close();
  }
  state.audioContext = null;
  $("#recording-indicator").classList.remove("active");
}

async function startRecording() {
  if (state.busy || state.stream) return;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
    throw new Error("Este navegador no ofrece captura local compatible. Usa localhost/HTTPS y un navegador con AudioWorklet.");
  }
  const encounterId = $("#encounter-select").value;
  if (!encounterId || !$("#ack-demo").checked || !$("#ack-fictional").checked) {
    throw new Error("Selecciona un encuentro activo y confirma las dos declaraciones antes de solicitar el micrófono.");
  }

  state.busy = true;
  updateControls();
  setStatus($("#capture-status"), "Solicitando permiso de micrófono al navegador…");
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: false },
      video: false
    });
    const created = await api("/api/synthetic-voice/sessions", {
      method: "POST",
      body: {
        encounterId,
        captureMode: "push_to_talk",
        locale: "es-MX",
        demoNoticeAcknowledged: true,
        fictionalContentAcknowledged: true
      }
    });
    renderSession(created);
    state.chunks = [];
    state.audioContext = new AudioContext();
    state.recordingSampleRate = state.audioContext.sampleRate;
    await state.audioContext.audioWorklet.addModule("/synthetic-voice-worklet.js");
    state.sourceNode = state.audioContext.createMediaStreamSource(state.stream);
    state.processorNode = new AudioWorkletNode(state.audioContext, "medflow-voice-capture", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1]
    });
    state.muteNode = state.audioContext.createGain();
    state.muteNode.gain.value = 0;
    state.processorNode.port.onmessage = event => {
      if (event.data instanceof Float32Array) state.chunks.push(event.data);
      else if (event.data instanceof ArrayBuffer) state.chunks.push(new Float32Array(event.data));
    };
    state.sourceNode.connect(state.processorNode);
    state.processorNode.connect(state.muteNode);
    state.muteNode.connect(state.audioContext.destination);
    state.startedAt = Date.now();
    $("#recording-indicator").classList.add("active");
    setStatus($("#capture-status"), "Grabando narración sintética. El audio permanece en memoria del navegador hasta detener y custodiar.");
    state.timer = setInterval(() => {
      const elapsed = Date.now() - state.startedAt;
      $("#recording-time").textContent = formatDuration(elapsed) + " / 00:45";
      if (elapsed >= 45_000) stopRecording();
    }, 250);
  } catch (error) {
    await releaseMicrophone();
    throw error;
  } finally {
    state.busy = false;
    updateControls();
  }
}

async function uploadRecordedAudio() {
  const sourceRate = state.recordingSampleRate || 48000;
  const samples = resample(flattenChunks(state.chunks), sourceRate, 16000);
  if (samples.length < 1600) throw new Error("La narración fue demasiado corta; graba al menos 0.1 segundos.");
  if (samples.length > 720000) throw new Error("La narración supera el límite de 45 segundos.");
  const blob = encodePcmWav(samples, 16000);
  if (blob.size > 1_500_000) throw new Error("El archivo WAV excede el límite de 1.5 MB.");
  const response = await fetch("/api/synthetic-voice/sessions/" + encodeURIComponent(state.session.voiceSessionId) + "/audio", {
    method: "POST",
    headers: { "content-type": "audio/wav", "x-demo-role": state.role },
    body: blob,
    cache: "no-store"
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error?.message || "No se pudo custodiar el audio original.");
  renderSession(payload.data);
  setStatus($("#capture-status"), "Audio original cifrado y verificado. SHA-256: " + payload.data.source.sha256, "success");
  await refreshHistory();
}

async function stopRecording() {
  if (!state.stream || state.busy) return;
  state.busy = true;
  updateControls();
  setStatus($("#capture-status"), "Deteniendo micrófono y convirtiendo a PCM WAV…");
  try {
    await releaseMicrophone();
    await uploadRecordedAudio();
  } catch (error) {
    setStatus($("#capture-status"), error.message, "error");
  } finally {
    state.busy = false;
    updateControls();
    $("#recording-time").textContent = "00:00 / 00:45";
  }
}

async function saveTranscript() {
  if (!state.session) return;
  state.busy = true;
  updateControls();
  setStatus($("#transcript-status"), "Guardando candidato manual con hash…");
  try {
    const result = await api("/api/synthetic-voice/sessions/" + encodeURIComponent(state.session.voiceSessionId) + "/transcript-candidate", {
      method: "POST",
      body: { text: $("#transcript-text").value }
    });
    renderSession(result);
    setStatus($("#transcript-status"), "Candidato manual guardado. No se ejecutó reconocimiento automático.", "success");
    await refreshHistory();
  } catch (error) {
    setStatus($("#transcript-status"), error.message, "error");
  } finally {
    state.busy = false;
    updateControls();
  }
}

async function reviewTranscript(decision) {
  if (!state.session) return;
  state.busy = true;
  updateControls();
  try {
    const result = await api("/api/synthetic-voice/sessions/" + encodeURIComponent(state.session.voiceSessionId) + "/demo-review", {
      method: "POST",
      body: { decision }
    });
    renderSession(result);
    setStatus($("#transcript-status"), "Revisión simulada registrada: " + result.status + ". No constituye una atestación clínica.", "success");
    await refreshHistory();
  } catch (error) {
    setStatus($("#transcript-status"), error.message, "error");
  } finally {
    state.busy = false;
    updateControls();
  }
}

async function initialize() {
  $("#role-select").value = state.role;
  $("#role-select").addEventListener("change", event => {
    state.role = event.target.value;
  });
  $("#ack-demo").addEventListener("change", updateControls);
  $("#ack-fictional").addEventListener("change", updateControls);
  $("#encounter-select").addEventListener("change", updateControls);
  $("#start-recording").addEventListener("click", async () => {
    try { await startRecording(); }
    catch (error) { setStatus($("#capture-status"), error.message, "error"); }
  });
  $("#stop-recording").addEventListener("click", stopRecording);
  $("#save-transcript").addEventListener("click", saveTranscript);
  $("#accept-transcript").addEventListener("click", () => reviewTranscript("accept"));
  $("#return-transcript").addEventListener("click", () => reviewTranscript("return"));
  $("#refresh-sessions").addEventListener("click", async () => {
    try { await refreshContexts(); await refreshHistory(); }
    catch (error) { setStatus($("#capture-status"), error.message, "error"); }
  });
  try {
    await refreshContexts();
    await refreshHistory();
    setStatus($("#capture-status"), "Listo. Selecciona un encuentro ficticio y confirma el aviso antes de grabar.");
  } catch (error) {
    setStatus($("#capture-status"), error.message, "error");
  }
}

initialize();
