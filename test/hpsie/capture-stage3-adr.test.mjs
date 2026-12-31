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
