-- Extend small-cell suppression to hospital capacity and pharmaceutical quantity counts.
-- Fail closed if historical rows must be reviewed/suppressed before this invariant is installed.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM intelligence.piset_observations
     WHERE measure_code IN (
       'available_beds','equipment_units','stock_units','dispensed_units','prescribed_units'
     )
       AND value_numeric BETWEEN 1 AND 4
  ) THEN
    RAISE EXCEPTION 'PISET contains existing bed/equipment/pharmacy count cells from 1 to 4; suppress or remove them under the institution disclosure policy before migration 0024';
  END IF;
END
$$;

ALTER TABLE intelligence.piset_observations
  DROP CONSTRAINT IF EXISTS piset_observations_small_cell_suppression_check;

ALTER TABLE intelligence.piset_observations
  ADD CONSTRAINT piset_observations_small_cell_suppression_check
  CHECK (
    measure_code NOT IN (
      'population','accessible_population','population_travel_time_gt_30m',
      'incident_cases','prevalent_cases','disease_cases','disease_deaths',
      'available_beds','equipment_units','stock_units','dispensed_units','prescribed_units'
    ) OR value_numeric = 0 OR value_numeric >= 5
  );

COMMENT ON CONSTRAINT piset_observations_small_cell_suppression_check
  ON intelligence.piset_observations IS
  'Positive counts for population, disease, bed, equipment and pharmaceutical quantity measures below five must be suppressed before storage; institutions may apply a stricter threshold.';
