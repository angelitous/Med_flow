import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { createSyntheticOperationsService } from "../../src/synthetic-operations/service.js";

const runtimeUrl=process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL;

function assertContiguousEventVersions(events) {
  const versions=events.map(event=>Number(event.event_version));
  assert.deepEqual(
    versions,
    Array.from({length:versions.length},(_,index)=>index+1),
    "encounter event versions must be contiguous, ordered and append-only"
  );
}

test("durable three-hospital lifecycle, transfer, idempotency and discharge", {
  skip:!runtimeUrl ? "requires MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL" : false
}, async()=>{
  const pool=new Pool({connectionString:runtimeUrl,max:8,application_name:"medflow-synthetic-journey-it"});
  const service=createSyntheticOperationsService({pool});
  const hospitals=await service.hospitals();
  assert.equal(hospitals.length,3);
  const journeys=[];
  try {
    for(const hospital of hospitals) {
      const targetService=hospital.services[0];
      assert.ok(targetService);
      const body={
        hospitalId:hospital.id,
        serviceId:targetService.id,
        triageAcuity:3,
        ageYears:42,
        sexAtRegistration:"UNSPECIFIED",
        observations:[
          {metricCode:"heart_rate",value:82,unitCode:"bpm"},
          {metricCode:"oxygen_saturation",value:97,unitCode:"%"}
        ],
        evolutionNote:"Evolución sintética de prueba. No representa una atención real.",
        consultationSpecialty:"MEDICINA_INTERNA",
        idempotencyKey:"journey-create-"+randomUUID()
      };
      const created=await service.handle("POST","/api/synthetic-operations/journeys",body,"admissions");
      assert.equal(created.status,201);
      assert.equal(created.body.environment,"SYNTHETIC_ONLY");
      assert.equal(created.body.data.classification,"SYNTHETIC_ONLY");
      assert.equal(created.body.data.encounter.status,"reviewed");
      assert.equal(created.body.data.review.clinicalAttestation,false);
      assert.equal(created.body.data.review.reviewType,"SIMULATED_DEMO_ROLE_REVIEW");
      assert.ok(created.body.data.events.length>=8);
      assert.equal(created.body.data.consultationTask.created,true);
      assert.equal(created.body.data.consultationTask.status,"open");
      assert.equal(created.body.data.consultationTask.recordVersion,1);

      const replay=await service.handle("POST","/api/synthetic-operations/journeys",body,"admissions");
      assert.equal(replay.status,200);
      assert.equal(replay.body.replayed,true);
      assert.equal(replay.body.data.encounter.id,created.body.data.encounter.id);
      assert.equal(replay.body.data.consultationTask.id,created.body.data.consultationTask.id);
      const consultationTask=await service.handle("GET","/api/synthetic-operations/tasks/"+created.body.data.consultationTask.id,undefined,"director");
      assert.equal(consultationTask.body.data.task.encounterId,created.body.data.encounter.id);
      assert.ok(consultationTask.body.data.task.taskKey.endsWith(created.body.data.encounter.id));
      assert.equal(consultationTask.body.data.task.category,"consultation");
      assert.equal(consultationTask.body.data.task.assignedRole,"specialist");
      assert.deepEqual(consultationTask.body.data.events.map(event=>event.event_type),["task.created"]);
      assert.equal(consultationTask.body.data.events[0].payload.sourceEvent,"consultation.requested");
      assert.equal(consultationTask.body.data.events[0].payload.specialtyCode,"MEDICINA_INTERNA");

      const detail=await service.handle("GET","/api/synthetic-operations/journeys/"+created.body.data.encounter.id,undefined,"admissions");
      assert.equal(detail.body.data.encounter.status,"reviewed");
      assert.equal(detail.body.data.observations.length,2);
      assert.equal(detail.body.data.evolutions.length,1);
      assert.equal(detail.body.data.consultations.length,1);
      assert.equal(detail.body.data.reviews[0].clinical_attestation,false);
      assertContiguousEventVersions(detail.body.data.events);
      journeys.push({created,hospital,service:targetService});
    }

    const taskBoardAfterIntake=await service.handle("GET","/api/synthetic-operations/tasks",undefined,"director");
    const firstTaskPage = await service.handle(
      "GET", "/api/synthetic-operations/tasks?limit=2", undefined, "pharmacy"
    );
    assert.equal(firstTaskPage.body.data.items.length, 2);
    assert.equal(firstTaskPage.body.data.pagination.hasMore, true);
    const pagedTaskKeys = [];
    let currentTaskPage = firstTaskPage;
    while (true) {
      pagedTaskKeys.push(...currentTaskPage.body.data.items.map(item => item.taskKey));
      if (!currentTaskPage.body.data.pagination.hasMore) break;
      currentTaskPage = await service.handle(
        "GET", "/api/synthetic-operations/tasks?limit=2&cursor=" +
          encodeURIComponent(currentTaskPage.body.data.pagination.nextCursor),
        undefined, "pharmacy"
      );
    }
    assert.equal(
      new Set(pagedTaskKeys).size,
      pagedTaskKeys.length,
      "priority-ordered task pagination must not repeat a task across pages"
    );
    assert.equal(
      pagedTaskKeys.length,
      taskBoardAfterIntake.body.data.tasks.length,
      "priority-ordered task pagination must eventually return every task"
    );
    const createdEncounterIds=new Set(journeys.map(item=>item.created.body.data.encounter.id));
    const consultationTasks=taskBoardAfterIntake.body.data.tasks.filter(task=>createdEncounterIds.has(task.encounterId)&&task.category==="consultation");
    assert.equal(consultationTasks.length,journeys.length);
    assert.ok(consultationTasks.every(task=>task.status==="open"&&task.assignedRole==="specialist"));

    const pisetProjection=await service.pisetProjection();
    assert.equal(pisetProjection.classification,"SYNTHETIC_ONLY");
    assert.equal(pisetProjection.sourceSchema,"synthetic_demo");
    assert.equal(pisetProjection.projectionVersion,"medflow.synthetic-operations.piset-capacity.v1");
    assert.equal(pisetProjection.geographyLevel,"facility");
    assert.equal(pisetProjection.reconciliation.bedStatusDiscrepancies,0);
    assert.equal(pisetProjection.hospitals.length,3);
    for(const item of pisetProjection.hospitals){
      assert.ok(item.sourceReferences);
      assert.ok(item.modelVersion);
      assert.equal(typeof item.inventoryBeds,"number");
      assert.equal(Object.hasOwn(item,"patient_reference"),false);
      assert.equal(Object.hasOwn(item,"encounter_id"),false);
    }

    const initialPatientProjection=await service.patientCensus();
    assert.equal(initialPatientProjection.length,3);
    assert.ok(!("opened_at_cursor" in initialPatientProjection[0]));

    const firstPatientPage = await service.handle(
      "GET", "/api/synthetic-operations/patients?limit=2", undefined, "doctor"
    );
    assert.equal(firstPatientPage.body.data.items.length, 2);
    assert.ok(!("opened_at_cursor" in firstPatientPage.body.data.items[0]));
    assert.equal(firstPatientPage.body.data.pagination.hasMore, true);
    const secondPatientPage = await service.handle(
      "GET", "/api/synthetic-operations/patients?limit=2&cursor=" +
        encodeURIComponent(firstPatientPage.body.data.pagination.nextCursor),
      undefined, "doctor"
    );
    assert.equal(secondPatientPage.body.data.items.length, 1);
    assert.equal(secondPatientPage.body.data.pagination.hasMore, false);
    assert.equal(
      new Set([
        ...firstPatientPage.body.data.items.map(item => item.encounter_id),
        ...secondPatientPage.body.data.items.map(item => item.encounter_id)
      ]).size,
      3,
      "keyset pagination must not repeat an active encounter across pages"
    );

    const initialBedProjection=await service.bedInventory();
    assert.equal(initialBedProjection.length,501);
    assert.ok(!("provider_code" in initialBedProjection[0]));
    const firstBedPage = await service.handle(
      "GET", "/api/synthetic-operations/beds?limit=100", undefined, "nurse"
    );
    assert.equal(firstBedPage.body.data.items.length, 100);
    assert.ok(!("provider_code" in firstBedPage.body.data.items[0]));
    assert.equal(firstBedPage.body.data.pagination.hasMore, true);
    const pagedBedIds = [];
    let currentBedPage = firstBedPage;
    while (true) {
      pagedBedIds.push(...currentBedPage.body.data.items.map(item => item.bed_id));
      if (!currentBedPage.body.data.pagination.hasMore) break;
      currentBedPage = await service.handle(
        "GET", "/api/synthetic-operations/beds?limit=100&cursor=" +
          encodeURIComponent(currentBedPage.body.data.pagination.nextCursor),
        undefined, "nurse"
      );
    }
    assert.equal(
      new Set(pagedBedIds).size,
      pagedBedIds.length,
      "keyset pagination must not repeat a bed across pages"
    );
    assert.equal(
      pagedBedIds.length,
      initialBedProjection.length,
      "bed pagination must eventually return the full inventory"
    );
    assert.equal(initialBedProjection.filter(item=>item.status==="occupied").length,3);

    const campusProjection=await service.campusProjection();
    assert.equal(campusProjection.environment,"SYNTHETIC_ONLY");
    assert.equal(campusProjection.persistence,"postgresql-dedicated-synthetic-schema");
    assert.equal(campusProjection.sourceSchema,"synthetic_demo");
    assert.equal(campusProjection.projectionVersion,"medflow.synthetic-campus-operational-projection.v1");
    assert.equal(campusProjection.hospitals.length,3);
    assert.equal(campusProjection.patients.length,3);
    assert.equal(campusProjection.beds.length,501);
    assert.equal(campusProjection.beds.filter(item=>item.status==="occupied").length,3);
    assert.equal(campusProjection.runtime.patientStatuses.admitted,3);
    assert.ok(campusProjection.tasks.some(task=>journeys.some(item=>task.encounterId===item.created.body.data.encounter.id)));
    assert.ok(campusProjection.events.some(event=>event.type==="encounter.registered"));
    assert.ok(campusProjection.events.every(event=>event.source.startsWith("PostgreSQL synthetic_demo.")));

    const source=journeys[0];
    const destination=journeys[1];
    const encounterId=source.created.body.data.encounter.id;
    const transferBody={
      destinationHospitalId:destination.hospital.id,
      destinationServiceId:destination.service.id,
      idempotencyKey:"journey-transfer-"+randomUUID()
    };
    const transfer=await service.handle("POST","/api/synthetic-operations/journeys/"+encounterId+"/transfer",transferBody,"admissions");
    assert.equal(transfer.status,201);
    assert.notEqual(transfer.body.data.sourceHospitalId,transfer.body.data.destinationHospitalId);
    const transferReplay=await service.handle("POST","/api/synthetic-operations/journeys/"+encounterId+"/transfer",transferBody,"admissions");
    assert.equal(transferReplay.body.replayed,true);
    const afterTransfer=await service.handle("GET","/api/synthetic-operations/journeys/"+encounterId,undefined,"admissions");
    assert.equal(afterTransfer.body.data.encounter.hospital_id,destination.hospital.id);
    assertContiguousEventVersions(afterTransfer.body.data.events);
    const transferOverview=await service.overview();
    assert.equal(transferOverview.totals.transfers,1,"one transfer row must be counted once, not once per hospital endpoint");
    assert.equal(transferOverview.reconciliation.bedStatusDiscrepancies,0);
    assert.equal(transferOverview.reconciliation.occupiedBeds,3);
    assert.equal(transferOverview.reconciliation.activeBedAssignments,3);

    for(const item of journeys) {
      const id=item.created.body.data.encounter.id;
      const dischargeBody={
        idempotencyKey:"journey-discharge-"+randomUUID(),
        dischargeSummary:"Egreso de prueba sintética sin recomendación terapéutica."
      };
      const discharge=await service.handle("POST","/api/synthetic-operations/journeys/"+id+"/discharge",dischargeBody,"admissions");
      assert.equal(discharge.status,201);
      assert.equal(discharge.body.data.status,"discharged");
      const dischargedDetail=await service.handle("GET","/api/synthetic-operations/journeys/"+id,undefined,"admissions");
      assertContiguousEventVersions(dischargedDetail.body.data.events);
      assert.equal(discharge.body.data.followUpTask.created,true);
      assert.equal(discharge.body.data.followUpTask.status,"open");
      assert.equal(discharge.body.data.followUpTask.recordVersion,1);
      assert.ok(discharge.body.data.followUpTask.id);
      const replay=await service.handle("POST","/api/synthetic-operations/journeys/"+id+"/discharge",dischargeBody,"admissions");
      assert.equal(replay.body.replayed,true);
      assert.equal(replay.body.data.followUpTask.id,discharge.body.data.followUpTask.id);
      const followUp=await service.handle("GET","/api/synthetic-operations/tasks/"+discharge.body.data.followUpTask.id,undefined,"director");
      assert.equal(followUp.body.data.task.encounterId,id);
      assert.equal(followUp.body.data.task.category,"quality");
      assert.deepEqual(followUp.body.data.events.map(event=>event.event_type),["task.created"]);
      assert.equal(followUp.body.data.events[0].payload.sourceEvent,"encounter.discharged");
      assert.equal(followUp.body.data.events[0].payload.sourceEncounterId,id);
    }
    const taskBoard=await service.handle("GET","/api/synthetic-operations/tasks",undefined,"director");
    const dischargedEncounterIds=new Set(journeys.map(item=>item.created.body.data.encounter.id));
    const dischargeTasks=taskBoard.body.data.tasks.filter(task=>dischargedEncounterIds.has(task.encounterId)&&task.category==="quality");
    assert.equal(dischargeTasks.length,journeys.length);
    assert.ok(dischargeTasks.every(task=>task.category==="quality"&&task.status==="open"&&task.assignedRole==="quality"));

    const overview=await service.overview();
    assert.equal(overview.totals.hospitals,3);
    assert.equal(overview.totals.referenceBeds,501);
    assert.equal(overview.totals.inventoryBeds,501);
    assert.equal(overview.totals.activeEncounters,0);
    assert.equal(overview.totals.occupiedBeds,0);
    assert.equal(overview.totals.transfers,1);
    assert.equal(overview.provenance.projectionVersion,"synthetic-operations-overview.v1");
    assert.equal(overview.provenance.schema,"synthetic_demo");
    assert.equal(overview.reconciliation.bedStatusDiscrepancies,0);
    assert.equal(overview.reconciliation.occupiedBeds,0);
    assert.equal(overview.reconciliation.activeBedAssignments,0);
    assert.equal((await service.patientCensus()).length,0);
    const finalBeds=await service.bedInventory();
    assert.equal(finalBeds.length,501);
    assert.equal(finalBeds.filter(item=>item.status==="occupied").length,0);
  } finally {
    await pool.end();
  }
});

