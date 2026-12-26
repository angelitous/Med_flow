-- Tighten durable consumer isolation to tenant + facility + consumer scope.
-- Historical aggregate positions are assigned to the unique facility evidenced by their inbox rows.
DO $medflow$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM integration.inbox_messages
     GROUP BY consumer_id, tenant_id, aggregate_type, aggregate_id
    HAVING COUNT(DISTINCT facility_id) > 1
        OR (COUNT(*) FILTER (WHERE facility_id IS NULL) > 0
            AND COUNT(*) FILTER (WHERE facility_id IS NOT NULL) > 0)
  ) THEN
    RAISE EXCEPTION 'Cannot scope consumer aggregate positions: historical aggregate is present in multiple facility scopes';
  END IF;
END;
$medflow$;

ALTER TABLE integration.consumer_aggregate_positions
  ADD COLUMN facility_id uuid;

WITH aggregate_facility_scope AS (
  SELECT consumer_id, tenant_id, aggregate_type, aggregate_id,
         (array_agg(facility_id) FILTER (WHERE facility_id IS NOT NULL))[1] AS facility_id
    FROM integration.inbox_messages
   GROUP BY consumer_id, tenant_id, aggregate_type, aggregate_id
)
UPDATE integration.consumer_aggregate_positions position
   SET facility_id = scope.facility_id
  FROM aggregate_facility_scope scope
 WHERE position.consumer_id = scope.consumer_id
   AND position.tenant_id = scope.tenant_id
   AND position.aggregate_type = scope.aggregate_type
   AND position.aggregate_id = scope.aggregate_id;

ALTER TABLE integration.consumer_aggregate_positions
  ADD COLUMN facility_scope text
  GENERATED ALWAYS AS (COALESCE(facility_id::text, 'global')) STORED;

ALTER TABLE integration.consumer_aggregate_positions
  ADD CONSTRAINT consumer_aggregate_positions_facility_fk
  FOREIGN KEY (tenant_id, facility_id)
  REFERENCES organization.facilities(tenant_id, id);

ALTER TABLE integration.consumer_aggregate_positions
  DROP CONSTRAINT consumer_aggregate_positions_pkey;

ALTER TABLE integration.consumer_aggregate_positions
  ADD CONSTRAINT consumer_aggregate_positions_pkey
  PRIMARY KEY (consumer_id, tenant_id, facility_scope, aggregate_type, aggregate_id);

DROP POLICY IF EXISTS inbox_consumer_scope ON integration.inbox_messages;
CREATE POLICY inbox_consumer_scope
  ON integration.inbox_messages FOR ALL TO medflow_consumer
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND consumer_id = current_setting('medflow.consumer_id', true)
    AND (
      (facility_id IS NULL AND NULLIF(current_setting('medflow.facility_id', true), '') IS NULL)
      OR facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND consumer_id = current_setting('medflow.consumer_id', true)
    AND (
      (facility_id IS NULL AND NULLIF(current_setting('medflow.facility_id', true), '') IS NULL)
      OR facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    )
  );

DROP POLICY IF EXISTS consumer_position_scope ON integration.consumer_aggregate_positions;
CREATE POLICY consumer_position_scope
  ON integration.consumer_aggregate_positions FOR ALL TO medflow_consumer
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND consumer_id = current_setting('medflow.consumer_id', true)
    AND (
      (facility_id IS NULL AND NULLIF(current_setting('medflow.facility_id', true), '') IS NULL)
      OR facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND consumer_id = current_setting('medflow.consumer_id', true)
    AND (
      (facility_id IS NULL AND NULLIF(current_setting('medflow.facility_id', true), '') IS NULL)
      OR facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    )
  );

CREATE INDEX consumer_aggregate_positions_facility_idx
  ON integration.consumer_aggregate_positions (tenant_id, facility_id, consumer_id, aggregate_type, aggregate_id);
