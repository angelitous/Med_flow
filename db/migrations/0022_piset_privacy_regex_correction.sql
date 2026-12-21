-- Correct PISET free-text email detectors without modifying prior migrations.
-- Schema 0019 and later PISET migrations are deployed on different feature lines.
-- Apply each invariant only when its source column exists; this keeps the migration
-- additive and makes it safe both before and after the provenance columns arrive.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema='intelligence'
       AND table_name='piset_import_batches'
       AND column_name='coverage_note'
  ) THEN
    ALTER TABLE intelligence.piset_import_batches
      DROP CONSTRAINT IF EXISTS piset_batch_metadata_no_identifiers_check;
    ALTER TABLE intelligence.piset_import_batches
      ADD CONSTRAINT piset_batch_metadata_no_identifiers_check
      CHECK (
        coverage_note !~* E'[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}' AND
        coverage_note !~* E'[0-9]{10,}' AND
        coverage_note !~* E'CURP|NOMBRE|TELEFONO|DOMICILIO'
      );
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema='intelligence'
       AND table_name='piset_import_batches'
       AND column_name='methodology_ref'
  ) THEN
    ALTER TABLE intelligence.piset_import_batches
      DROP CONSTRAINT IF EXISTS piset_batch_methodology_no_identifiers_check;
    ALTER TABLE intelligence.piset_import_batches
      ADD CONSTRAINT piset_batch_methodology_no_identifiers_check
      CHECK (
        methodology_ref !~* E'[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}' AND
        methodology_ref !~* E'[0-9]{10,}' AND
        methodology_ref !~* E'CURP|NOMBRE|TELEFONO|DOMICILIO'
      );
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema='intelligence'
       AND table_name='piset_observations'
       AND column_name='geography_label'
  ) THEN
    ALTER TABLE intelligence.piset_observations
      DROP CONSTRAINT IF EXISTS piset_observations_geography_label_no_identifiers_check;
    ALTER TABLE intelligence.piset_observations
      ADD CONSTRAINT piset_observations_geography_label_no_identifiers_check
      CHECK (
        geography_label !~* E'[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}' AND
        geography_label !~* E'[0-9]{10,}' AND
        geography_label !~* E'CURP|NOMBRE|TELEFONO|DOMICILIO'
      );
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema='intelligence'
       AND table_name='piset_alert_reviews'
       AND column_name='notes'
  ) THEN
    ALTER TABLE intelligence.piset_alert_reviews
      DROP CONSTRAINT IF EXISTS piset_alert_review_notes_no_identifiers_check;
    ALTER TABLE intelligence.piset_alert_reviews
      ADD CONSTRAINT piset_alert_review_notes_no_identifiers_check
      CHECK (
        notes !~* E'[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}' AND
        notes !~* E'[0-9]{10,}' AND
        notes !~* E'CURP|NOMBRE|TELEFONO|DOMICILIO'
      );
  END IF;
END
$$;

COMMENT ON CONSTRAINT piset_observations_geography_label_no_identifiers_check
  ON intelligence.piset_observations IS
  'Geography display labels cannot contain email, long phone-like numbers or obvious person-identifier markers.';
COMMENT ON CONSTRAINT piset_alert_review_notes_no_identifiers_check
  ON intelligence.piset_alert_reviews IS
  'Alert review notes cannot contain email, long phone-like numbers or obvious person-identifier markers.';
