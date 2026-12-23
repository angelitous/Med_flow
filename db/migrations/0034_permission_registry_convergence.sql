-- Reconcile the append-only permission, command and audit registries after composing
-- workforce, patient-care-team, partner-integration and non-clinical supply verticals.
-- Each feature migration owns its domain objects; this migration preserves their shared
-- allow-lists as one canonical superset after all verticals have been installed.

ALTER TABLE identity.role_permission_grants
  DROP CONSTRAINT IF EXISTS role_permission_grants_permission_code_check;
ALTER TABLE identity.role_permission_grants
  ADD CONSTRAINT role_permission_grants_permission_code_check
  CHECK (permission_code = ANY (ARRAY[
    'patient.read','patient.create','encounter.read','encounter.create','encounter.update','bed.read','bed.assign',
    'patient.identity.match','patient.identity.adjudicate',
    'patient.care_team.read','patient.care_team.assign','patient.care_team.approve','patient.care_team.end','patient.care_team.initial_intake',
    'capture.import.create','capture.import.read','capture.import.review',
    'capture.media.create','capture.media.read','capture.media.review','capture.media.delete','capture.media.reconcile','capture.media.retention',
    'workflow.definition.read','workflow.instance.start','workflow.instance.read','workflow.task.read','workflow.task.claim',
    'workflow.task.update','workflow.task.escalate','workflow.stage.advance','workflow.handoff.create','workflow.handoff.read',
    'workflow.handoff.respond','workflow.handoff.cancel','workflow.sla.process',
    'organization.profile.read','organization.profile.create','organization.profile.revise','organization.profile.approve',
    'organization.profile.activate','organization.commissioning.read',
    'organization.services.read','organization.services.create','organization.services.approve','organization.services.activate',
    'workforce.self.read','workforce.assignment.read','workforce.assignment.create','workforce.assignment.approve','workforce.assignment.suspend',
    'workforce.lifecycle.read','workforce.lifecycle.review','workforce.lifecycle.reinstate',
    'piset.read','piset.aggregate.import','piset.alert.review',
    'operations.maintenance.asset.read','operations.maintenance.asset.create','operations.maintenance.request.read',
    'operations.maintenance.request.create','operations.maintenance.request.verify',
    'operations.supply.catalog.read','operations.supply.catalog.create',
    'operations.supply.requisition.read','operations.supply.requisition.create','operations.supply.requisition.decide',
    'integration.partner.sandbox.read','integration.partner.sandbox.manage',
    'integration.partner.sandbox.capacity.manage','integration.partner.sandbox.process'
  ]::text[]));

ALTER TABLE identity.command_idempotency
  DROP CONSTRAINT IF EXISTS command_idempotency_command_type_check;
ALTER TABLE identity.command_idempotency
  ADD CONSTRAINT command_idempotency_command_type_check
  CHECK (command_type = ANY (ARRAY[
    'patient.create','encounter.create','encounter.update','bed.assign',
    'patient.identity.match','patient.identity.adjudicate',
    'capture.import.create','capture.import.review',
    'capture.media.create','capture.media.review','capture.media.delete','capture.media.retention',
    'workflow.instance.start','workflow.task.claim','workflow.task.update','workflow.task.escalate',
    'workflow.stage.advance','workflow.handoff.create','workflow.handoff.respond','workflow.handoff.cancel',
    'organization.services.create','organization.services.approve','organization.services.activate',
    'workforce.assignment.create','workforce.assignment.approve','workforce.assignment.suspend',
    'patient.care_team.assign','patient.care_team.approve','patient.care_team.end',
    'operations.maintenance.asset.create','operations.maintenance.request.create','operations.maintenance.request.verify',
    'operations.supply.catalog.create','operations.supply.requisition.create','operations.supply.requisition.decide'
  ]::text[]));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type = ANY (ARRAY[
    'patient','encounter','authorization','bed','bed_assignment','capture_import','capture_media_object',
    'identity_match_case','workflow_definition','workflow_instance','workflow_task','workflow_stage_transition',
    'workflow_safety_evaluation','workflow_task_evidence','workflow_handoff','workflow_task_sla_event',
    'institution_profile','commissioning_preflight','piset_import_batch','piset_alert','piset_operational_capacity',
    'maintenance_asset','maintenance_request','supply_catalog_item','supply_requisition',
    'hospital_service','workforce_assignment','workforce_lifecycle_profile','workforce_access_block','workforce_identity_link',
    'patient_care_team_assignment',
    'partner_connector','partner_connector_target','partner_poll_job','partner_shadow_observation','partner_worker_capacity_policy'
  ]::text[]));