test("concurrent synthetic admissions cannot allocate the same bed", {
  skip:!runtimeUrl ? "requires MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL" : false
}, async()=>{
  const pool=new Pool({connectionString:runtimeUrl,max:8,application_name:"medflow-synthetic-concurrency-api-it"});
  const service=createSyntheticOperationsService({pool});
  try {
    const hospital=(await service.hospitals()).find(item=>item.id==="qro-seseq-hospital-general");
    const targetService=hospital.services.find(item=>item.code!=="ICU")||hospital.services[0];
    const bed=await pool.query(
      "SELECT bed_id FROM synthetic_demo.beds WHERE hospital_id=$1 AND service_id=$2 AND status='available' ORDER BY bed_code LIMIT 1",
      [hospital.id,targetService.id]
    );
    assert.equal(bed.rowCount,1);
    const buildBody=()=>({
      hospitalId:hospital.id,
      serviceId:targetService.id,
      triageAcuity:4,
      requestedBedId:bed.rows[0].bed_id,
      evolutionNote:"Escenario sintético de concurrencia.",
      idempotencyKey:"concurrent-admission-"+randomUUID()
    });
    const outcomes=await Promise.allSettled([
      service.handle("POST","/api/synthetic-operations/journeys",buildBody(),"admissions"),
      service.handle("POST","/api/synthetic-operations/journeys",buildBody(),"admissions")
    ]);
    const success=outcomes.filter(item=>item.status==="fulfilled"&&item.value.status===201);
    const conflicts=outcomes.filter(item=>item.status==="rejected"&&item.reason.status===409);
    assert.equal(success.length,1);
    assert.equal(conflicts.length,1);
    const encounterId=success[0].value.body.data.encounter.id;
    await service.handle("POST","/api/synthetic-operations/journeys/"+encounterId+"/discharge",{
      idempotencyKey:"concurrent-cleanup-"+randomUUID(),
      dischargeSummary:"Liberación de cama tras prueba de concurrencia."
    },"admissions");
    const active=await pool.query(
      "SELECT count(*)::int AS total FROM synthetic_demo.bed_assignments WHERE hospital_id=$1 AND bed_id=$2 AND released_at IS NULL",
      [hospital.id,bed.rows[0].bed_id]
    );
    assert.equal(active.rows[0].total,0);
  } finally {
    await pool.end();
  }
});


