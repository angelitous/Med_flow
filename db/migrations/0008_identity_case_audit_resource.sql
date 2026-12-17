-- Extend the audit resource catalog for supervised patient identity reconciliation.
-- Case IDs are distinct from patient aggregate IDs; keep their audit namespace explicit.
ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;

ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type IN (
    'patient', 'encounter', 'authorization', 'bed', 'bed_assignment',
    'identity_match_case'
  ));
