-- Persist denominator-backed, reference-confirmed incidence-rate lineage in the
-- existing PISET observation ledger. No patient-level records are introduced.
ALTER TABLE intelligence.piset_observations
  ALTER COLUMN value_numeric TYPE numeric(20,6)
  USING value_numeric::numeric(20,6);

ALTER TABLE intelligence.piset_observations
  DROP CONSTRAINT IF EXISTS piset_observations_measure_code_check,
  DROP CONSTRAINT IF EXISTS piset_observations_unit_code_check,
  DROP CONSTRAINT IF EXISTS piset_observations_unit_measure_check,
  DROP CONSTRAINT IF EXISTS piset_observations_denominator_source_check,
  DROP CONSTRAINT IF EXISTS piset_observations_case_definition_code_check,
  -- Legacy anonymous CHECK from migration 0019 still rejected incidence-rate
  -- rows carrying a case-definition reference; the named replacement below
  -- preserves the intended invariant and adds the new rate measure.
  DROP CONSTRAINT IF EXISTS piset_observations_check1;

ALTER TABLE intelligence.piset_observations
  ADD COLUMN case_definition_version text,
  ADD COLUMN numerator_value bigint,
  ADD COLUMN denominator_value bigint,
  ADD COLUMN denominator_source_version text,
  ADD COLUMN evidence_policy_version text,
  ADD COLUMN authorization_ref text,
  ADD COLUMN authorization_expires_at timestamptz,
  ADD COLUMN privacy_assessment_ref text,
  ADD COLUMN privacy_expires_at timestamptz,
  ADD COLUMN case_definition_approved_by text,
  ADD COLUMN case_definition_approved_at timestamptz,
  ADD COLUMN reference_standard text,
  ADD COLUMN reference_verdict text,
  ADD COLUMN source_watermark_at timestamptz,
  ADD COLUMN evidence_policy_approved_by text,
  ADD COLUMN evidence_policy_approved_at timestamptz;

