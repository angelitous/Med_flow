-- Correctly escape literal dots in PostgreSQL email-pattern checks.
-- The earlier ordinary string literals contained two backslashes, which the
-- ARE engine interpreted as a literal backslash followed by a wildcard dot.
-- E-strings make the intended single regex escape explicit.

ALTER TABLE intelligence.piset_import_batches
  DROP CONSTRAINT piset_batch_metadata_no_identifiers_check,
  DROP CONSTRAINT piset_batch_methodology_no_identifiers_check;

ALTER TABLE intelligence.piset_import_batches
  ADD CONSTRAINT piset_batch_metadata_no_identifiers_check
  CHECK (
    coverage_note !~* E'[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}' AND
    coverage_note !~* E'[0-9]{10,}' AND
    coverage_note !~* E'CURP|NOMBRE|TELEFONO|DOMICILIO'
  ),
  ADD CONSTRAINT piset_batch_methodology_no_identifiers_check
  CHECK (
    methodology_ref !~* E'[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}' AND
    methodology_ref !~* E'[0-9]{10,}' AND
    methodology_ref !~* E'CURP|NOMBRE|TELEFONO|DOMICILIO'
  );

ALTER TABLE intelligence.piset_observations
  DROP CONSTRAINT piset_observations_geography_label_no_identifiers_check;

ALTER TABLE intelligence.piset_observations
  ADD CONSTRAINT piset_observations_geography_label_no_identifiers_check
  CHECK (
    geography_label !~* E'[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}' AND
    geography_label !~* E'[0-9]{10,}' AND
    geography_label !~* E'CURP|NOMBRE|TELEFONO|DOMICILIO'
  );

ALTER TABLE intelligence.piset_alert_reviews
  DROP CONSTRAINT piset_alert_review_notes_no_identifiers_check;

ALTER TABLE intelligence.piset_alert_reviews
  ADD CONSTRAINT piset_alert_review_notes_no_identifiers_check
  CHECK (
    notes !~* E'[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}' AND
    notes !~* E'[0-9]{10,}' AND
    notes !~* E'CURP|NOMBRE|TELEFONO|DOMICILIO'
  );

COMMENT ON CONSTRAINT piset_batch_metadata_no_identifiers_check
  ON intelligence.piset_import_batches IS
  'Source coverage notes cannot contain email, long phone-like numbers or obvious person-identifier markers.';
COMMENT ON CONSTRAINT piset_batch_methodology_no_identifiers_check
  ON intelligence.piset_import_batches IS
  'Source methodology references cannot contain email, long phone-like numbers or obvious person-identifier markers.';
COMMENT ON CONSTRAINT piset_observations_geography_label_no_identifiers_check
  ON intelligence.piset_observations IS
  'Geography display labels cannot contain email, long phone-like numbers or obvious person-identifier markers.';
COMMENT ON CONSTRAINT piset_alert_review_notes_no_identifiers_check
  ON intelligence.piset_alert_reviews IS
  'Alert review notes cannot contain email, long phone-like numbers or obvious person-identifier markers.';
