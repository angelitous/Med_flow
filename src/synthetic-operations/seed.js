import { randomUUID } from "node:crypto";
import { QUERETARO_HOSPITAL_PROFILES, NETWORK_MODEL_VERSION } from "../synthetic-hospital/network-catalog.js";

function allocateBeds(profile) {
  const departments = profile.departmentModel || [];
  const fixed = departments.reduce((sum,item)=>sum+(item.fixedBeds||0),0);
  const remaining = Math.max(0,profile.capacity.censableBeds-fixed);
  const weighted = departments.filter(item=>Number(item.bedWeight)>0);
  const weightTotal = weighted.reduce((sum,item)=>sum+Number(item.bedWeight),0);
  const allocations = new Map(departments.map(item=>[item.id,item.fixedBeds||0]));
  if (remaining>0 && weightTotal>0) {
    const fractions=[]; let allocated=0;
    for(const item of weighted) {
      const exact=remaining*Number(item.bedWeight)/weightTotal;
      const base=Math.floor(exact);
      allocations.set(item.id,(allocations.get(item.id)||0)+base);
      allocated+=base; fractions.push({id:item.id,remainder:exact-base});
    }
    fractions.sort((a,b)=>b.remainder-a.remainder||a.id.localeCompare(b.id));
    for(let i=0;i<remaining-allocated;i++) {
      const id=fractions[i].id; allocations.set(id,allocations.get(id)+1);
    }
  } else if(remaining>0) {
    if(!departments[0]) throw new Error("Hospital profile has no service model");
    allocations.set(departments[0].id,(allocations.get(departments[0].id)||0)+remaining);
  }
  return allocations;
}


async function seedSyntheticWorkforce(client, profile) {
  const shifts = [
    { code: "DAY", label: "Matutino" },
    { code: "EVENING", label: "Vespertino" },
    { code: "NIGHT", label: "Nocturno" }
  ];
  const roles = [
    { code: "attending_physician", suffix: "MD", label: "médico", planned: 1 },
    { code: "nurse", suffix: "RN", label: "enfermería", planned: 2 }
  ];
  for (const department of profile.departmentModel || []) {
    const serviceId = profile.id + ":" + department.id;
    for (const shift of shifts) {
      for (const role of roles) {
        await client.query(
          "INSERT INTO synthetic_demo.workforce_planning_targets " +
          "(hospital_id,service_id,shift_code,workforce_role_code,planned_positions,target_basis,model_version) " +
          "VALUES ($1,$2,$3,$4,$5,'SYNTHETIC_DEMO_SCENARIO_PARAMETER','medflow.synthetic-workforce-coverage.v1') " +
          "ON CONFLICT (hospital_id,service_id,shift_code,workforce_role_code) DO NOTHING",
          [profile.id, serviceId, shift.code, role.code, role.planned]
        );
        const staffReference = "SYN-WF-" + profile.providerCode + "-" + department.id + "-" + shift.code + "-" + role.suffix;
        const displayName = "Personal sintético " + profile.providerCode + " · " + department.name + " · " + shift.label + " · " + role.label;
        await client.query(
          "INSERT INTO synthetic_demo.workforce_members " +
          "(hospital_id,staff_reference,display_name,workforce_role_code) " +
          "VALUES ($1,$2,$3,$4) ON CONFLICT (staff_reference) DO NOTHING",
          [profile.id, staffReference, displayName, role.code]
        );
        const member = await client.query(
          "SELECT member_id FROM synthetic_demo.workforce_members " +
          "WHERE hospital_id=$1 AND staff_reference=$2 AND workforce_role_code=$3 AND status='active'",
          [profile.id, staffReference, role.code]
        );
        if (member.rowCount !== 1) throw new Error("Synthetic workforce member seed reconciliation failed: " + staffReference);
        const assignment = await client.query(
          "INSERT INTO synthetic_demo.workforce_assignments " +
          "(hospital_id,service_id,member_id,workforce_role_code,shift_date,shift_code,status,created_by_role) " +
          "SELECT $1,$2,$3,$4,CURRENT_DATE,$5,'assigned','director' " +
          "WHERE NOT EXISTS (SELECT 1 FROM synthetic_demo.workforce_assignments " +
          "WHERE member_id=$3 AND shift_date=CURRENT_DATE AND shift_code=$5) " +
          "RETURNING assignment_id,member_id",
          [profile.id, serviceId, member.rows[0].member_id, role.code, shift.code]
        );
        if (assignment.rowCount === 1) {
          await client.query(
            "INSERT INTO synthetic_demo.workforce_events " +
            "(assignment_id,member_id,event_version,event_type,payload) " +
            "VALUES ($1,$2,1,'assignment.seeded',$3::jsonb)",
            [assignment.rows[0].assignment_id, assignment.rows[0].member_id, JSON.stringify({
              hospitalId: profile.id,
              serviceId,
              shiftCode: shift.code,
              workforceRoleCode: role.code,
              targetBasis: "SYNTHETIC_DEMO_SCENARIO_PARAMETER"
            })]
          );
        }
      }
    }
    for (let reserve = 1; reserve <= 2; reserve++) {
      const staffReference = "SYN-WF-" + profile.providerCode + "-" + department.id + "-RESERVE-RN-0" + reserve;
      await client.query(
        "INSERT INTO synthetic_demo.workforce_members " +
        "(hospital_id,staff_reference,display_name,workforce_role_code) " +
        "VALUES ($1,$2,$3,'nurse') ON CONFLICT (staff_reference) DO NOTHING",
        [profile.id, staffReference, "Reserva sintética " + profile.providerCode + " · " + department.name + " · " + reserve]
      );
    }
  }
}


