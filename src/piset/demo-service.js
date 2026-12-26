import { randomUUID } from "node:crypto";
import { assertAggregateImport, assertAlertReview, MINIMUM_AGGREGATE_CELL_SIZE } from "./contracts.js";
import { buildPisetOverview, buildPisetCandidateAlerts, normalizeObservation } from "./engine.js";

const geos = [
  ["QRO-DEMO-N", "Zona demostrativa norte", 42000],
  ["QRO-DEMO-C", "Zona demostrativa centro", 56000],
  ["QRO-DEMO-S", "Zona demostrativa sur", 38000],
  ["QRO-DEMO-E", "Zona demostrativa este", 31000]
];
const conditions = [
  ["I10", 2023, 0.075], ["I10", 2024, 0.078], ["I10", 2025, 0.081], ["I10", 2026, 0.090],
  ["E11", 2023, 0.052], ["E11", 2024, 0.055], ["E11", 2025, 0.057], ["E11", 2026, 0.064],
  ["N18", 2023, 0.007], ["N18", 2024, 0.008], ["N18", 2025, 0.009], ["N18", 2026, 0.012]
];
function makeObservations() {
  const rows=[];
  for (const [geo, label, population] of geos) {
    for (let year=2023; year<=2026; year++) {
      rows.push({geo_code:geo,geo_label:label,measure_code:"population",dimension_code:"none",dimension_value:"all",
        value:population,unit_code:"person",period_start:year+"-01-01",period_end:year+"-12-31",
        geography_level:"municipality",source_code:"DEMO_SYNTHETIC",dataset_code:"population"});
      for (const [icd, condYear, rate] of conditions) {
        if (condYear!==year) continue;
        const factor = 1 + geos.findIndex(g=>g[0]===geo)*0.07;
        rows.push({geo_code:geo,geo_label:label,measure_code:"incident_cases",dimension_code:"condition_code",dimension_value:icd,
          case_definition_ref:"demo-condition-"+icd+"-v1",denominator_source_code:"DEMO_SYNTHETIC",value:Math.round(population*rate*factor),unit_code:"case",
          period_start:year+"-01-01",period_end:year+"-12-31",geography_level:"municipality",
          source_code:"DEMO_SYNTHETIC",dataset_code:"disease_cases"});
      }
    }
    rows.push({geo_code:geo,geo_label:label,measure_code:"available_beds",dimension_code:"resource_type",dimension_value:"functional_beds",
      value:Math.round(population/10000),unit_code:"bed",period_start:"2026-01-01",period_end:"2026-12-31",
      geography_level:"municipality",source_code:"DEMO_SYNTHETIC",dataset_code:"capacity"});
    rows.push({geo_code:geo,geo_label:label,measure_code:"cost_mxn",dimension_code:"service_code",dimension_value:"all_services",
      value:Math.round(population*130),unit_code:"MXN",period_start:"2026-01-01",period_end:"2026-12-31",
      geography_level:"municipality",source_code:"DEMO_SYNTHETIC",dataset_code:"economic_cost"});
  }
  return rows;
}
function buildOperationalCapacityProjection(projection) {
  if (!projection) {
    return {source_code:"DEMO_SYNTHETIC",scope:"network",status:"not_connected",totals:null,
      hospitals:[],limitations:["No existe una proyección PostgreSQL conectada en este entorno."]};
  }
  if (projection.classification!=="SYNTHETIC_ONLY" ||
      projection.sourceCode!=="DEMO_SYNTHETIC" ||
      projection.sourceSchema!=="synthetic_demo" ||
      projection.projectionVersion!=="medflow.synthetic-operations.piset-capacity.v1" ||
      projection.geographyLevel!=="facility" ||
      !Array.isArray(projection.hospitals) || projection.hospitals.length!==3 ||
      !projection.period?.date || !projection.period?.snapshotAt) {
    const error=new Error("The PISET operational projection does not match the versioned synthetic-only contract.");
    error.status=422;error.code="INVALID_OPERATIONAL_PROJECTION";throw error;
  }
  const measures=["inventoryBeds","occupiedBeds","availableBeds","activeEncounters"];
  if (!projection.reconciliation || projection.reconciliation.bedStatusDiscrepancies!==0) {
    return {
      source_code:"DEMO_SYNTHETIC",scope:"three_hospital_network",status:"blocked_reconciliation",
      projection_version:projection.projectionVersion,source_schema:projection.sourceSchema,
      source_tables:projection.sourceTables,observed_at:projection.period.snapshotAt,
      period:{kind:projection.period.kind,start:projection.period.date,end:projection.period.date},
      geography:{level:projection.geographyLevel,count:projection.hospitals.length,code_system:"MEDFLOW_SYNTHETIC_HOSPITAL_ID"},
      totals:null,hospitals:[],denominator:null,
      privacy:{minimum_cell_size:MINIMUM_AGGREGATE_CELL_SIZE,method:"closed until census reconciliation",suppressed_measures:[],patient_level_fields_included:false},
      reconciliation:projection.reconciliation,
      limitations:["La proyección no se publica mientras el estado de camas y asignaciones activas no esté conciliado."]
    };
  }
  const suppressedMeasures=new Set(measures.filter(measure=>
    projection.hospitals.some(hospital=>Number(hospital[measure])>0&&Number(hospital[measure])<MINIMUM_AGGREGATE_CELL_SIZE)
  ));
  const totals={};
  for(const measure of measures) {
    totals[measure]=suppressedMeasures.has(measure)?null:
      projection.hospitals.reduce((sum,hospital)=>sum+Number(hospital[measure]||0),0);
  }
  return {
    source_code:"DEMO_SYNTHETIC",
    scope:"three_hospital_network",
    status:suppressedMeasures.size?"connected_live_aggregate_with_suppression":"connected_live_aggregate",
    projection_version:projection.projectionVersion,
    source_schema:projection.sourceSchema,
    source_tables:projection.sourceTables,
    observed_at:projection.period.snapshotAt,
    period:{kind:projection.period.kind,start:projection.period.date,end:projection.period.date},
    geography:{level:projection.geographyLevel,count:projection.hospitals.length,code_system:"MEDFLOW_SYNTHETIC_HOSPITAL_ID"},
    denominator:{
      measure:"inventoryBeds",
      value:totals.inventoryBeds,
      unit_code:"bed",
      semantics:"Camas del inventario operativo sintético. No es un denominador poblacional ni epidemiológico."
    },
    totals,
    hospitals:projection.hospitals.map(hospital=>({
      geography_code:hospital.geoCode,
      geography_label:hospital.geoLabel,
      provider:hospital.provider,
      municipality:hospital.municipality,
      source_version:hospital.modelVersion,
      source_references:hospital.sourceReferences,
      capacity_reference_beds:hospital.capacityReferenceBeds,
      measures:Object.fromEntries(measures.map(measure=>[
        measure,
        suppressedMeasures.has(measure)?null:Number(hospital[measure]||0)
      ])),
      suppressed_measures:[...suppressedMeasures]
    })),
    reconciliation:projection.reconciliation,
    privacy:{
      minimum_cell_size:MINIMUM_AGGREGATE_CELL_SIZE,
      method:"metric-wide complementary suppression across all facilities and network totals",
      suppressed_measures:[...suppressedMeasures],
      patient_level_fields_included:false
    },
    limitations:[
      "Only synthetic aggregate capacity and workflow counts are projected; no patient-level identifiers or encounter records leave synthetic_demo.",
      "Inventory beds are a capacity denominator, not a population denominator. No epidemiological rate is calculated from these operational counts.",
      "Reference capacity and model provenance are preserved separately from observed synthetic inventory.",
      "A suppressed metric is null at both facility and network level to prevent differencing."
    ]
  };
}

