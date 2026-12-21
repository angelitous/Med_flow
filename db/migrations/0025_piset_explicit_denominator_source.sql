-- Require each disease-count observation to identify the approved source
-- whose population denominator is being used. Do not infer this from the numerator source.
ALTER TABLE intelligence.piset_observations
  ADD COLUMN denominator_source_code text;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM intelligence.piset_observations
     WHERE measure_code IN ('disease_cases','incident_cases','prevalent_cases','disease_deaths')
       AND denominator_source_code IS NULL
  ) THEN
    RAISE EXCEPTION 'Existing disease observations require curator-approved denominator_source_code backfill before migration 0025 can be applied';
  END IF;
END
$$;

ALTER TABLE intelligence.piset_observations
  ADD CONSTRAINT piset_observations_denominator_source_check
  CHECK (
    (measure_code IN ('disease_cases','incident_cases','prevalent_cases','disease_deaths')
      AND denominator_source_code IS NOT NULL
      AND denominator_source_code IN (
        'INEGI_EIC','INEGI_CSSSM','INEGI_ENIGH','INEGI_DEFUNCIONES',
        'DGIS_SINBA','SINAVE_SUIVE','RHOVE','CLUES','CONAPO','INSTITUTION_AGGREGATE'
      ))
    OR
    (measure_code NOT IN ('disease_cases','incident_cases','prevalent_cases','disease_deaths')
      AND denominator_source_code IS NULL)
  );

CREATE INDEX piset_observations_denominator_lookup_idx
  ON intelligence.piset_observations(
    tenant_id,facility_id,purpose_code,denominator_source_code,
    geography_level,geography_code,period_start,period_end
  )
  WHERE measure_code IN ('disease_cases','incident_cases','prevalent_cases','disease_deaths');

COMMENT ON COLUMN intelligence.piset_observations.denominator_source_code IS
  'Curator-declared approved source_code for the population denominator; the rate engine requires an exact source, geography and reporting-period match. Null for non-disease observations.';
