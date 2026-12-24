import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";

const runtimeUrl = process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL;
const adminUrl = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
const clinicalRuntimeUrl = process.env.MEDFLOW_DATABASE_URL;

test("isolated synthetic operations database has exactly three profiles and 501 seeded beds", {
  skip: !runtimeUrl ? "requires MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL" : false
}, async () => {
  const pool = new Pool({ connectionString: runtimeUrl, max: 3, application_name: "medflow-synthetic-demo-it" });
  try {
    const hospitals = await pool.query(
      "SELECT hospital_id,capacity_reference_beds,classification FROM synthetic_demo.hospitals ORDER BY hospital_id"
    );
    assert.equal(hospitals.rowCount,3);
    assert.equal(hospitals.rows.reduce((sum,row)=>sum+row.capacity_reference_beds,0),501);
    assert.ok(hospitals.rows.every(row=>row.classification==="SYNTHETIC_ONLY"));
    const beds = await pool.query(
      "SELECT hospital_id,count(*)::int AS total FROM synthetic_demo.beds GROUP BY hospital_id ORDER BY hospital_id"
    );
    assert.equal(beds.rowCount,3);
    assert.equal(beds.rows.reduce((sum,row)=>sum+row.total,0),501);
    const denied = await pool.query("SELECT count(*) FROM patient_administration.patients");
    assert.fail("Synthetic demo role unexpectedly read the institutional patient schema: "+denied.rows[0].count);
  } catch (error) {
    if (error.code !== "42501") throw error;
    assert.match(error.message,/permission denied|privilege/i);
  } finally {
    await pool.end();
  }
});

test("synthetic runtime role is least-privilege and cannot rewrite immutable evidence", {
  skip: !runtimeUrl ? "requires MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL" : false
}, async () => {
  const pool = new Pool({ connectionString: runtimeUrl, max: 1, application_name: "medflow-synthetic-demo-privilege-it" });
  try {
    const privileges = await pool.query(
      "SELECT current_user AS actor, " +
      "has_table_privilege(current_user,'synthetic_demo.encounter_events','SELECT') AS can_read_events, " +
      "has_table_privilege(current_user,'synthetic_demo.encounter_events','INSERT') AS can_insert_events, " +
      "has_table_privilege(current_user,'synthetic_demo.encounter_events','UPDATE') AS can_update_events, " +
      "has_table_privilege(current_user,'synthetic_demo.encounter_events','DELETE') AS can_delete_events, " +
      "has_schema_privilege(current_user,'patient_administration','USAGE') AS can_read_clinical_schema"
    );
    assert.equal(privileges.rows[0].can_read_events,true);
    assert.equal(privileges.rows[0].can_insert_events,true);
    assert.equal(privileges.rows[0].can_update_events,false);
    assert.equal(privileges.rows[0].can_delete_events,false);
    assert.equal(privileges.rows[0].can_read_clinical_schema,false);
  } finally {
    await pool.end();
  }
});

test("institutional Core runtime cannot read the isolated synthetic operations schema", {
  skip: !clinicalRuntimeUrl ? "requires MEDFLOW_DATABASE_URL" : false
}, async () => {
  const pool = new Pool({ connectionString: clinicalRuntimeUrl, max: 1, application_name: "medflow-clinical-synthetic-isolation-it" });
  try {
    const privilege = await pool.query(
      "SELECT has_schema_privilege(current_user,'synthetic_demo','USAGE') AS can_use_synthetic_schema"
    );
    assert.equal(privilege.rows[0].can_use_synthetic_schema,false);
    await assert.rejects(
      pool.query("SELECT count(*) FROM synthetic_demo.patients"),
      error => error.code === "42501"
    );
  } finally {
    await pool.end();
  }
});

test("database constraint rejects two concurrent active assignments to the same synthetic bed", {
  skip: !runtimeUrl || !adminUrl ? "requires disposable PostgreSQL runtime and admin URLs" : false
}, async () => {
  const runtime = new Pool({ connectionString: runtimeUrl, max: 4, application_name: "medflow-synthetic-concurrency-it" });
  const admin = new Pool({ connectionString: adminUrl, max: 2, application_name: "medflow-synthetic-concurrency-cleanup" });
  const patientIds=[randomUUID(),randomUUID()];
  const encounterIds=[randomUUID(),randomUUID()];
  const assignmentIds=[randomUUID(),randomUUID()];
  const hospitalId="qro-seseq-hospital-general";
  let bedId;
  try {
    const bed = await admin.query(
      "SELECT bed_id FROM synthetic_demo.beds WHERE hospital_id=$1 ORDER BY bed_code LIMIT 1",
      [hospitalId]
    );
    assert.equal(bed.rowCount,1);
    bedId=bed.rows[0].bed_id;
    for(let i=0;i<2;i++){
      await admin.query(
        "INSERT INTO synthetic_demo.patients(patient_id,patient_reference,age_years,sex_at_registration) VALUES($1,$2,40,'UNSPECIFIED')",
        [patientIds[i],"IT-"+patientIds[i]]
      );
      await admin.query(
        "INSERT INTO synthetic_demo.encounters(encounter_id,patient_id,hospital_id,status) VALUES($1,$2,$3,'admitted')",
        [encounterIds[i],patientIds[i],hospitalId]
      );
    }
    const attempt=async index=>{
      const client=await runtime.connect();
      try{
        await client.query("BEGIN");
        await client.query(
          "INSERT INTO synthetic_demo.bed_assignments(assignment_id,encounter_id,hospital_id,bed_id) VALUES($1,$2,$3,$4)",
          [assignmentIds[index],encounterIds[index],hospitalId,bedId]
        );
        await client.query("COMMIT");
        return "committed";
      }catch(error){
        try{await client.query("ROLLBACK");}catch{}
        if(error.code==="23505") return "unique-conflict";
        throw error;
      }finally{client.release();}
    };
    const outcomes=await Promise.all([attempt(0),attempt(1)]);
    assert.equal(outcomes.filter(value=>value==="committed").length,1);
    assert.equal(outcomes.filter(value=>value==="unique-conflict").length,1);
  } finally {
    await admin.query("DELETE FROM synthetic_demo.bed_assignments WHERE assignment_id=ANY($1::uuid[])",[assignmentIds]);
    await admin.query("DELETE FROM synthetic_demo.encounters WHERE encounter_id=ANY($1::uuid[])",[encounterIds]);
    await admin.query("DELETE FROM synthetic_demo.patients WHERE patient_id=ANY($1::uuid[])",[patientIds]);
    await runtime.end();
    await admin.end();
  }
});