async function seedSyntheticTasks(client, profile) {
  const service = (profile.departmentModel || []).find(item => item.id === "IM")
    || (profile.departmentModel || []).find(item => (item.fixedBeds || 0) === 0)
    || (profile.departmentModel || [])[0];
  if (!service) throw new Error("Synthetic task seed requires at least one service.");
  const serviceId = profile.id + ":" + service.id;
  const templates = [
    {
      key: "TASK-" + profile.providerCode + "-ADM-001",
      category: "admissions",
      title: "Completar verificación administrativa del encuentro sintético",
      reference: "SYN-ADM-" + profile.providerCode + "-001",
      assignedRole: "admissions",
      priority: "high",
      dueHours: 2
    },
    {
      key: "TASK-" + profile.providerCode + "-BED-001",
      category: "bed_management",
      title: "Confirmar disponibilidad operativa de cama sintética",
      reference: "SYN-BED-" + profile.providerCode + "-001",
      assignedRole: "nurse",
      priority: "normal",
      dueHours: 4
    },
    {
      key: "TASK-" + profile.providerCode + "-QLT-001",
      category: "quality",
      title: "Revisar consistencia del registro sintético",
      reference: "SYN-QLT-" + profile.providerCode + "-001",
      assignedRole: "quality",
      priority: "normal",
      dueHours: 8
    }
  ];
  for (const task of templates) {
    const inserted = await client.query(
      "INSERT INTO synthetic_demo.tasks " +
      "(task_id,task_key,hospital_id,service_id,category,title,related_reference,assigned_role,priority,status,due_at,created_by_role) " +
      "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'open',now()+($10::text || ' hours')::interval,'system') " +
      "ON CONFLICT (task_key) DO NOTHING RETURNING task_id",
      [randomUUID(),task.key,profile.id,serviceId,task.category,task.title,task.reference,task.assignedRole,task.priority,task.dueHours]
    );
    if (inserted.rowCount === 1) {
      await client.query(
        "INSERT INTO synthetic_demo.task_events " +
        "(event_id,task_id,event_version,event_type,actor_role,payload) " +
        "VALUES ($1,$2,1,'task.created','system',$3::jsonb)",
        [randomUUID(),inserted.rows[0].task_id,JSON.stringify({
          category: task.category,
          assignedRole: task.assignedRole,
          priority: task.priority,
          recordVersion: 1,
          classification: "SYNTHETIC_ONLY"
        })]
      );
    }
  }
}

