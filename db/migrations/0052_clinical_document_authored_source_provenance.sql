-- MEDFLOW migration 0052: immutable clinician-authored assertion provenance.
-- A typed/structured assertion is attributable documentation, not independently verified evidence.
-- Raw section content remains in the content-hashed document revision; this table records provenance only.

CREATE TABLE clinical.document_authored_sources (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  id uuid NOT NULL,
  document_id uuid NOT NULL,
  revision_number integer NOT NULL CHECK (revision_number >= 1),
  section_code text NOT NULL CHECK (section_code IN (
    'interval_history','subjective','objective','vitals','relevant_results',
    'problem_assessment','differential','reasoning','plan','treatment_response',
    'prognosis','follow_up','precautions','other_approved'
  )),
  input_mode text NOT NULL CHECK (input_mode IN ('free_text','structured_form')),
  assertion_kind text NOT NULL DEFAULT 'clinician_authored_assertion'
    CHECK (assertion_kind = 'clinician_authored_assertion'),
  source_ref text NOT NULL CHECK (
    source_ref ~ '^urn:medflow:clinical-document-authored:[0-9a-f-]{36}:[a-f0-9]{64}$'
  ),
  assertion_sha256 text NOT NULL CHECK (assertion_sha256 ~ '^[a-f0-9]{64}$'),
  contract_version integer NOT NULL CHECK (contract_version = 2),
  authored_by_issuer text NOT NULL,
  authored_by_subject text NOT NULL,
  client_id text CHECK (client_id IS NULL OR length(client_id) BETWEEN 1 AND 256),
  captured_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, document_id, revision_number, section_code),
  UNIQUE (tenant_id, facility_id, purpose_code, source_ref),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, revision_number)
    REFERENCES clinical.document_revisions(tenant_id, facility_id, purpose_code, document_id, revision_number),
  FOREIGN KEY (authored_by_issuer, authored_by_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX clinical_document_authored_sources_revision_idx
  ON clinical.document_authored_sources(
    tenant_id, facility_id, purpose_code, document_id, revision_number, section_code
  );

CREATE OR REPLACE FUNCTION clinical.prevent_authored_source_mutation()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
BEGIN
  RAISE EXCEPTION 'clinician-authored source provenance is append-only'
    USING ERRCODE = '42501';
END;
$medflow$;

CREATE TRIGGER clinical_document_authored_source_immutable
  BEFORE UPDATE OR DELETE ON clinical.document_authored_sources
  FOR EACH ROW EXECUTE FUNCTION clinical.prevent_authored_source_mutation();

ALTER TABLE clinical.document_authored_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_authored_sources FORCE ROW LEVEL SECURITY;

CREATE POLICY clinical_document_authored_sources_select
  ON clinical.document_authored_sources FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create','clinical.document.read','clinical.document.revise',
      'clinical.document.submit','clinical.document.review','clinical.document.sign',
      'clinical.document.amend'
    )
    AND EXISTS (
      SELECT 1 FROM clinical.documents d
       WHERE d.tenant_id = clinical.document_authored_sources.tenant_id
         AND d.facility_id = clinical.document_authored_sources.facility_id
         AND d.purpose_code = clinical.document_authored_sources.purpose_code
         AND d.id = clinical.document_authored_sources.document_id
    )
  );

CREATE POLICY clinical_document_authored_sources_insert
  ON clinical.document_authored_sources FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create','clinical.document.revise','clinical.document.amend'
    )
    AND authored_by_issuer = current_setting('medflow.actor_issuer', true)
    AND authored_by_subject = current_setting('medflow.actor_subject', true)
    AND assertion_kind = 'clinician_authored_assertion'
    AND EXISTS (
      SELECT 1
        FROM clinical.document_revisions r
        JOIN clinical.documents d
          ON d.tenant_id = r.tenant_id
         AND d.facility_id = r.facility_id
         AND d.purpose_code = r.purpose_code
         AND d.id = r.document_id
       WHERE r.tenant_id = clinical.document_authored_sources.tenant_id
         AND r.facility_id = clinical.document_authored_sources.facility_id
         AND r.purpose_code = clinical.document_authored_sources.purpose_code
         AND r.document_id = clinical.document_authored_sources.document_id
         AND r.revision_number = clinical.document_authored_sources.revision_number
         AND r.authored_by_issuer = current_setting('medflow.actor_issuer', true)
         AND r.authored_by_subject = current_setting('medflow.actor_subject', true)
    )
  );

REVOKE ALL ON clinical.document_authored_sources FROM PUBLIC;
REVOKE UPDATE, DELETE ON clinical.document_authored_sources FROM medflow_app;
GRANT SELECT, INSERT ON clinical.document_authored_sources TO medflow_app;
