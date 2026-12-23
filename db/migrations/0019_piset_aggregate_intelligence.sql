-- PISET aggregate analytics. No individual-level patient facts are accepted here.
CREATE SCHEMA IF NOT EXISTS intelligence;

ALTER TABLE identity.role_permission_grants
  DROP CONSTRAINT IF EXISTS role_permission_grants_permission_code_check;
ALTER TABLE identity.role_permission_grants
  ADD CONSTRAINT role_permission_grants_permission_code_check
  CHECK (permission_code IN (
    'patient.read', 'patient.create', 'encounter.read', 'encounter.create',
    'encounter.update', 'bed.read', 'bed.assign',
    'patient.identity.match', 'patient.identity.adjudicate',
    'capture.import.create', 'capture.import.read', 'capture.import.review',
    'capture.media.create', 'capture.media.read', 'capture.media.review',
    'capture.media.delete', 'capture.media.reconcile', 'capture.media.retention',
    'workflow.definition.read', 'workflow.instance.start', 'workflow.instance.read',
    'workflow.task.read', 'workflow.task.claim', 'workflow.task.update',
    'workflow.task.escalate', 'workflow.stage.advance',
    'workflow.handoff.create', 'workflow.handoff.read',
    'workflow.handoff.respond', 'workflow.handoff.cancel', 'workflow.sla.process',
    'organization.profile.read', 'organization.profile.create',
    'organization.profile.revise', 'organization.profile.approve',
    'organization.profile.activate', 'organization.commissioning.read',
    'piset.read', 'piset.aggregate.import', 'piset.alert.review'
  ));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_action_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_action_check
  CHECK (action IN (
    'read','create','update','deny',
    'piset.aggregate_import.created',
    'piset.candidate_alert.generated',
    'piset.alert.reviewed'
  ));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type IN (
    'patient', 'encounter', 'authorization', 'bed', 'bed_assignment',
    'capture_import', 'capture_media_object', 'identity_match_case',
    'workflow_definition', 'workflow_instance', 'workflow_task',
    'workflow_stage_transition', 'workflow_safety_evaluation',
    'workflow_task_evidence', 'workflow_handoff', 'workflow_task_sla_event',
    'institution_profile', 'commissioning_preflight', 'piset_import_batch', 'piset_alert'
  ));

CREATE TABLE intelligence.piset_import_batches (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('operations','quality','research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_code text NOT NULL CHECK (source_code IN (
    'INEGI_EIC','INEGI_CSSSM','INEGI_ENIGH','INEGI_DEFUNCIONES',
    'DGIS_SINBA','SINAVE_SUIVE','RHOVE','CLUES','CONAPO',
    'INSTITUTION_AGGREGATE','DEMO_SYNTHETIC'
  )),
  dataset_code text NOT NULL CHECK (dataset_code IN (
    'population','disease_cases','disease_deaths','capacity',
    'economic_cost','pharmacy_stock','access'
  )),
  source_version text NOT NULL CHECK (length(source_version) BETWEEN 2 AND 100),
  published_at timestamptz,
  extracted_at timestamptz NOT NULL,
  license_code text NOT NULL CHECK (license_code IN ('PUBLIC_OFFICIAL','CC_BY_4_0','INSTITUTIONAL_AUTHORIZED','LICENSE_REVIEW_REQUIRED','DEMO_SYNTHETIC')),
  methodology_ref text NOT NULL CHECK (length(methodology_ref) BETWEEN 1 AND 512),
  coverage_note text NOT NULL CHECK (length(coverage_note) BETWEEN 1 AND 500),
  period_start date NOT NULL,
  period_end date NOT NULL,
  geography_level text NOT NULL CHECK (geography_level IN ('national','state','municipality','locality','facility')),
  row_count integer NOT NULL CHECK (row_count BETWEEN 1 AND 10000),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'accepted' CHECK (status IN ('accepted','rejected')),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id) REFERENCES organization.facilities(tenant_id,id),
  FOREIGN KEY (created_by_issuer,created_by_subject) REFERENCES identity.principals(issuer,subject),
  CHECK (period_end >= period_start)
);
CREATE INDEX piset_batches_period_idx
  ON intelligence.piset_import_batches(tenant_id,facility_id,purpose_code,period_end DESC,created_at DESC);

