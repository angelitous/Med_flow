CREATE TABLE synthetic_demo.voice_capture_sessions (
  voice_session_id uuid PRIMARY KEY,
  encounter_id uuid NOT NULL REFERENCES synthetic_demo.encounters(encounter_id),
  hospital_id text NOT NULL,
  service_id text NOT NULL,
  capture_mode text NOT NULL DEFAULT 'push_to_talk' CHECK (capture_mode='push_to_talk'),
  locale text NOT NULL DEFAULT 'es-MX' CHECK (locale='es-MX'),
  demo_notice_acknowledged boolean NOT NULL CHECK (demo_notice_acknowledged=true),
  fictional_content_acknowledged boolean NOT NULL CHECK (fictional_content_acknowledged=true),
  record_audio boolean NOT NULL DEFAULT true CHECK (record_audio=true),
  status text NOT NULL DEFAULT 'authorized' CHECK (status IN (
    'authorized','source_available','candidate_pending_review',
    'demo_reviewed','demo_returned','custody_failed'
  )),
  source_object_id uuid UNIQUE,
  source_media_type text CHECK (source_media_type IS NULL OR source_media_type='audio/wav'),
  source_sha256 text CHECK (source_sha256 IS NULL OR source_sha256 ~ '^[a-f0-9]{64}$'),
  source_byte_size integer CHECK (source_byte_size IS NULL OR source_byte_size BETWEEN 44 AND 1500000),
  source_duration_ms integer CHECK (source_duration_ms IS NULL OR source_duration_ms BETWEEN 100 AND 45000),
  sample_rate_hz integer CHECK (sample_rate_hz IS NULL OR sample_rate_hz=16000),
  channel_count smallint CHECK (channel_count IS NULL OR channel_count=1),
  bits_per_sample smallint CHECK (bits_per_sample IS NULL OR bits_per_sample=16),
  codec text CHECK (codec IS NULL OR codec='PCM_S16LE'),
  encryption_algorithm text CHECK (encryption_algorithm IS NULL OR encryption_algorithm='AES-256-GCM'),
  encryption_key_id text CHECK (encryption_key_id IS NULL OR encryption_key_id ~ '^[A-Za-z0-9._-]{1,64}$'),
  storage_provider text CHECK (storage_provider IS NULL OR storage_provider='filesystem.aes256gcm.demo-voice.v1'),
  transcript_candidate text CHECK (transcript_candidate IS NULL OR length(trim(transcript_candidate)) BETWEEN 1 AND 4000),
  transcript_sha256 text CHECK (transcript_sha256 IS NULL OR transcript_sha256 ~ '^[a-f0-9]{64}$'),
  transcript_revision integer NOT NULL DEFAULT 0 CHECK (transcript_revision BETWEEN 0 AND 100),
  transcript_kind text CHECK (transcript_kind IS NULL OR transcript_kind='manual_candidate'),
  review_type text CHECK (review_type IS NULL OR review_type='SIMULATED_DEMO_REVIEW'),
  review_decision text CHECK (review_decision IS NULL OR review_decision IN ('demo_accepted','demo_returned')),
  review_note text CHECK (review_note IS NULL OR length(trim(review_note)) BETWEEN 1 AND 500),
  clinical_attestation boolean NOT NULL DEFAULT false CHECK (clinical_attestation=false),
  created_by_role text NOT NULL CHECK (created_by_role IN ('director','doctor','nurse','admissions','quality','specialist')),
  reviewed_by_role text CHECK (reviewed_by_role IS NULL OR reviewed_by_role IN ('director','doctor','nurse','quality','specialist')),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  FOREIGN KEY (hospital_id,service_id)
    REFERENCES synthetic_demo.services(hospital_id,service_id),
  CHECK (
    (status IN ('authorized','custody_failed') AND source_object_id IS NULL AND source_sha256 IS NULL
      AND transcript_candidate IS NULL AND review_decision IS NULL)
    OR
    (status IN ('source_available','candidate_pending_review','demo_reviewed','demo_returned')
      AND source_object_id IS NOT NULL AND source_sha256 IS NOT NULL
      AND source_media_type='audio/wav' AND source_byte_size IS NOT NULL
      AND source_duration_ms IS NOT NULL AND sample_rate_hz=16000 AND channel_count=1
      AND bits_per_sample=16 AND codec='PCM_S16LE'
      AND encryption_algorithm='AES-256-GCM' AND encryption_key_id IS NOT NULL
      AND storage_provider='filesystem.aes256gcm.demo-voice.v1')
  ),
  CHECK (
    (status IN ('authorized','source_available','custody_failed') AND transcript_candidate IS NULL
      AND transcript_revision=0 AND transcript_kind IS NULL AND review_type IS NULL
      AND review_decision IS NULL AND review_note IS NULL AND reviewed_by_role IS NULL AND reviewed_at IS NULL)
    OR
    (status='candidate_pending_review' AND transcript_candidate IS NOT NULL
      AND transcript_revision>=1 AND transcript_kind='manual_candidate'
      AND review_type IS NULL AND review_decision IS NULL)
    OR
    (status IN ('demo_reviewed','demo_returned') AND transcript_candidate IS NOT NULL
      AND transcript_revision>=1 AND transcript_kind='manual_candidate'
      AND review_type='SIMULATED_DEMO_REVIEW' AND review_decision IS NOT NULL
      AND review_note IS NOT NULL AND reviewed_by_role IS NOT NULL AND reviewed_at IS NOT NULL)
  )
);