export async function seedSyntheticOperations(pool) {
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('medflow.synthetic_demo.seed'))");
    await client.query("SET LOCAL ROLE medflow_synthetic_demo_owner");
    let expectedBeds=0;
    for(const profile of QUERETARO_HOSPITAL_PROFILES) {
      expectedBeds+=profile.capacity.censableBeds;
      await client.query(
        "INSERT INTO synthetic_demo.hospitals (hospital_id,name,short_name,provider,provider_code,municipality,hospital_type,capacity_reference_beds,source_references,model_version) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10) ON CONFLICT (hospital_id) DO NOTHING",
        [profile.id,profile.name,profile.shortName,profile.provider,profile.providerCode,profile.municipality,
          profile.hospitalType,profile.capacity.censableBeds,JSON.stringify(profile.sourceReferences||[]),NETWORK_MODEL_VERSION]
      );
      const allocation=allocateBeds(profile);
      for(const department of profile.departmentModel||[]) {
        const serviceId=profile.id+":"+department.id;
        await client.query(
          "INSERT INTO synthetic_demo.services (service_id,hospital_id,service_code,name,bed_weight) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (hospital_id,service_code) DO NOTHING",
          [serviceId,profile.id,department.id,department.name,Number(department.bedWeight||0)]
        );
        const count=allocation.get(department.id)||0;
        for(let number=1;number<=count;number++) {
          const bedCode=department.id+"-"+String(number).padStart(3,"0");
          await client.query(
            "INSERT INTO synthetic_demo.beds (bed_id,hospital_id,service_id,bed_code) VALUES ($1,$2,$3,$4) ON CONFLICT (hospital_id,bed_code) DO NOTHING",
            [randomUUID(),profile.id,serviceId,bedCode]
          );
        }
      }
      await seedSyntheticWorkforce(client, profile);
      await seedSyntheticTasks(client, profile);
    }
    const result=await client.query("SELECT (SELECT count(*)::int FROM synthetic_demo.hospitals) AS hospitals,(SELECT count(*)::int FROM synthetic_demo.beds) AS beds");
    const actual=result.rows[0];
    if(actual.hospitals!==QUERETARO_HOSPITAL_PROFILES.length||actual.beds!==expectedBeds) {
      throw new Error("Synthetic seed reconciliation failed: expected 3 hospitals / "+expectedBeds+" beds, found "+actual.hospitals+" / "+actual.beds);
    }
    const taskCounts = await client.query(
      "SELECT COUNT(*)::int AS total,COUNT(*) FILTER (WHERE status='open')::int AS open FROM synthetic_demo.tasks WHERE task_key LIKE 'TASK-%'"
    );
    if (taskCounts.rows[0].total !== QUERETARO_HOSPITAL_PROFILES.length * 3) {
      throw new Error("Synthetic task seed reconciliation failed: expected nine task templates, found " + taskCounts.rows[0].total);
    }
    const workforceCounts = await client.query(
      "SELECT (SELECT COUNT(*)::int FROM synthetic_demo.workforce_members) AS members," +
      "(SELECT COUNT(*)::int FROM synthetic_demo.workforce_assignments WHERE status='assigned' AND shift_date=CURRENT_DATE) AS assignments"
    );
    await client.query("COMMIT");
    return {
      hospitalCount: actual.hospitals,
      bedCount: actual.beds,
      workforceMemberCount: workforceCounts.rows[0].members,
      workforceAssignmentCount: workforceCounts.rows[0].assignments,
      taskCount: taskCounts.rows[0].total,
      openTaskCount: taskCounts.rows[0].open,
      classification: "SYNTHETIC_ONLY"
    };
  } catch(error) {
    try{await client.query("ROLLBACK");}catch{}
    throw error;
  } finally {
    client.release();
  }
}