CREATE TABLE intelligence.piset_observations (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('operations','quality','research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL,
  row_number integer NOT NULL CHECK (row_number BETWEEN 1 AND 10000),
  geography_level text NOT NULL CHECK (geography_level IN ('national','state','municipality','locality','facility')),
  geography_code text NOT NULL CHECK (length(geography_code) BETWEEN 1 AND 80),
  geography_label text NOT NULL CHECK (length(geography_label) BETWEEN 1 AND 120),
  measure_code text NOT NULL CHECK (measure_code IN (
    'population','disease_cases','incident_cases','prevalent_cases','disease_deaths','available_beds','staff_fte',
    'equipment_units','service_capacity','cost_mxn','budget_mxn','expenditure_mxn',
    'tariff_mxn','compensation_mxn','stock_units','dispensed_units','prescribed_units',
    'population_travel_time_gt_30m','accessible_population','travel_time_minutes'
  )),
  dimension_code text NOT NULL CHECK (dimension_code IN (
    'none','condition_code','age_band','sex','service_code','resource_type','cost_center_code','medication_class'
  )),
  dimension_value text NOT NULL CHECK (length(dimension_value) BETWEEN 1 AND 100),
  value_numeric numeric(20,4) NOT NULL CHECK (value_numeric >= 0),
  unit_code text NOT NULL CHECK (unit_code IN ('person','case','death','bed','fte','equipment','service_unit','MXN','unit','minutes')),
  case_definition_ref text,
  period_start date NOT NULL,
  period_end date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,purpose_code,id),
  UNIQUE (tenant_id,facility_id,purpose_code,batch_id,row_number),
  FOREIGN KEY (tenant_id,facility_id,purpose_code,batch_id)
    REFERENCES intelligence.piset_import_batches(tenant_id,facility_id,purpose_code,id),
  CHECK (period_end >= period_start),
  CHECK (
    (measure_code IN ('disease_cases','incident_cases','prevalent_cases','disease_deaths') AND case_definition_ref IS NOT NULL)
    OR (measure_code NOT IN ('disease_cases','incident_cases','prevalent_cases','disease_deaths') AND case_definition_ref IS NULL)
  )
);
CREATE INDEX piset_observations_measure_geo_period_idx
  ON intelligence.piset_observations(tenant_id,facility_id,purpose_code,measure_code,geography_code,period_end DESC);
CREATE INDEX piset_observations_batch_idx
  ON intelligence.piset_observations(tenant_id,facility_id,purpose_code,batch_id);

CREATE TABLE intelligence.piset_alerts (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('operations','quality','research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  alert_fingerprint text NOT NULL CHECK (alert_fingerprint ~ '^[a-f0-9]{64}$'),
  alert_code text NOT NULL CHECK (alert_code ~ '^[A-Z0-9_]{3,64}$'),
  severity text NOT NULL CHECK (severity IN ('info','low','medium','high','critical')),
  status text NOT NULL DEFAULT 'candidate' CHECK (status IN ('candidate','accepted','false_positive','deferred')),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by_issuer text,
  reviewed_by_subject text,
  reviewed_at timestamptz,
  PRIMARY KEY (tenant_id,facility_id,purpose_code,id),
  UNIQUE (tenant_id,facility_id,purpose_code,alert_fingerprint),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id),
  FOREIGN KEY (created_by_issuer,created_by_subject) REFERENCES identity.principals(issuer,subject),
  FOREIGN KEY (reviewed_by_issuer,reviewed_by_subject) REFERENCES identity.principals(issuer,subject),
  CHECK (
    (status = 'candidate' AND reviewed_by_issuer IS NULL AND reviewed_by_subject IS NULL AND reviewed_at IS NULL)
    OR
    (status <> 'candidate' AND reviewed_by_issuer IS NOT NULL AND reviewed_by_subject IS NOT NULL AND reviewed_at IS NOT NULL)
  )
);
CREATE INDEX piset_alerts_status_idx
  ON intelligence.piset_alerts(tenant_id,facility_id,purpose_code,status,severity,created_at DESC);

CREATE TABLE intelligence.piset_alert_reviews (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('operations','quality','research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  alert_id uuid NOT NULL,
  from_status text NOT NULL CHECK (from_status IN ('candidate','accepted','false_positive','deferred')),
  to_status text NOT NULL CHECK (to_status IN ('accepted','false_positive','deferred')),
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  correlation_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,purpose_code,id),
  FOREIGN KEY (tenant_id,facility_id,purpose_code,alert_id)
    REFERENCES intelligence.piset_alerts(tenant_id,facility_id,purpose_code,id),
  FOREIGN KEY (actor_issuer,actor_subject) REFERENCES identity.principals(issuer,subject)
);
CREATE INDEX piset_alert_reviews_history_idx
  ON intelligence.piset_alert_reviews(tenant_id,facility_id,purpose_code,alert_id,created_at DESC);

CREATE TABLE intelligence.piset_idempotency (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('operations','quality','research')),
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  operation_code text NOT NULL CHECK (operation_code IN ('aggregate_import','alert_review')),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  response_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,purpose_code,actor_issuer,actor_subject,operation_code,idempotency_key),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id),
  FOREIGN KEY (actor_issuer,actor_subject) REFERENCES identity.principals(issuer,subject)
);

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'piset_import_batches','piset_observations','piset_alerts','piset_alert_reviews','piset_idempotency'
  ] LOOP
    EXECUTE format('ALTER TABLE intelligence.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE intelligence.%I FORCE ROW LEVEL SECURITY', table_name);
  END LOOP;
END $$;

CREATE POLICY piset_batches_select ON intelligence.piset_import_batches FOR SELECT TO medflow_app
USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND purpose_code=current_setting('medflow.purpose_code',true)
 AND current_setting('medflow.permission_code',true) IN ('piset.read','piset.aggregate.import','piset.alert.review'));
