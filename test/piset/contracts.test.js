import test from "node:test";
import assert from "node:assert/strict";
import { assertAggregateImport, assertAlertReview } from "../../src/piset/contracts.js";

const base={
  source_code:"INEGI_EIC",dataset_code:"population",period_start:"2025-01-01",
  period_end:"2025-12-31",geography_level:"municipality",
  rows:[{geo_code:"22-014",geo_label:"Municipio de prueba",measure_code:"population",
    dimension_code:"none",dimension_value:"all",value:120000,unit_code:"person"}]
};

test("accepts a bounded aggregate population package",()=>{
  const result=assertAggregateImport(base);
  assert.equal(result.rows.length,1);
  assert.equal(result.rows[0].value,120000);
});
test("rejects person-level and unknown fields",()=>{
  assert.throws(()=>assertAggregateImport({...base,rows:[{...base.rows[0],curp:"AAA010101AAA"}]}),{code:"PHI_FIELD_FORBIDDEN"});
  assert.throws(()=>assertAggregateImport({...base,patient_id:"123"}),{code:"PHI_FIELD_FORBIDDEN"});
  assert.throws(()=>assertAggregateImport({...base,rows:[{...base.rows[0],unknown:"x"}]}),{code:"UNKNOWN_FIELD"});
});
test("requires disease case definition and matching dataset measure",()=>{
  const command={...base,dataset_code:"disease_cases",rows:[{...base.rows[0],measure_code:"incident_cases",dimension_code:"condition_code",dimension_value:"N18",unit_code:"case"}]};
  assert.throws(()=>assertAggregateImport(command),{code:"CASE_DEFINITION_REQUIRED"});
  command.rows[0].case_definition_ref="ckd.case-definition.v1";
  assert.equal(assertAggregateImport(command).rows[0].case_definition_ref,"ckd.case-definition.v1");
  assert.throws(()=>assertAggregateImport({...base,rows:[{...base.rows[0],measure_code:"cost_mxn",unit_code:"MXN"}]}),{code:"MEASURE_DATASET_MISMATCH"});
});
test("rejects malformed dates, negative values and unsupported source",()=>{
  assert.throws(()=>assertAggregateImport({...base,period_start:"2025-13-01"}),{code:"INVALID_PERIOD_START"});
  assert.throws(()=>assertAggregateImport({...base,rows:[{...base.rows[0],value:-1}]}),{code:"INVALID_VALUE"});
  assert.throws(()=>assertAggregateImport({...base,source_code:"UNKNOWN"}),{code:"SOURCE_NOT_ALLOWLISTED"});
});
test("alert review is versioned and accepts only controlled decisions",()=>{
  const command={decision:"accept_for_action",expected_version:2,reason_code:"review_complete",notes:"Revisado por epidemiología."};
  assert.equal(assertAlertReview(command).expected_version,2);
  assert.throws(()=>assertAlertReview({...command,decision:"outbreak_confirmed"}),{code:"INVALID_DECISION"});
  assert.throws(()=>assertAlertReview({...command,expected_version:0}),{code:"INVALID_VERSION"});
});

test("rejects disease counts without coded condition dimension and mismatched units",()=>{
  const disease={...base,dataset_code:"disease_cases",rows:[{...base.rows[0],measure_code:"incident_cases",dimension_code:"none",dimension_value:"all",unit_code:"case",case_definition_ref:"ckd.case-definition.v1"}]};
  assert.throws(()=>assertAggregateImport(disease),{code:"DISEASE_DIMENSION_REQUIRED"});
  assert.throws(()=>assertAggregateImport({...base,rows:[{...base.rows[0],unit_code:"MXN"}]}),{code:"MEASURE_UNIT_MISMATCH"});
});
test("rejects duplicate aggregate geography-measure rows",()=>{
  const duplicate={...base,rows:[...base.rows,base.rows[0]]};
  assert.throws(()=>assertAggregateImport(duplicate),{code:"DUPLICATE_AGGREGATE_ROW"});
});

test("institutional aggregate contract rejects demo-only source and impossible calendar dates",()=>{
 const synthetic={...base,source_code:"DEMO_SYNTHETIC"};
 assert.throws(()=>assertAggregateImport(synthetic),{code:"SOURCE_NOT_ALLOWLISTED"});
 assert.throws(()=>assertAggregateImport({...base,period_start:"2025-02-31"}),{code:"INVALID_PERIOD_START"});
});
