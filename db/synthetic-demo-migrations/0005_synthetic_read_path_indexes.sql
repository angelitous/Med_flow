-- Read paths used by high-concurrency hospital worklists.
-- These indexes are isolated to synthetic_demo and do not touch clinical Core.
CREATE INDEX synthetic_encounter_active_census_page
  ON synthetic_demo.encounters (opened_at DESC, encounter_id DESC)
  INCLUDE (patient_id, hospital_id, service_id, status, triage_acuity, admitted_at)
  WHERE status NOT IN ('discharged', 'cancelled');

CREATE INDEX synthetic_bed_inventory_page
  ON synthetic_demo.beds (hospital_id, service_id, bed_code, bed_id)
  INCLUDE (status);

-- Match the priority/status ordering used by the task queue, including NULLS LAST.
CREATE INDEX synthetic_tasks_queue_page
  ON synthetic_demo.tasks (
    (CASE status
      WHEN 'open' THEN 1
      WHEN 'in_progress' THEN 2
      WHEN 'blocked' THEN 3
      WHEN 'completed' THEN 4
      ELSE 5
    END),
    (CASE priority
      WHEN 'critical' THEN 1
      WHEN 'high' THEN 2
      WHEN 'normal' THEN 3
      ELSE 4
    END),
    (due_at IS NULL),
    (COALESCE(due_at, 'infinity'::timestamptz)),
    created_at,
    task_key
  );
