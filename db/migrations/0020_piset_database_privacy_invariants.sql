-- Defense-in-depth for PISET: suppression, discrete units and source privacy are
-- enforced by PostgreSQL as well as by the HTTP aggregate contract.
ALTER TABLE intelligence.piset_import_batches
  ADD CONSTRAINT piset_batches_approved_license_check
  CHECK (license_code IN ('PUBLIC_OFFICIAL','CC_BY_4_0','INSTITUTIONAL_AUTHORIZED'));

ALTER TABLE intelligence.piset_import_batches
  ADD CONSTRAINT piset_batches_not_synthetic_check
  CHECK (source_code <> 'DEMO_SYNTHETIC');

ALTER TABLE intelligence.piset_import_batches
  ADD CONSTRAINT piset_batch_metadata_no_identifiers_check
  CHECK (
    coverage_note !~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}' AND
    coverage_note !~* '[0-9]{10,}' AND
    coverage_note !~* 'CURP|NOMBRE|TELEFONO|DOMICILIO'
  );

ALTER TABLE intelligence.piset_observations
  ADD CONSTRAINT piset_observations_small_cell_suppression_check
  CHECK (
    measure_code NOT IN (
      'population','accessible_population','population_travel_time_gt_30m',
      'incident_cases','prevalent_cases','disease_cases','disease_deaths'
    ) OR value_numeric = 0 OR value_numeric >= 5
  );

ALTER TABLE intelligence.piset_observations
  ADD CONSTRAINT piset_observations_integer_count_check
  CHECK (
    measure_code NOT IN (
      'population','accessible_population','population_travel_time_gt_30m',
      'incident_cases','prevalent_cases','disease_cases','disease_deaths',
      'available_beds','equipment_units','stock_units','dispensed_units','prescribed_units'
    ) OR value_numeric = trunc(value_numeric)
  );

ALTER TABLE intelligence.piset_observations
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
  );

ALTER TABLE intelligence.piset_observations
  ADD CONSTRAINT piset_observations_case_definition_code_check
  CHECK (
    (measure_code IN ('incident_cases','prevalent_cases','disease_cases','disease_deaths')
      AND dimension_code='condition_code'
      AND case_definition_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,99}$')
    OR
    (measure_code NOT IN ('incident_cases','prevalent_cases','disease_cases','disease_deaths')
      AND case_definition_ref IS NULL)
  );

ALTER TABLE intelligence.piset_observations
  ADD CONSTRAINT piset_observations_dimension_value_pattern_check
  CHECK (dimension_value ~ '^[A-Za-z0-9._:-]{1,100}$');

CREATE UNIQUE INDEX piset_observations_batch_measure_unique_idx
  ON intelligence.piset_observations(
    tenant_id,facility_id,purpose_code,batch_id,geography_level,geography_code,
    measure_code,dimension_code,dimension_value,COALESCE(case_definition_ref,'')
  );

ALTER TABLE intelligence.piset_alert_reviews
  ADD CONSTRAINT piset_alert_review_notes_no_identifiers_check
  CHECK (
    notes !~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}' AND
    notes !~* '[0-9]{10,}' AND
    notes !~* 'CURP|NOMBRE|TELEFONO|DOMICILIO'
  );

COMMENT ON CONSTRAINT piset_observations_small_cell_suppression_check
  ON intelligence.piset_observations IS
  'Positive population and disease count cells below five must be suppressed before storage; stricter institutional thresholds are permitted.';
COMMENT ON CONSTRAINT piset_observations_integer_count_check
  ON intelligence.piset_observations IS
  'Discrete person, case, death, bed, equipment and stock counts cannot be fractional.';
COMMENT ON INDEX intelligence.piset_observations_batch_measure_unique_idx IS
  'Prevents duplicate aggregate geography/measure/dimension rows within one source batch.';