test("synthetic Workforce projection, assignment lifecycle, idempotency and absence are persisted", {
  skip:!runtimeUrl ? "requires MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL" : false
}, async()=>{
  const pool=new Pool({connectionString:runtimeUrl,max:8,application_name:"medflow-synthetic-workforce-it"});
  const service=createSyntheticOperationsService({pool});
  try {
    const dateResult=await pool.query("SELECT CURRENT_DATE::text AS shift_date");
    const shiftDate=dateResult.rows[0].shift_date;
    const privilegeCheck=await pool.query(
      "SELECT has_table_privilege(current_user,'synthetic_demo.workforce_members','UPDATE') AS can_update_members," +
      "has_table_privilege(current_user,'synthetic_demo.workforce_planning_targets','UPDATE') AS can_update_targets," +
      "has_table_privilege(current_user,'synthetic_demo.workforce_events','UPDATE') AS can_update_events"
    );
    assert.equal(privilegeCheck.rows[0].can_update_members,false);
    assert.equal(privilegeCheck.rows[0].can_update_targets,false);
    assert.equal(privilegeCheck.rows[0].can_update_events,false);
    const projection=await service.workforceProjection();
    assert.equal(projection.classification,"SYNTHETIC_ONLY");
    assert.equal(projection.sourceSchema,"synthetic_demo");
    assert.equal(projection.projectionVersion,"medflow.synthetic-workforce.coverage.v1");
    assert.equal(projection.period.shiftDate,shiftDate);
    assert.equal(projection.geography.facilityCount,3);
    assert.ok(projection.totals.registeredStaffCount>0);
    assert.ok(projection.totals.plannedPositions>projection.totals.assignedPositions);
    assert.equal(projection.provenance.targetBasis,"SYNTHETIC_DEMO_SCENARIO_PARAMETER");
    assert.equal(projection.hospitals.some(h=>h.services.some(s=>s.serviceCode==="IM")),true);

    const hospital=projection.hospitals.find(h=>h.providerCode==="SESEQ");
    const serviceRow=hospital.services.find(s=>s.serviceCode==="IM");
    const day=serviceRow.shifts.find(s=>s.shiftCode==="DAY");
    const nurse=day.roles.find(r=>r.roleCode==="nurse");
    assert.equal(nurse.plannedPositions,2);
    assert.equal(nurse.assignedPositions,1);
    assert.equal(nurse.unfilledPositions,1);

    const memberReference="SYN-WF-SESEQ-IM-RESERVE-RN-01";
    const createBody={
      memberReference,
      serviceId:serviceRow.serviceId,
      shiftDate,
      shiftCode:"DAY",
      idempotencyKey:"wf-assign-"+randomUUID()
    };
    const created=await service.handle("POST","/api/synthetic-operations/workforce/assignments",createBody,"director");
    assert.equal(created.status,201);
    assert.equal(created.body.environment,"SYNTHETIC_ONLY");
    assert.equal(created.body.data.assignment.status,"assigned");
    assert.equal(created.body.data.assignment.memberReference,memberReference);

    const replay=await service.handle("POST","/api/synthetic-operations/workforce/assignments",createBody,"director");
    assert.equal(replay.status,200);
    assert.equal(replay.body.replayed,true);
    assert.equal(replay.body.data.assignment.id,created.body.data.assignment.id);

    await assert.rejects(
      service.handle("POST","/api/synthetic-operations/workforce/assignments",{
        ...createBody,shiftCode:"EVENING"
      },"director"),
      error=>error.code==="IDEMPOTENCY_KEY_REUSED"&&error.status===409
    );

    await assert.rejects(
      service.handle("POST","/api/synthetic-operations/workforce/assignments",{
        memberReference,serviceId:serviceRow.serviceId,shiftDate,shiftCode:"EVENING",
        idempotencyKey:"wf-overlap-"+randomUUID()
      },"director"),
      error=>error.code==="WORKFORCE_SHIFT_OVERLAP"&&error.status===409
    );

    const reassigned=await service.handle("POST",
      "/api/synthetic-operations/workforce/assignments/"+created.body.data.assignment.id+"/reassign",
      {serviceId:serviceRow.serviceId,shiftDate,shiftCode:"EVENING",idempotencyKey:"wf-reassign-"+randomUUID()},
      "it_admin"
    );
    assert.equal(reassigned.status,200);
    assert.equal(reassigned.body.data.assignment.shiftCode,"EVENING");
    assert.equal(reassigned.body.data.assignment.recordVersion,2);

    const releaseBody={idempotencyKey:"wf-release-"+randomUUID()};
    const released=await service.handle("POST",
      "/api/synthetic-operations/workforce/assignments/"+created.body.data.assignment.id+"/release",
      releaseBody,"director"
    );
    assert.equal(released.status,200);
    assert.equal(released.body.data.assignment.status,"released");
    const releaseReplay=await service.handle("POST",
      "/api/synthetic-operations/workforce/assignments/"+created.body.data.assignment.id+"/release",
      releaseBody,"director"
    );
    assert.equal(releaseReplay.body.replayed,true);

    const eventLog=await pool.query(
      "SELECT event_type,event_version FROM synthetic_demo.workforce_events WHERE assignment_id=$1 ORDER BY event_version",
      [created.body.data.assignment.id]
    );
    assert.deepEqual(eventLog.rows.map(row=>row.event_type),[
      "assignment.created","assignment.reassigned","assignment.released"
    ]);
    assert.deepEqual(eventLog.rows.map(row=>row.event_version),[1,2,3]);

    const absenceAssignment=await pool.query(
      "SELECT a.assignment_id FROM synthetic_demo.workforce_assignments a " +
      "JOIN synthetic_demo.workforce_members m ON m.member_id=a.member_id " +
      "WHERE m.staff_reference='SYN-WF-SESEQ-IM-NIGHT-RN' AND a.shift_date=$1::date AND a.status='assigned'",
      [shiftDate]
    );
    assert.equal(absenceAssignment.rowCount,1);
    const absence=await service.handle("POST",
      "/api/synthetic-operations/workforce/assignments/"+absenceAssignment.rows[0].assignment_id+"/absence",
      {reasonCode:"unplanned_absence",idempotencyKey:"wf-absence-"+randomUUID()},
      "director"
    );
    assert.equal(absence.status,200);
    assert.equal(absence.body.data.assignment.status,"absent");
    const updatedProjection=await service.workforceProjection();
    const updatedHospital=updatedProjection.hospitals.find(h=>h.providerCode==="SESEQ");
    const updatedInternalMedicine=updatedHospital.services.find(s=>s.serviceCode==="IM");
    const nightNurse=updatedInternalMedicine.shifts.find(s=>s.shiftCode==="NIGHT").roles.find(r=>r.roleCode==="nurse");
    assert.equal(nightNurse.assignedPositions,0);
    assert.equal(nightNurse.absentPositions,1);
    assert.equal(nightNurse.unfilledPositions,2);
  } finally {
    await pool.end();
  }
});

