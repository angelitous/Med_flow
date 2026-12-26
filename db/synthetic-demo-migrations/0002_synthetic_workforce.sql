CREATE TABLE synthetic_demo.workforce_shifts (
  shift_code text PRIMARY KEY CHECK (shift_code ~ '^[A-Z][A-Z0-9_]{1,15}$'),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 2 AND 80),
  starts_at time NOT NULL,
  ends_at time NOT NULL,
  ends_next_day boolean NOT NULL,
  model_version text NOT NULL CHECK (model_version = 'medflow.synthetic-workforce-shifts.v1'),
  CHECK (
    (ends_next_day = false AND ends_at > starts_at)
    OR (ends_next_day = true AND ends_at < starts_at)
  )
);

INSERT INTO synthetic_demo.workforce_shifts
  (shift_code,label,starts_at,ends_at,ends_next_day,model_version)
VALUES
  ('DAY','Matutino','07:00','15:00',false,'medflow.synthetic-workforce-shifts.v1'),
  ('EVENING','Vespertino','14:00','22:00',false,'medflow.synthetic-workforce-shifts.v1'),
  ('NIGHT','Nocturno','21:00','07:00',true,'medflow.synthetic-workforce-shifts.v1')
ON CONFLICT (shift_code) DO NOTHING;

CREATE TABLE synthetic_demo.workforce_members (
  member_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospital_id text NOT NULL REFERENCES synthetic_demo.hospitals(hospital_id),
  staff_reference text NOT NULL UNIQUE CHECK (staff_reference ~ '^SYN-WF-[A-Z0-9-]{3,72}$'),
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 3 AND 160),
  workforce_role_code text NOT NULL CHECK (workforce_role_code IN ('attending_physician','nurse')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  classification text NOT NULL DEFAULT 'SYNTHETIC_ONLY' CHECK (classification = 'SYNTHETIC_ONLY'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (hospital_id,member_id,workforce_role_code)
);

CREATE INDEX synthetic_workforce_members_facility_role
  ON synthetic_demo.workforce_members(hospital_id,workforce_role_code,status);

CREATE TABLE synthetic_demo.workforce_planning_targets (
  hospital_id text NOT NULL,
  service_id text NOT NULL,
  shift_code text NOT NULL REFERENCES synthetic_demo.workforce_shifts(shift_code),
  workforce_role_code text NOT NULL CHECK (workforce_role_code IN ('attending_physician','nurse')),
  planned_positions integer NOT NULL CHECK (planned_positions BETWEEN 0 AND 100),
  target_basis text NOT NULL CHECK (target_basis = 'SYNTHETIC_DEMO_SCENARIO_PARAMETER'),
  model_version text NOT NULL CHECK (model_version = 'medflow.synthetic-workforce-coverage.v1'),
  classification text NOT NULL DEFAULT 'SYNTHETIC_ONLY' CHECK (classification = 'SYNTHETIC_ONLY'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (hospital_id,service_id,shift_code,workforce_role_code),
  FOREIGN KEY (hospital_id,service_id)
    REFERENCES synthetic_demo.services(hospital_id,service_id)
);

CREATE TABLE synthetic_demo.workforce_assignments (
  assignment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospital_id text NOT NULL,
  service_id text NOT NULL,
  member_id uuid NOT NULL,
  workforce_role_code text NOT NULL CHECK (workforce_role_code IN ('attending_physician','nurse')),
  shift_date date NOT NULL,
  shift_code text NOT NULL REFERENCES synthetic_demo.workforce_shifts(shift_code),
  status text NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned','absent','released')),
  created_by_role text NOT NULL CHECK (created_by_role IN ('director','doctor','nurse','admissions','medical_records','quality','it_admin','pharmacy','social_work','specialist')),
  updated_by_role text CHECK (updated_by_role IS NULL OR updated_by_role IN ('director','doctor','nurse','admissions','medical_records','quality','it_admin','pharmacy','social_work','specialist')),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (hospital_id,member_id,workforce_role_code)
    REFERENCES synthetic_demo.workforce_members(hospital_id,member_id,workforce_role_code),
  FOREIGN KEY (hospital_id,service_id,shift_code,workforce_role_code)
    REFERENCES synthetic_demo.workforce_planning_targets(hospital_id,service_id,shift_code,workforce_role_code)
);

CREATE UNIQUE INDEX synthetic_workforce_member_slot_unique
  ON synthetic_demo.workforce_assignments(member_id,shift_date,shift_code)
  WHERE status IN ('assigned','absent');

CREATE INDEX synthetic_workforce_assignments_schedule
  ON synthetic_demo.workforce_assignments(hospital_id,service_id,shift_date,shift_code,status);

CREATE TABLE synthetic_demo.workforce_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES synthetic_demo.workforce_assignments(assignment_id),
  member_id uuid NOT NULL REFERENCES synthetic_demo.workforce_members(member_id),
  event_version integer NOT NULL CHECK (event_version >= 1),
  event_type text NOT NULL CHECK (event_type IN (
    'assignment.seeded','assignment.created','assignment.reassigned',
    'assignment.absence_recorded','assignment.released'
  )),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  classification text NOT NULL DEFAULT 'SYNTHETIC_ONLY' CHECK (classification = 'SYNTHETIC_ONLY'),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (assignment_id,event_version)
);

CREATE INDEX synthetic_workforce_events_assignment
  ON synthetic_demo.workforce_events(assignment_id,event_version);

CREATE TRIGGER synthetic_workforce_events_append_only
  BEFORE UPDATE OR DELETE ON synthetic_demo.workforce_events
  FOR EACH ROW EXECUTE FUNCTION synthetic_demo.reject_immutable_mutation();

GRANT SELECT ON
  synthetic_demo.workforce_shifts,
  synthetic_demo.workforce_members,
  synthetic_demo.workforce_planning_targets,
  synthetic_demo.workforce_assignments,
  synthetic_demo.workforce_events
TO medflow_synthetic_demo_runtime;

GRANT INSERT ON
  synthetic_demo.workforce_assignments,
  synthetic_demo.workforce_events
TO medflow_synthetic_demo_runtime;

GRANT UPDATE (service_id,shift_date,shift_code,status,updated_by_role,record_version,updated_at)
  ON synthetic_demo.workforce_assignments
TO medflow_synthetic_demo_runtime;

REVOKE UPDATE,DELETE,TRUNCATE ON
  synthetic_demo.workforce_shifts,
  synthetic_demo.workforce_members,
  synthetic_demo.workforce_planning_targets,
  synthetic_demo.workforce_events
FROM medflow_synthetic_demo_runtime;
