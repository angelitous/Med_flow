import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const adr = await readFile(
  new URL("../../docs/adr/ADR-060-capture-voice-session-and-audio-custody-compatibility.md", import.meta.url),
  "utf8"
);

test("HPSIE Stage 3 custody ADR remains proposed until independent review", () => {
  assert.match(adr, /\*\*Status:\*\* Proposed/);
  assert.match(adr, /does \*\*not\*\* authorize a migration/);
  assert.match(adr, /independent architecture, security\/privacy and clinical-governance review/);
});

test("Capture voice custody ADR preserves the single ADR-015 media authority", () => {
  assert.match(adr, /capture\.media_objects/);
  assert.match(adr, /voice_session_id/);
  assert.match(adr, /import_id IS NOT NULL AND voice_session_id IS NULL/);
  assert.match(adr, /No second HPSIE object store/);
  assert.match(adr, /dummy `import_id`/);
});

test("Stage 3 ADR keeps production audio and clinical inference explicitly disabled", () => {
  assert.match(adr, /No production HTTP media endpoint/);
  assert.match(adr, /No PHI/);
  assert.match(adr, /ASR inference/);
  assert.match(adr, /microphone access/);
  assert.match(adr, /record_audio=false/);
});

test("Capture source availability is bound to the reviewed media manifest and remains synthetic-only", () => {
  assert.match(adr, /storage_state = 'available'.*scan_status = 'clean'.*review_status = 'approved'/s);
  assert.match(adr, /source_disposed/);
  assert.match(adr, /partial unique index/);
  assert.match(adr, /metadata-to-manifest composite foreign key/);
  assert.match(adr, /synthetic_only = true/);
  assert.match(adr, /requires a separate ADR/);
});

test("Synthetic WAV custody respects the existing bounded media-store contract", () => {
  assert.match(adr, /52,428,800 bytes/);
  assert.match(adr, /configured adapter `maxBytes`/);
  assert.match(adr, /must not raise that ceiling/);
  assert.match(adr, /RIFF\/WAVE with uncompressed PCM format tag 1/);
  assert.match(adr, /integer-overflow\/offset inconsistencies/);
});

test("ADR-060 exposes unresolved independent review questions instead of implying CI approval", () => {
  assert.match(adr, /Independent review decision register/);
  assert.match(adr, /recursive-policy failure/);
  assert.match(adr, /Retention consistency/);
  assert.match(adr, /Notice and legal basis/);
  assert.match(adr, /Bounded ingestion \/ parser/);
  assert.match(adr, /ASR access boundary/);
  assert.match(adr, /lawful basis, notice\/consent requirements/);
  assert.match(adr, /CI and author-side inspection do not close them/);
});

test("ADR-060 permits only research-only desk work while independent reviewers are unavailable", () => {
  assert.match(adr, /Research-only review pathway while in-person reviewers are unavailable/);
  assert.match(adr, /not an independent clinical, legal, security or institutional approval/);
  assert.match(adr, /no patient\/staff recording, microphone activation, PHI/);
  assert.match(adr, /does not authorize a future Capture voice-session migration/);
  assert.match(adr, /currently through `0055_piset_workforce_assignment_snapshot.sql`/);
  assert.match(adr, /`0056_capture_voice_session_and_audio_source_custody.sql`/);
  assert.match(adr, /\.\.\/research\/hpsie-stage3-literature-and-open-source-landscape-20261230\.md/);
});