export function createPisetDemoService() {
  const observations=makeObservations();
  const alerts=[
    {id:"DEMO-PISET-001",alert_code:"EPI_DENOMINATOR_REVIEW",severity:"medium",status:"candidate",
      title:"Revisión de denominador territorial",summary:"Ejemplo sintético: validar correspondencia de cohorte y población.",
      geography_code:"QRO-DEMO-S",geography_label:"Zona demostrativa sur",as_of:"2026-12-31",
      evidence:{source:"DEMO_SYNTHETIC",count:42},limitations:["Datos sintéticos","No es una alerta epidemiológica real"],record_version:1},
    {id:"DEMO-PISET-002",alert_code:"SUPPLY_STOCK_REVIEW",severity:"low",status:"candidate",
      title:"Revisión de disponibilidad de insumo",summary:"Ejemplo sintético de señal de abastecimiento.",
      geography_code:"QRO-DEMO-C",geography_label:"Zona demostrativa centro",as_of:"2026-12-31",
      evidence:{source:"DEMO_SYNTHETIC",stock_days:4},limitations:["No representa inventario institucional"],record_version:1}
  ];
  const batches=[{id:"DEMO-BATCH-001",source_code:"DEMO_SYNTHETIC",dataset_code:"population",row_count:72,
    period_start:"2023-01-01",period_end:"2026-12-31",created_at:"2026-12-21T12:00:00.000Z",status:"synthetic"}];
  const reviews=[];
  return {
    overview({operationalProjection=null}={}){
      const operationalCapacity=buildOperationalCapacityProjection(operationalProjection);
      return {mode:"synthetic-demo",generated_at:new Date().toISOString(),overview:buildPisetOverview(observations),
      operational_capacity:operationalCapacity,
      resource_integrations:[
        {domain:"bed_capacity",state:operationalCapacity.status,source_code:"DEMO_SYNTHETIC",mode:"read_only_governed_aggregate_projection"},
        {domain:"workforce",state:"aggregate_import_only",source_code:"DEMO_SYNTHETIC",mode:"synthetic_FTE_import_only"},
        {domain:"pharmacy_inventory",state:"aggregate_import_only",source_code:"DEMO_SYNTHETIC",mode:"synthetic_stock_dispense_counts_only"},
        {domain:"diagnostics_equipment",state:"aggregate_import_only",source_code:"DEMO_SYNTHETIC",mode:"synthetic_equipment_counts_only"},
        {domain:"financial_ledger",state:"aggregate_import_only",source_code:"DEMO_SYNTHETIC",mode:"synthetic_aggregate_values_only"}
      ],
      alerts_summary:{candidate:alerts.filter(a=>a.status==="candidate").length,accepted:alerts.filter(a=>a.status==="accepted").length},
      sources:[...new Set(observations.map(x=>x.source_code))],batches};},
    alerts(){return alerts.map(a=>({...a}));},
    sources(){return {registered:["INEGI_EIC","INEGI_CSSSM","INEGI_ENIGH","INEGI_DEFUNCIONES","DGIS_SINBA","SINAVE_SUIVE","RHOVE","CLUES","CONAPO","INSTITUTION_AGGREGATE","DEMO_SYNTHETIC"],
      connected:[],batches};},
    import(command){
      const valid=assertAggregateImport(command,{allowSynthetic:true});
      const batch={id:randomUUID(),...valid,row_count:valid.rows.length,status:"accepted",created_at:new Date().toISOString()};
      const imported=valid.rows.map(row=>normalizeObservation(row,batch));
      observations.push(...imported);batches.unshift({...batch,rows:undefined});
      for(const candidate of buildPisetCandidateAlerts(observations)){
        if(!alerts.some(a=>a.alert_code===candidate.alert_code&&a.geography_code===candidate.geography_code&&a.as_of===candidate.as_of)){
          alerts.unshift({id:randomUUID(),...candidate,record_version:1});
        }
      }
      return {batch:{...batch,rows:undefined},observations_imported:imported.length,mode:"synthetic-demo"};
    },
    review(id,command){
      const valid=assertAlertReview(command);
      const alert=alerts.find(item=>item.id===id);
      if(!alert) {const error=new Error("PISET alert not found");error.status=404;error.code="ALERT_NOT_FOUND";throw error;}
      if(alert.record_version!==valid.expected_version){const error=new Error("Alert changed; refresh before retrying");error.status=409;error.code="ALERT_VERSION_CONFLICT";throw error;}
      const next=valid.decision==="accept_for_action"?"accepted":valid.decision==="false_positive"?"false_positive":"deferred";
      alert.status=next;alert.record_version+=1;alert.reviewed_at=new Date().toISOString();alert.review_reason=valid.reason_code;
      reviews.unshift({id:randomUUID(),alert_id:id,decision:valid.decision,reason_code:valid.reason_code,notes:valid.notes,created_at:alert.reviewed_at});
      return {alert:{...alert},review:reviews[0]};
    },
    reviews(){return reviews.map(x=>({...x}));}
  };
}
