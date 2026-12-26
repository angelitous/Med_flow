CREATE TABLE synthetic_demo.tasks (
  task_id uuid PRIMARY KEY,
  task_key text NOT NULL UNIQUE CHECK (length(task_key) BETWEEN 8 AND 128),
  hospital_id text NOT NULL REFERENCES synthetic_demo.hospitals(hospital_id),
  service_id text,
  encounter_id uuid REFERENCES synthetic_demo.encounters(encounter_id),
  category text NOT NULL CHECK (category IN ('admissions','bed_management','quality','clinical_review','consultation','workforce','logistics')),
  title text NOT NULL CHECK (length(title) BETWEEN 4 AND 240),
  related_reference text NOT NULL CHECK (length(related_reference) BETWEEN 2 AND 128),
  assigned_role text NOT NULL CHECK (assigned_role IN ('director','doctor','nurse','admissions','medical_records','quality','pharmacy','it_admin','social_work','specialist')),
  priority text NOT NULL CHECK (priority IN ('critical','high','normal','low')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','blocked','completed','cancelled')),
  due_at timestamptz,
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  classification text NOT NULL DEFAULT 'SYNTHETIC_ONLY' CHECK (classification = 'SYNTHETIC_ONLY'),
  created_by_role text NOT NULL DEFAULT 'system',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (hospital_id,service_id) REFERENCES synthetic_demo.services(hospital_id,service_id)
);
CREATE INDEX synthetic_tasks_queue ON synthetic_demo.tasks(status,priority,due_at,created_at);
CREATE INDEX synthetic_tasks_facility ON synthetic_demo.tasks(hospital_id,status,created_at DESC);
CREATE INDEX synthetic_tasks_assignment ON synthetic_demo.tasks(assigned_role,status,created_at DESC);

CREATE TABLE synthetic_demo.task_events (
  event_id uuid PRIMARY KEY,
  task_id uuid NOT NULL REFERENCES synthetic_demo.tasks(task_id),
  event_version integer NOT NULL CHECK (event_version >= 1),
  event_type text NOT NULL CHECK (event_type IN ('task.created','task.status_changed','task.reassigned')),
  actor_role text NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'),
  classification text NOT NULL DEFAULT 'SYNTHETIC_ONLY' CHECK (classification='SYNTHETIC_ONLY'),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id,event_version)
);
CREATE INDEX synthetic_task_events_timeline ON synthetic_demo.task_events(task_id,event_version);

CREATE TRIGGER synthetic_task_events_append_only BEFORE UPDATE OR DELETE ON synthetic_demo.task_events
  FOR EACH ROW EXECUTE FUNCTION synthetic_demo.reject_immutable_mutation();

CREATE FUNCTION synthetic_demo.require_task_event_for_mutation() RETURNS trigger LANGUAGE plpgsql AS $task_check$
DECLARE
  event_exists boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT EXISTS (
      SELECT 1 FROM synthetic_demo.task_events
      WHERE task_id=NEW.task_id AND event_version=1 AND event_type='task.created'
        AND payload->>'recordVersion'='1'
    ) INTO event_exists;
    IF NOT event_exists THEN
      RAISE EXCEPTION 'Synthetic task creation requires its task.created event in the same transaction';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.record_version <> OLD.record_version + 1 THEN
    RAISE EXCEPTION 'Synthetic task record_version must advance exactly once';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    SELECT EXISTS (
      SELECT 1 FROM synthetic_demo.task_events
      WHERE task_id=NEW.task_id AND event_type='task.status_changed'
        AND payload->>'to'=NEW.status
        AND payload->>'recordVersion'=NEW.record_version::text
    ) INTO event_exists;
    IF NOT event_exists THEN
      RAISE EXCEPTION 'Synthetic task status changes require a matching task.status_changed event';
    END IF;
  END IF;

  IF NEW.assigned_role IS DISTINCT FROM OLD.assigned_role THEN
    SELECT EXISTS (
      SELECT 1 FROM synthetic_demo.task_events
      WHERE task_id=NEW.task_id AND event_type='task.reassigned'
        AND payload->>'toRole'=NEW.assigned_role
        AND payload->>'recordVersion'=NEW.record_version::text
    ) INTO event_exists;
    IF NOT event_exists THEN
      RAISE EXCEPTION 'Synthetic task reassignment requires a matching task.reassigned event';
    END IF;
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status
     AND NEW.assigned_role IS NOT DISTINCT FROM OLD.assigned_role THEN
    RAISE EXCEPTION 'Synthetic task updates must change status or assigned_role';
  END IF;
  RETURN NEW;
END;
$task_check$;

CREATE CONSTRAINT TRIGGER synthetic_task_mutation_requires_event
  AFTER INSERT OR UPDATE ON synthetic_demo.tasks
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION synthetic_demo.require_task_event_for_mutation();

GRANT SELECT ON synthetic_demo.tasks,synthetic_demo.task_events TO medflow_synthetic_demo_runtime;
GRANT INSERT ON synthetic_demo.tasks,synthetic_demo.task_events TO medflow_synthetic_demo_runtime;
GRANT UPDATE (status,assigned_role,record_version,updated_at)
  ON synthetic_demo.tasks TO medflow_synthetic_demo_runtime;
REVOKE DELETE,TRUNCATE ON synthetic_demo.tasks,synthetic_demo.task_events FROM medflow_synthetic_demo_runtime;
REVOKE UPDATE ON synthetic_demo.task_events FROM medflow_synthetic_demo_runtime;
