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

export async function seedSyntheticOperations(pool) {
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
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
    }
    const result=await client.query("SELECT (SELECT count(*)::int FROM synthetic_demo.hospitals) AS hospitals,(SELECT count(*)::int FROM synthetic_demo.beds) AS beds");
    const actual=result.rows[0];
    if(actual.hospitals!==QUERETARO_HOSPITAL_PROFILES.length||actual.beds!==expectedBeds) {
      throw new Error("Synthetic seed reconciliation failed: expected 3 hospitals / "+expectedBeds+" beds, found "+actual.hospitals+" / "+actual.beds);
    }
    await client.query("COMMIT");
    return {hospitalCount:actual.hospitals,bedCount:actual.beds,classification:"SYNTHETIC_ONLY"};
  } catch(error) {
    try{await client.query("ROLLBACK");}catch{}
    throw error;
  } finally {
    client.release();
  }
}
