CREATE SCHEMA synthetic_demo AUTHORIZATION medflow_synthetic_demo_owner;
REVOKE ALL ON SCHEMA synthetic_demo FROM PUBLIC;
GRANT USAGE ON SCHEMA synthetic_demo TO medflow_synthetic_demo_runtime;

CREATE TABLE synthetic_demo.hospitals (
  hospital_id text PRIMARY KEY, name text NOT NULL, short_name text NOT NULL,
  provider text NOT NULL, provider_code text NOT NULL, municipality text NOT NULL,
  hospital_type text NOT NULL, capacity_reference_beds integer NOT NULL CHECK (capacity_reference_beds >= 0),
  source_references jsonb NOT NULL CHECK (jsonb_typeof(source_references) = 'array'),
  model_version text NOT NULL,
  classification text NOT NULL DEFAULT 'SYNTHETIC_ONLY' CHECK (classification = 'SYNTHETIC_ONLY'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE synthetic_demo.services (
  service_id text PRIMARY KEY, hospital_id text NOT NULL REFERENCES synthetic_demo.hospitals(hospital_id),
  service_code text NOT NULL, name text NOT NULL, bed_weight numeric(6,5) NOT NULL DEFAULT 0 CHECK (bed_weight >= 0 AND bed_weight <= 1),
  UNIQUE (hospital_id, service_code), UNIQUE (hospital_id, service_id)
);
CREATE TABLE synthetic_demo.beds (
  bed_id uuid PRIMARY KEY, hospital_id text NOT NULL, service_id text NOT NULL,
  bed_code text NOT NULL, status text NOT NULL DEFAULT 'available'
    CHECK (status IN ('available','occupied','reserved','cleaning','maintenance')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (hospital_id, bed_code), UNIQUE (hospital_id, bed_id),
  FOREIGN KEY (hospital_id, service_id) REFERENCES synthetic_demo.services(hospital_id, service_id)
);
CREATE TABLE synthetic_demo.patients (
  patient_id uuid PRIMARY KEY, patient_reference text NOT NULL UNIQUE,
  age_years integer CHECK (age_years BETWEEN 0 AND 120),
  sex_at_registration text NOT NULL CHECK (sex_at_registration IN ('F','M','X','UNSPECIFIED')),
  synthetic boolean NOT NULL DEFAULT true CHECK (synthetic = true),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE synthetic_demo.encounters (
  encounter_id uuid PRIMARY KEY, patient_id uuid NOT NULL REFERENCES synthetic_demo.patients(patient_id),
  hospital_id text NOT NULL REFERENCES synthetic_demo.hospitals(hospital_id), service_id text,
  status text NOT NULL CHECK (status IN ('registered','triaged','service_assigned','admitted','in_care','reviewed','discharged','cancelled')),
  triage_acuity integer CHECK (triage_acuity BETWEEN 1 AND 5),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  opened_at timestamptz NOT NULL DEFAULT now(), admitted_at timestamptz, discharged_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (hospital_id, service_id) REFERENCES synthetic_demo.services(hospital_id, service_id)
);
CREATE UNIQUE INDEX synthetic_one_active_encounter_patient ON synthetic_demo.encounters(patient_id)
  WHERE status NOT IN ('discharged','cancelled');
CREATE INDEX synthetic_encounter_hospital_status ON synthetic_demo.encounters(hospital_id,status,opened_at DESC);
CREATE TABLE synthetic_demo.bed_assignments (
  assignment_id uuid PRIMARY KEY, encounter_id uuid NOT NULL REFERENCES synthetic_demo.encounters(encounter_id),
  hospital_id text NOT NULL, bed_id uuid NOT NULL, assigned_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  FOREIGN KEY (hospital_id, bed_id) REFERENCES synthetic_demo.beds(hospital_id, bed_id)
);
CREATE UNIQUE INDEX synthetic_one_active_assignment_bed ON synthetic_demo.bed_assignments(hospital_id,bed_id)
  WHERE released_at IS NULL;
CREATE UNIQUE INDEX synthetic_one_active_assignment_encounter ON synthetic_demo.bed_assignments(encounter_id)
  WHERE released_at IS NULL;
CREATE TABLE synthetic_demo.observations (
  observation_id uuid PRIMARY KEY, encounter_id uuid NOT NULL REFERENCES synthetic_demo.encounters(encounter_id),
  metric_code text NOT NULL, value_numeric numeric(10,3) NOT NULL, unit_code text NOT NULL,
  observed_at timestamptz NOT NULL DEFAULT now(),
  classification text NOT NULL DEFAULT 'SYNTHETIC_ONLY' CHECK (classification='SYNTHETIC_ONLY')
);
CREATE TABLE synthetic_demo.evolutions (
  evolution_id uuid PRIMARY KEY, encounter_id uuid NOT NULL REFERENCES synthetic_demo.encounters(encounter_id),
  note text NOT NULL CHECK (length(note) BETWEEN 1 AND 2000), author_role text NOT NULL,
  classification text NOT NULL DEFAULT 'SYNTHETIC_ONLY' CHECK (classification='SYNTHETIC_ONLY'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE synthetic_demo.consultations (
  consultation_id uuid PRIMARY KEY, encounter_id uuid NOT NULL REFERENCES synthetic_demo.encounters(encounter_id),
  specialty_code text NOT NULL, status text NOT NULL DEFAULT 'requested'
  CHECK (status IN ('requested','accepted','declined','completed','cancelled')),
  requested_by_role text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE synthetic_demo.professional_reviews (
  review_id uuid PRIMARY KEY, encounter_id uuid NOT NULL REFERENCES synthetic_demo.encounters(encounter_id),
  review_decision text NOT NULL CHECK (review_decision IN ('accepted','deferred','needs_correction')),
  reviewer_role text NOT NULL,
  review_type text NOT NULL DEFAULT 'SIMULATED_DEMO_ROLE_REVIEW' CHECK (review_type='SIMULATED_DEMO_ROLE_REVIEW'),
  clinical_attestation boolean NOT NULL DEFAULT false CHECK (clinical_attestation=false),
  note text NOT NULL CHECK (length(note) BETWEEN 1 AND 1000), reviewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE synthetic_demo.encounter_events (
  event_id uuid PRIMARY KEY, encounter_id uuid NOT NULL REFERENCES synthetic_demo.encounters(encounter_id),
  event_version integer NOT NULL CHECK (event_version >= 1), event_type text NOT NULL,
  actor_role text NOT NULL, payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'),
  classification text NOT NULL DEFAULT 'SYNTHETIC_ONLY' CHECK (classification='SYNTHETIC_ONLY'),
  recorded_at timestamptz NOT NULL DEFAULT now(), UNIQUE (encounter_id,event_version)
);
CREATE INDEX synthetic_events_timeline ON synthetic_demo.encounter_events(encounter_id,event_version);
CREATE TABLE synthetic_demo.transfers (
  transfer_id uuid PRIMARY KEY, encounter_id uuid NOT NULL REFERENCES synthetic_demo.encounters(encounter_id),
  source_hospital_id text NOT NULL REFERENCES synthetic_demo.hospitals(hospital_id),
  destination_hospital_id text NOT NULL REFERENCES synthetic_demo.hospitals(hospital_id),
  source_bed_id uuid NOT NULL, destination_bed_id uuid NOT NULL, transferred_at timestamptz NOT NULL DEFAULT now(),
  CHECK (source_hospital_id <> destination_hospital_id)
);
CREATE TABLE synthetic_demo.commands (
  idempotency_key text PRIMARY KEY CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  command_type text NOT NULL, request_digest text NOT NULL CHECK (request_digest ~ '^[a-f0-9]{64}$'),
  response jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION synthetic_demo.reject_immutable_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Synthetic operation evidence is append-only'; END;
$$;
CREATE TRIGGER synthetic_events_append_only BEFORE UPDATE OR DELETE ON synthetic_demo.encounter_events
  FOR EACH ROW EXECUTE FUNCTION synthetic_demo.reject_immutable_mutation();
CREATE TRIGGER synthetic_observations_append_only BEFORE UPDATE OR DELETE ON synthetic_demo.observations
  FOR EACH ROW EXECUTE FUNCTION synthetic_demo.reject_immutable_mutation();
CREATE TRIGGER synthetic_evolutions_append_only BEFORE UPDATE OR DELETE ON synthetic_demo.evolutions
  FOR EACH ROW EXECUTE FUNCTION synthetic_demo.reject_immutable_mutation();
CREATE TRIGGER synthetic_consultations_append_only BEFORE UPDATE OR DELETE ON synthetic_demo.consultations
  FOR EACH ROW EXECUTE FUNCTION synthetic_demo.reject_immutable_mutation();
CREATE TRIGGER synthetic_reviews_append_only BEFORE UPDATE OR DELETE ON synthetic_demo.professional_reviews
  FOR EACH ROW EXECUTE FUNCTION synthetic_demo.reject_immutable_mutation();
CREATE TRIGGER synthetic_transfers_append_only BEFORE UPDATE OR DELETE ON synthetic_demo.transfers
  FOR EACH ROW EXECUTE FUNCTION synthetic_demo.reject_immutable_mutation();

GRANT SELECT ON ALL TABLES IN SCHEMA synthetic_demo TO medflow_synthetic_demo_runtime;
GRANT INSERT ON synthetic_demo.patients,synthetic_demo.encounters,synthetic_demo.bed_assignments,
  synthetic_demo.observations,synthetic_demo.evolutions,synthetic_demo.consultations,
  synthetic_demo.professional_reviews,synthetic_demo.encounter_events,synthetic_demo.transfers,
  synthetic_demo.commands TO medflow_synthetic_demo_runtime;
GRANT UPDATE (service_id,status,triage_acuity,record_version,admitted_at,discharged_at,updated_at)
  ON synthetic_demo.encounters TO medflow_synthetic_demo_runtime;
GRANT UPDATE (status,updated_at) ON synthetic_demo.beds TO medflow_synthetic_demo_runtime;
GRANT UPDATE (released_at) ON synthetic_demo.bed_assignments TO medflow_synthetic_demo_runtime;
GRANT UPDATE (response) ON synthetic_demo.commands TO medflow_synthetic_demo_runtime;
REVOKE UPDATE,DELETE,TRUNCATE ON synthetic_demo.hospitals,synthetic_demo.services,synthetic_demo.patients,
  synthetic_demo.observations,synthetic_demo.evolutions,synthetic_demo.consultations,
  synthetic_demo.professional_reviews,synthetic_demo.encounter_events,synthetic_demo.transfers
  FROM medflow_synthetic_demo_runtime;
