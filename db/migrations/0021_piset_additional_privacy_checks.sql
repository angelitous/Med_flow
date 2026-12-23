-- Database-level privacy checks for free-text provenance and geography labels.
ALTER TABLE intelligence.piset_import_batches
  ADD CONSTRAINT piset_batch_methodology_no_identifiers_check
  CHECK (
    methodology_ref !~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}' AND
    methodology_ref !~* '[0-9]{10,}' AND
    methodology_ref !~* 'CURP|NOMBRE|TELEFONO|DOMICILIO'
  );

ALTER TABLE intelligence.piset_observations
  ADD CONSTRAINT piset_observations_geography_label_no_identifiers_check
  CHECK (
    geography_label !~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}' AND
    geography_label !~* '[0-9]{10,}' AND
    geography_label !~* 'CURP|NOMBRE|TELEFONO|DOMICILIO'
  );

COMMENT ON CONSTRAINT piset_batch_methodology_no_identifiers_check
  ON intelligence.piset_import_batches IS
  'Free-text source methodology references cannot contain email, long phone-like numbers or obvious person-identifier markers.';
COMMENT ON CONSTRAINT piset_observations_geography_label_no_identifiers_check
  ON intelligence.piset_observations IS
  'Geography display labels cannot contain email, long phone-like numbers or obvious person-identifier markers.';
