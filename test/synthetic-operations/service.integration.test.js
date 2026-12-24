import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { createSyntheticOperationsService } from "../../src/synthetic-operations/service.js";

const runtimeUrl=process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL;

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

      const replay=await service.handle("POST","/api/synthetic-operations/journeys",body,"admissions");
      assert.equal(replay.status,200);
      assert.equal(replay.body.replayed,true);
      assert.equal(replay.body.data.encounter.id,created.body.data.encounter.id);

      const detail=await service.handle("GET","/api/synthetic-operations/journeys/"+created.body.data.encounter.id,undefined,"admissions");
      assert.equal(detail.body.data.encounter.status,"reviewed");
      assert.equal(detail.body.data.observations.length,2);
      assert.equal(detail.body.data.evolutions.length,1);
      assert.equal(detail.body.data.consultations.length,1);
      assert.equal(detail.body.data.reviews[0].clinical_attestation,false);
      journeys.push({created,hospital,service:targetService});
    }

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
    const initialBedProjection=await service.bedInventory();
    assert.equal(initialBedProjection.length,501);
    assert.equal(initialBedProjection.filter(item=>item.status==="occupied").length,3);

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
      const replay=await service.handle("POST","/api/synthetic-operations/journeys/"+id+"/discharge",dischargeBody,"admissions");
      assert.equal(replay.body.replayed,true);
    }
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