test("concurrent Workforce assignments for overlapping shifts serialize on the member roster row", {
  skip:!runtimeUrl ? "requires MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL" : false
}, async()=>{
  const pool=new Pool({connectionString:runtimeUrl,max:8,application_name:"medflow-synthetic-workforce-concurrency-it"});
  const service=createSyntheticOperationsService({pool});
  try {
    const dateResult=await pool.query("SELECT CURRENT_DATE::text AS shift_date");
    const shiftDate=dateResult.rows[0].shift_date;
    const hospital=(await service.hospitals()).find(h=>h.provider==="Servicios de Salud del Estado de Querétaro");
    const serviceRow=hospital.services.find(s=>s.code==="IM");
    const memberReference="SYN-WF-SESEQ-IM-RESERVE-RN-02";
    const requests=[
      service.handle("POST","/api/synthetic-operations/workforce/assignments",{
        memberReference,serviceId:serviceRow.id,shiftDate,shiftCode:"EVENING",
        idempotencyKey:"wf-race-evening-"+randomUUID()
      },"director"),
      service.handle("POST","/api/synthetic-operations/workforce/assignments",{
        memberReference,serviceId:serviceRow.id,shiftDate,shiftCode:"NIGHT",
        idempotencyKey:"wf-race-night-"+randomUUID()
      },"it_admin")
    ];
    const outcomes=await Promise.allSettled(requests);
    const successes=outcomes.filter(item=>item.status==="fulfilled"&&item.value.status===201);
    const conflicts=outcomes.filter(item=>item.status==="rejected"&&item.reason.code==="WORKFORCE_SHIFT_OVERLAP");
    assert.equal(successes.length,1);
    assert.equal(conflicts.length,1);
    const assignmentId=successes[0].value.body.data.assignment.id;
    await service.handle("POST","/api/synthetic-operations/workforce/assignments/"+assignmentId+"/release",{
      idempotencyKey:"wf-race-cleanup-"+randomUUID()
    },"director");
  } finally {
    await pool.end();
  }
});


