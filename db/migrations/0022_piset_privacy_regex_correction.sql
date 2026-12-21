-- Correct the email-pattern escaping in PISET database privacy constraints.
-- Character class [.] avoids SQL/regex backslash ambiguity.
ALTER TABLE intelligence.piset_import_batches
  DROP CONSTRAINT IF EXISTS piset_batch_metadata_no_identifiers_check,
  DROP CONSTRAINT IF EXISTS piset_batch_methodology_no_identifiers_check;

ALTER TABLE intelligence.piset_import_batches
  ADD CONSTRAINT piset_batch_metadata_no_identifiers_check
  CHECK (
    coverage_note !~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}' AND
    coverage_note !~* '[0-9]{10,}' AND
    coverage_note !~* 'CURP|NOMBRE|TELEFONO|DOMICILIO'
  ),
  ADD CONSTRAINT piset_batch_methodology_no_identifiers_check
  CHECK (
    methodology_ref !~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}' AND
    methodology_ref !~* '[0-9]{10,}' AND
    methodology_ref !~* 'CURP|NOMBRE|TELEFONO|DOMICILIO'
  );

ALTER TABLE intelligence.piset_observations
  DROP CONSTRAINT IF EXISTS piset_observations_geography_label_no_identifiers_check;

ALTER TABLE intelligence.piset_observations
  ADD CONSTRAINT piset_observations_geography_label_no_identifiers_check
  CHECK (
    geography_label !~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}' AND
    geography_label !~* '[0-9]{10,}' AND
    geography_label !~* 'CURP|NOMBRE|TELEFONO|DOMICILIO'
  );

ALTER TABLE intelligence.piset_alert_reviews
  DROP CONSTRAINT IF EXISTS piset_alert_review_notes_no_identifiers_check;

ALTER TABLE intelligence.piset_alert_reviews
  ADD CONSTRAINT piset_alert_review_notes_no_identifiers_check
  CHECK (
    notes !~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}' AND
    notes !~* '[0-9]{10,}' AND
    notes !~* 'CURP|NOMBRE|TELEFONO|DOMICILIO'
  );

COMMENT ON CONSTRAINT piset_batch_metadata_no_identifiers_check
  ON intelligence.piset_import_batches IS
  'Coverage notes cannot contain emails, long phone-like numbers or obvious personal-identifier markers.';
COMMENT ON CONSTRAINT piset_batch_methodology_no_identifiers_check
  ON intelligence.piset_import_batches IS
  'Methodology references cannot contain emails, long phone-like numbers or obvious personal-identifier markers.';
COMMENT ON CONSTRAINT piset_observations_geography_label_no_identifiers_check
  ON intelligence.piset_observations IS
  'Geography labels cannot contain emails, long phone-like numbers or obvious personal-identifier markers.';
COMMENT ON CONSTRAINT piset_alert_review_notes_no_identifiers_check
  ON intelligence.piset_alert_reviews IS
  'Alert-review notes cannot contain emails, long phone-like numbers or obvious personal-identifier markers.';