CREATE POLICY piset_batches_insert ON intelligence.piset_import_batches FOR INSERT TO medflow_app
WITH CHECK (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND purpose_code=current_setting('medflow.purpose_code',true)
 AND current_setting('medflow.permission_code',true)='piset.aggregate.import'
 AND created_by_issuer=current_setting('medflow.actor_issuer',true)
 AND created_by_subject=current_setting('medflow.actor_subject',true));

CREATE POLICY piset_observations_select ON intelligence.piset_observations FOR SELECT TO medflow_app
USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND purpose_code=current_setting('medflow.purpose_code',true)
 AND current_setting('medflow.permission_code',true) IN ('piset.read','piset.aggregate.import','piset.alert.review'));
CREATE POLICY piset_observations_insert ON intelligence.piset_observations FOR INSERT TO medflow_app
WITH CHECK (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND purpose_code=current_setting('medflow.purpose_code',true)
 AND current_setting('medflow.permission_code',true)='piset.aggregate.import');

CREATE POLICY piset_alerts_select ON intelligence.piset_alerts FOR SELECT TO medflow_app
USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND purpose_code=current_setting('medflow.purpose_code',true)
 AND current_setting('medflow.permission_code',true) IN ('piset.read','piset.aggregate.import','piset.alert.review'));
CREATE POLICY piset_alerts_insert ON intelligence.piset_alerts FOR INSERT TO medflow_app
WITH CHECK (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND purpose_code=current_setting('medflow.purpose_code',true)
 AND current_setting('medflow.permission_code',true)='piset.aggregate.import'
 AND created_by_issuer=current_setting('medflow.actor_issuer',true)
 AND created_by_subject=current_setting('medflow.actor_subject',true));
CREATE POLICY piset_alerts_update ON intelligence.piset_alerts FOR UPDATE TO medflow_app
USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND purpose_code=current_setting('medflow.purpose_code',true)
 AND current_setting('medflow.permission_code',true)='piset.alert.review')
WITH CHECK (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND purpose_code=current_setting('medflow.purpose_code',true)
 AND current_setting('medflow.permission_code',true)='piset.alert.review'
 AND reviewed_by_issuer=current_setting('medflow.actor_issuer',true)
 AND reviewed_by_subject=current_setting('medflow.actor_subject',true));

CREATE POLICY piset_reviews_select ON intelligence.piset_alert_reviews FOR SELECT TO medflow_app
USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND purpose_code=current_setting('medflow.purpose_code',true)
 AND current_setting('medflow.permission_code',true) IN ('piset.read','piset.alert.review'));
CREATE POLICY piset_reviews_insert ON intelligence.piset_alert_reviews FOR INSERT TO medflow_app
WITH CHECK (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND purpose_code=current_setting('medflow.purpose_code',true)
 AND current_setting('medflow.permission_code',true)='piset.alert.review'
 AND actor_issuer=current_setting('medflow.actor_issuer',true)
 AND actor_subject=current_setting('medflow.actor_subject',true));

CREATE POLICY piset_idempotency_select ON intelligence.piset_idempotency FOR SELECT TO medflow_app
USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND purpose_code=current_setting('medflow.purpose_code',true)
 AND actor_issuer=current_setting('medflow.actor_issuer',true)
 AND actor_subject=current_setting('medflow.actor_subject',true)
 AND current_setting('medflow.permission_code',true) IN ('piset.aggregate.import','piset.alert.review'));
CREATE POLICY piset_idempotency_insert ON intelligence.piset_idempotency FOR INSERT TO medflow_app
WITH CHECK (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND purpose_code=current_setting('medflow.purpose_code',true)
 AND actor_issuer=current_setting('medflow.actor_issuer',true)
 AND actor_subject=current_setting('medflow.actor_subject',true)
 AND current_setting('medflow.permission_code',true) IN ('piset.aggregate.import','piset.alert.review'));
CREATE POLICY piset_idempotency_update ON intelligence.piset_idempotency FOR UPDATE TO medflow_app
USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND purpose_code=current_setting('medflow.purpose_code',true)
 AND actor_issuer=current_setting('medflow.actor_issuer',true)
 AND actor_subject=current_setting('medflow.actor_subject',true)
 AND current_setting('medflow.permission_code',true) IN ('piset.aggregate.import','piset.alert.review'))
WITH CHECK (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND purpose_code=current_setting('medflow.purpose_code',true)
 AND actor_issuer=current_setting('medflow.actor_issuer',true)
 AND actor_subject=current_setting('medflow.actor_subject',true));

GRANT USAGE ON SCHEMA intelligence TO medflow_app;
GRANT SELECT,INSERT ON intelligence.piset_import_batches TO medflow_app;
GRANT SELECT,INSERT ON intelligence.piset_observations TO medflow_app;
GRANT SELECT,INSERT,UPDATE ON intelligence.piset_alerts TO medflow_app;
GRANT SELECT,INSERT ON intelligence.piset_alert_reviews TO medflow_app;
GRANT SELECT,INSERT,UPDATE ON intelligence.piset_idempotency TO medflow_app;