test("synthetic task queue is persisted, role-scoped, idempotent and append-only", {
  skip:!runtimeUrl ? "requires MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL" : false
}, async()=>{
  const pool=new Pool({connectionString:runtimeUrl,max:6,application_name:"medflow-synthetic-task-workflow-it"});
  const service=createSyntheticOperationsService({pool});
  try {
    const board=await service.handle("GET","/api/synthetic-operations/tasks",undefined,"director");
    assert.equal(board.status,200);
    assert.equal(board.body.environment,"SYNTHETIC_ONLY");
    assert.equal(board.body.data.persistence,"postgresql-dedicated-synthetic-schema");
    assert.equal(board.body.data.clinicalCoreWriteback,false);
    assert.ok(board.body.data.counts.total>=9);
    assert.equal(board.body.data.tasks.length,board.body.data.counts.total);
    assert.ok(board.body.data.counts.open>=1);
    const initialCounts={...board.body.data.counts};

    const task=board.body.data.tasks.find(item=>item.status==="open"&&!item.encounterId)
      || board.body.data.tasks.find(item=>item.status==="open");
    assert.ok(task);
    assert.ok(task.recordVersion>=1);
    const path="/api/synthetic-operations/tasks/"+task.id;
    const wrongRole=task.assignedRole==="doctor"?"nurse":"doctor";
    await assert.rejects(
      service.handle("PATCH",path,{
        expectedVersion:task.recordVersion,
        status:"in_progress",
        reasonCode:"demo_user_action",
        idempotencyKey:"task-wrong-role-"+randomUUID()
      },wrongRole),
      error=>error.code==="TASK_NOT_ASSIGNED_TO_ROLE"&&error.status===403
    );

    const transitionBody={
      expectedVersion:task.recordVersion,
      status:"in_progress",
      reasonCode:"demo_user_action",
      idempotencyKey:"task-transition-"+randomUUID()
    };
    const transitioned=await service.handle("PATCH",path,transitionBody,task.assignedRole);
    assert.equal(transitioned.status,200);
    assert.equal(transitioned.body.environment,"SYNTHETIC_ONLY");
    assert.equal(transitioned.body.data.task.status,"in_progress");
    assert.equal(transitioned.body.data.task.recordVersion,task.recordVersion+1);
    assert.equal(transitioned.body.data.events.length,1);
    assert.equal(transitioned.body.data.events[0].eventType,"task.status_changed");

    const replay=await service.handle("PATCH",path,transitionBody,task.assignedRole);
    assert.equal(replay.status,200);
    assert.equal(replay.body.replayed,true);
    assert.equal(replay.body.data.task.status,"in_progress");

    await assert.rejects(
      service.handle("PATCH",path,{
        expectedVersion:task.recordVersion,
        status:"completed",
        reasonCode:"resolution",
        idempotencyKey:"task-stale-"+randomUUID()
      },task.assignedRole),
      error=>error.code==="STALE_TASK_VERSION"&&error.status===409
    );

    const detail=await service.handle("GET",path,undefined,"director");
    assert.equal(detail.body.data.task.recordVersion,task.recordVersion+1);
    assert.deepEqual(detail.body.data.events.map(item=>item.event_type),[
      "task.created","task.status_changed"
    ]);
    assert.deepEqual(detail.body.data.events.map(item=>item.event_version),[1,2]);

    const completed=await service.handle("PATCH",path,{
      expectedVersion:task.recordVersion+1,
      status:"completed",
      reasonCode:"resolution",
      idempotencyKey:"task-complete-"+randomUUID()
    },task.assignedRole);
    assert.equal(completed.status,200);
    assert.equal(completed.body.data.task.status,"completed");
    assert.equal(completed.body.data.task.recordVersion,task.recordVersion+2);

    const finalDetail=await service.handle("GET",path,undefined,"director");
    assert.equal(finalDetail.body.data.task.status,"completed");
    assert.deepEqual(finalDetail.body.data.events.map(item=>item.event_type),[
      "task.created","task.status_changed","task.status_changed"
    ]);
    assert.deepEqual(finalDetail.body.data.events.map(item=>item.event_version),[1,2,3]);

    await assert.rejects(
      service.handle("PATCH",path,{
        expectedVersion:task.recordVersion+2,
        status:"open",
        reasonCode:"demo_user_action",
        idempotencyKey:"task-reopen-terminal-"+randomUUID()
      },task.assignedRole),
      error=>error.code==="INVALID_TASK_TRANSITION"&&error.status===409
    );

    const privileges=await pool.query(
      "SELECT has_column_privilege(current_user,'synthetic_demo.tasks','status','UPDATE') AS can_update_status,"+
      "has_column_privilege(current_user,'synthetic_demo.tasks','title','UPDATE') AS can_update_title,"+
      "has_table_privilege(current_user,'synthetic_demo.task_events','UPDATE') AS can_update_events"
    );
    assert.equal(privileges.rows[0].can_update_status,true);
    assert.equal(privileges.rows[0].can_update_title,false);
    assert.equal(privileges.rows[0].can_update_events,false);

    const client=await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "UPDATE synthetic_demo.tasks SET status='blocked',record_version=record_version+1,updated_at=now() WHERE task_id=$1",
        [task.id]
      );
      await assert.rejects(
        client.query("COMMIT"),
        error=>String(error.message).includes("matching task.status_changed event")
      );
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }

    const updatedBoard=await service.handle("GET","/api/synthetic-operations/tasks",undefined,"director");
    assert.equal(updatedBoard.body.data.counts.completed,initialCounts.completed+1);
    assert.equal(updatedBoard.body.data.counts.open,initialCounts.open-1);
  } finally {
    await pool.end();
  }
});
