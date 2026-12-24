-- Institutional Workforce assignment lifecycle uses the canonical Core outbox.
-- The synthetic-demo workforce roster remains isolated in synthetic_demo.

ALTER TABLE integration.outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE integration.outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check
  CHECK (aggregate_type = ANY (ARRAY[
    'patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow',
    'clinical_assessment', 'clinical_outcome', 'clinical_learning_governance',
    'workforce_assignment'
  ]::text[]));

ALTER TABLE integration.inbox_messages
  DROP CONSTRAINT IF EXISTS inbox_messages_aggregate_type_check;
ALTER TABLE integration.inbox_messages
  ADD CONSTRAINT inbox_messages_aggregate_type_check
  CHECK (aggregate_type = ANY (ARRAY[
    'patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow',
    'clinical_assessment', 'clinical_outcome', 'clinical_learning_governance',
    'workforce_assignment'
  ]::text[]));

ALTER TABLE integration.consumer_aggregate_positions
  DROP CONSTRAINT IF EXISTS consumer_aggregate_positions_aggregate_type_check;
ALTER TABLE integration.consumer_aggregate_positions
  ADD CONSTRAINT consumer_aggregate_positions_aggregate_type_check
  CHECK (aggregate_type = ANY (ARRAY[
    'patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow',
    'clinical_assessment', 'clinical_outcome', 'clinical_learning_governance',
    'workforce_assignment'
  ]::text[]));

DROP POLICY IF EXISTS outbox_append_workforce_assignment ON integration.outbox_events;
CREATE POLICY outbox_append_workforce_assignment ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND aggregate_type = 'workforce_assignment'
    AND current_setting('medflow.permission_code', true) IN (
      'workforce.assignment.create',
      'workforce.assignment.approve',
      'workforce.assignment.suspend'
    )
  );
