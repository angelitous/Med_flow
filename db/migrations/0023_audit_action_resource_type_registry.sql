-- Reconcile audit action/resource vocabularies after PISET's older 0019 migration.
-- Migration 0018 adds commissioning_preflight to resource_type, but the older
-- 0019 branch snapshot recreated the check without that value. Keep this forward
-- migration equivalent to the latest PISET target vocabulary on both branch lines.

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_action_check;

ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_action_check
  CHECK (action IN (
    'read','create','update','deny',
    'piset.aggregate_import.created',
    'piset.candidate_alert.generated',
    'piset.alert.reviewed'
  ));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;

ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type IN (
    'patient', 'encounter', 'authorization', 'bed', 'bed_assignment',
    'capture_import', 'capture_media_object', 'identity_match_case',
    'workflow_definition', 'workflow_instance', 'workflow_task',
    'workflow_stage_transition', 'workflow_safety_evaluation',
    'workflow_task_evidence', 'workflow_handoff', 'workflow_task_sla_event',
    'institution_profile', 'commissioning_preflight', 'piset_import_batch', 'piset_alert'
  ));

COMMENT ON CONSTRAINT access_events_action_check ON audit.access_events IS
  'Allowed audit actions include core operations and versioned PISET aggregate actions.';
COMMENT ON CONSTRAINT access_events_resource_type_check ON audit.access_events IS
  'Allowed audit resource types include patient administration, workflow, commissioning and PISET resources.';