CREATE INDEX synthetic_voice_sessions_encounter
  ON synthetic_demo.voice_capture_sessions(encounter_id,created_at DESC);
CREATE INDEX synthetic_voice_sessions_status
  ON synthetic_demo.voice_capture_sessions(status,updated_at DESC);

CREATE TABLE synthetic_demo.voice_capture_events (
  event_id uuid PRIMARY KEY,
  voice_session_id uuid NOT NULL REFERENCES synthetic_demo.voice_capture_sessions(voice_session_id),
  event_version integer NOT NULL CHECK (event_version >= 1),
  event_type text NOT NULL CHECK (event_type IN (
    'voice.session_authorized','voice.audio_custodied','voice.custody_failed',
    'voice.transcript_candidate_added','voice.demo_reviewed','voice.demo_returned'
  )),
  actor_role text NOT NULL CHECK (actor_role IN ('director','doctor','nurse','admissions','quality','specialist','system')),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'),
  classification text NOT NULL DEFAULT 'SYNTHETIC_ONLY' CHECK (classification='SYNTHETIC_ONLY'),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (voice_session_id,event_version)
);
CREATE INDEX synthetic_voice_events_timeline
  ON synthetic_demo.voice_capture_events(voice_session_id,event_version);

CREATE FUNCTION synthetic_demo.require_voice_session_event_for_mutation()
RETURNS trigger LANGUAGE plpgsql AS $voice_check$
DECLARE
  required_event text;
  event_exists boolean;
BEGIN
  IF TG_OP='INSERT' THEN
    SELECT EXISTS (
      SELECT 1 FROM synthetic_demo.voice_capture_events
      WHERE voice_session_id=NEW.voice_session_id AND event_version=1
        AND event_type='voice.session_authorized'
        AND payload->>'recordVersion'='1'
    ) INTO event_exists;
    IF NOT event_exists THEN
      RAISE EXCEPTION 'Synthetic voice session creation requires a matching authorization event';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.record_version <> OLD.record_version+1 THEN
    RAISE EXCEPTION 'Synthetic voice session record_version must advance exactly once';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    required_event := CASE NEW.status
      WHEN 'source_available' THEN 'voice.audio_custodied'
      WHEN 'candidate_pending_review' THEN 'voice.transcript_candidate_added'
      WHEN 'custody_failed' THEN 'voice.custody_failed'
      WHEN 'demo_reviewed' THEN 'voice.demo_reviewed'
      WHEN 'demo_returned' THEN 'voice.demo_returned'
      ELSE NULL
    END;
  ELSIF NEW.transcript_candidate IS DISTINCT FROM OLD.transcript_candidate THEN
    required_event := 'voice.transcript_candidate_added';
  ELSE
    RAISE EXCEPTION 'Synthetic voice session updates must change lifecycle state';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM synthetic_demo.voice_capture_events
    WHERE voice_session_id=NEW.voice_session_id
      AND event_version=NEW.record_version
      AND event_type=required_event
      AND payload->>'recordVersion'=NEW.record_version::text
  ) INTO event_exists;
  IF NOT event_exists THEN
    RAISE EXCEPTION 'Synthetic voice session transition requires its append-only event';
  END IF;
  RETURN NEW;
END;
$voice_check$;

CREATE CONSTRAINT TRIGGER synthetic_voice_session_mutation_requires_event
  AFTER INSERT OR UPDATE ON synthetic_demo.voice_capture_sessions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION synthetic_demo.require_voice_session_event_for_mutation();

CREATE TRIGGER synthetic_voice_events_append_only
  BEFORE UPDATE OR DELETE ON synthetic_demo.voice_capture_events
  FOR EACH ROW EXECUTE FUNCTION synthetic_demo.reject_immutable_mutation();

GRANT SELECT ON synthetic_demo.voice_capture_sessions,synthetic_demo.voice_capture_events
  TO medflow_synthetic_demo_runtime;
GRANT INSERT ON synthetic_demo.voice_capture_sessions,synthetic_demo.voice_capture_events
  TO medflow_synthetic_demo_runtime;
GRANT UPDATE (
  status,source_object_id,source_media_type,source_sha256,source_byte_size,source_duration_ms,
  sample_rate_hz,channel_count,bits_per_sample,codec,encryption_algorithm,encryption_key_id,
  storage_provider,transcript_candidate,transcript_sha256,transcript_revision,transcript_kind,
  review_type,review_decision,review_note,reviewed_by_role,record_version,updated_at,reviewed_at
) ON synthetic_demo.voice_capture_sessions TO medflow_synthetic_demo_runtime;
REVOKE DELETE,TRUNCATE ON synthetic_demo.voice_capture_sessions,synthetic_demo.voice_capture_events
  FROM medflow_synthetic_demo_runtime;
REVOKE UPDATE ON synthetic_demo.voice_capture_events FROM medflow_synthetic_demo_runtime;