ALTER TABLE intelligence.piset_observations
  ADD CONSTRAINT piset_observations_measure_code_check
  CHECK (measure_code IN (
    'population','disease_cases','incident_cases','prevalent_cases','disease_deaths',
    'incidence_rate_per_100k','available_beds','staff_fte','equipment_units','service_capacity',
    'cost_mxn','budget_mxn','expenditure_mxn','tariff_mxn','compensation_mxn',
    'stock_units','dispensed_units','prescribed_units',
    'population_travel_time_gt_30m','accessible_population','travel_time_minutes'
  )),
  ADD CONSTRAINT piset_observations_unit_code_check
  CHECK (unit_code IN (
    'person','case','death','bed','fte','equipment','service_unit','MXN','unit','minutes','cases_per_100k'
  )),
  ADD CONSTRAINT piset_observations_unit_measure_check
  CHECK (
    (measure_code IN ('population','accessible_population','population_travel_time_gt_30m') AND unit_code='person')
    OR (measure_code IN ('incident_cases','prevalent_cases','disease_cases') AND unit_code='case')
    OR (measure_code='disease_deaths' AND unit_code='death')
    OR (measure_code='available_beds' AND unit_code='bed')
    OR (measure_code='staff_fte' AND unit_code='fte')
    OR (measure_code='equipment_units' AND unit_code='equipment')
    OR (measure_code IN ('cost_mxn','budget_mxn','expenditure_mxn','tariff_mxn','compensation_mxn') AND unit_code='MXN')
    OR (measure_code='travel_time_minutes' AND unit_code='minutes')
    OR (measure_code IN ('stock_units','dispensed_units','prescribed_units') AND unit_code='unit')
    OR (measure_code='service_capacity' AND unit_code='service_unit')
    OR (measure_code='incidence_rate_per_100k' AND unit_code='cases_per_100k')
  ),
  ADD CONSTRAINT piset_observations_case_definition_code_check
  CHECK (
    (
      measure_code IN ('incident_cases','prevalent_cases','disease_cases','disease_deaths','incidence_rate_per_100k')
      AND dimension_code='condition_code'
      AND case_definition_ref IS NOT NULL
      AND case_definition_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,99}$'
    )
    OR
    (
      measure_code NOT IN ('incident_cases','prevalent_cases','disease_cases','disease_deaths','incidence_rate_per_100k')
      AND case_definition_ref IS NULL
    )
  ) NOT VALID,
  ADD CONSTRAINT piset_observations_denominator_source_check
  CHECK (
    (
      measure_code IN ('disease_cases','incident_cases','prevalent_cases','disease_deaths','incidence_rate_per_100k')
      AND denominator_source_code IS NOT NULL
      AND denominator_source_code IN (
        'INEGI_EIC','INEGI_CSSSM','INEGI_ENIGH','INEGI_DEFUNCIONES',
        'DGIS_SINBA','SINAVE_SUIVE','RHOVE','CLUES','CONAPO','INSTITUTION_AGGREGATE'
      )
    )
    OR
    (
      measure_code NOT IN ('disease_cases','incident_cases','prevalent_cases','disease_deaths','incidence_rate_per_100k')
      AND denominator_source_code IS NULL
    )
  ) NOT VALID,
  ADD CONSTRAINT piset_observations_incidence_rate_provenance_check
  CHECK (
    (
      measure_code = 'incidence_rate_per_100k'
      AND unit_code = 'cases_per_100k'
      AND dimension_code = 'condition_code'
      AND case_definition_ref IS NOT NULL
      AND case_definition_version IS NOT NULL
      AND length(case_definition_version) BETWEEN 1 AND 64
      AND case_definition_version !~ '[^A-Za-z0-9._-]'
      AND numerator_value IS NOT NULL
      AND numerator_value >= 5
      AND denominator_value IS NOT NULL
      AND denominator_value > 0
      AND denominator_source_version IS NOT NULL
      AND length(denominator_source_version) BETWEEN 1 AND 64
      AND denominator_source_version !~ '[^A-Za-z0-9._-]'
      AND evidence_policy_version IS NOT NULL
      AND length(evidence_policy_version) BETWEEN 1 AND 64
      AND evidence_policy_version !~ '[^A-Za-z0-9._-]'
      AND authorization_ref IS NOT NULL
      AND length(authorization_ref) BETWEEN 2 AND 160
      AND authorization_ref !~ '[^A-Za-z0-9._:/-]'
      AND authorization_expires_at IS NOT NULL
      AND privacy_assessment_ref IS NOT NULL
      AND length(privacy_assessment_ref) BETWEEN 2 AND 160
      AND privacy_assessment_ref !~ '[^A-Za-z0-9._:/-]'
      AND privacy_expires_at IS NOT NULL
      AND case_definition_approved_by IS NOT NULL
      AND length(case_definition_approved_by) BETWEEN 1 AND 120
      AND case_definition_approved_by !~ '[^A-Za-z0-9._-]'
      AND case_definition_approved_at IS NOT NULL
      AND reference_standard IS NOT NULL
      AND reference_standard IN (
        'histopathology','microbiology','validated_imaging_criteria',
        'operative_finding','independent_expert_panel'
      )
      AND reference_verdict IS NOT NULL
      AND reference_verdict = 'confirmed_against_reference'
      AND source_watermark_at IS NOT NULL
      AND evidence_policy_approved_by IS NOT NULL
      AND length(evidence_policy_approved_by) BETWEEN 1 AND 120
      AND evidence_policy_approved_by !~ '[^A-Za-z0-9._-]'
      AND evidence_policy_approved_at IS NOT NULL
      AND abs(value_numeric - ((numerator_value::numeric / denominator_value::numeric) * 100000)) <= 0.000001
    )
    OR
    (
      measure_code <> 'incidence_rate_per_100k'
      AND case_definition_version IS NULL
      AND numerator_value IS NULL
      AND denominator_value IS NULL
      AND denominator_source_version IS NULL
      AND evidence_policy_version IS NULL
      AND authorization_ref IS NULL
      AND authorization_expires_at IS NULL
      AND privacy_assessment_ref IS NULL
      AND privacy_expires_at IS NULL
      AND case_definition_approved_by IS NULL
      AND case_definition_approved_at IS NULL
      AND reference_standard IS NULL
      AND reference_verdict IS NULL
      AND source_watermark_at IS NULL
      AND evidence_policy_approved_by IS NULL
      AND evidence_policy_approved_at IS NULL
    )
  );

CREATE INDEX piset_observations_incidence_rate_lineage_idx
  ON intelligence.piset_observations(
    tenant_id,facility_id,purpose_code,geography_code,measure_code,
    case_definition_ref,case_definition_version,denominator_source_code,denominator_source_version,
    period_end DESC
  )
  WHERE measure_code='incidence_rate_per_100k';

COMMENT ON COLUMN intelligence.piset_observations.numerator_value IS
  'Reference-confirmed aggregate incident-case numerator for incidence_rate_per_100k; small-cell suppression is enforced before persistence.';
COMMENT ON COLUMN intelligence.piset_observations.denominator_value IS
  'Explicit population denominator used to calculate incidence_rate_per_100k; denominator source and version are stored separately.';
COMMENT ON COLUMN intelligence.piset_observations.evidence_policy_version IS
  'Version of the approved case-evidence policy used to qualify the aggregate numerator; no person-level evidence is persisted in PISET.';
