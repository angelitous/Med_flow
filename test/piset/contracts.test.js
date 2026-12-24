import test from "node:test";
import assert from "node:assert/strict";
import { assertAggregateImport, assertAlertReview } from "../../src/piset/contracts.js";

const base={
  source_code:"INEGI_EIC",dataset_code:"population",period_start:"2025-01-01",
  period_end:"2025-12-31",geography_level:"municipality",
  source_metadata:{source_version:"EIC-2025-v1",published_at:"2026-09-22T00:00:00Z",extracted_at:"2026-12-21T12:00:00Z",license_code:"PUBLIC_OFFICIAL",methodology_ref:"INEGI-EIC-2025:metadata",coverage_note:"Fixture for contract tests only; not an official municipality estimate."},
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
  command.rows[0].denominator_source_code="INEGI_EIC";
  assert.equal(assertAggregateImport(command).rows[0].case_definition_ref,"ckd.case-definition.v1");
  assert.equal(assertAggregateImport(command).rows[0].denominator_source_code,"INEGI_EIC");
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

test("requires source version, timestamp, license and coverage provenance",()=>{
 const missing={...base};delete missing.source_metadata;
 assert.throws(()=>assertAggregateImport(missing),{code:"SOURCE_METADATA_REQUIRED"});
 assert.throws(()=>assertAggregateImport({...base,source_metadata:{...base.source_metadata,extracted_at:"2025-02-31T00:00:00Z"}}),{code:"INVALID_EXTRACTED_AT"});
 assert.throws(()=>assertAggregateImport({...base,source_metadata:{...base.source_metadata,license_code:"LICENSE_REVIEW_REQUIRED"}}),{code:"LICENSE_NOT_APPROVED"});
});

test("suppresses small population and disease cells before aggregate ingestion",()=>{
 assert.throws(()=>assertAggregateImport({...base,rows:[{...base.rows[0],value:4}]}),{code:"SMALL_CELL_SUPPRESSION_REQUIRED"});
 const smallDisease={...base,dataset_code:"disease_cases",rows:[{...base.rows[0],measure_code:"incident_cases",
  dimension_code:"condition_code",dimension_value:"N18",value:3,unit_code:"case",case_definition_ref:"ckd.case-definition.v1"}]};
 assert.throws(()=>assertAggregateImport(smallDisease),{code:"SMALL_CELL_SUPPRESSION_REQUIRED"});
});

test("rejects fractional values for discrete epidemiological and capacity counts",()=>{
 assert.throws(()=>assertAggregateImport({...base,rows:[{...base.rows[0],value:120000.5}]}),{code:"NON_INTEGER_COUNT"});
 assert.throws(()=>assertAggregateImport({...base,dataset_code:"capacity",rows:[{...base.rows[0],measure_code:"available_beds",value:6.5,unit_code:"bed"}]}),{code:"NON_INTEGER_COUNT"});
});

test("rejects likely personal identifiers in geographic labels, source notes and alert review notes",()=>{
 assert.throws(()=>assertAggregateImport({...base,rows:[{...base.rows[0],geo_label:"4421234567"}]}),{code:"PERSONAL_IDENTIFIER_IN_AGGREGATE"});
 assert.throws(()=>assertAggregateImport({...base,source_metadata:{...base.source_metadata,coverage_note:"Contacto usuario@example.org"}}),{code:"PERSONAL_IDENTIFIER_IN_AGGREGATE"});
 assert.throws(()=>assertAlertReview({decision:"defer",expected_version:1,reason_code:"need_more_data",notes:"CURP MALX900101HQTXXX09"}),{code:"PERSONAL_IDENTIFIER_IN_AGGREGATE"});
});

test("suppresses small bed, equipment and pharmacy quantity cells",()=>{
 for(const [dataset_code,measure_code,dimension_code,unit_code] of [
  ["capacity","available_beds","resource_type","bed"],
  ["capacity","equipment_units","resource_type","equipment"],
  ["pharmacy_stock","stock_units","medication_class","unit"],
  ["pharmacy_stock","dispensed_units","medication_class","unit"],
  ["pharmacy_stock","prescribed_units","medication_class","unit"]
 ]){
  const command={...base,dataset_code,rows:[{...base.rows[0],measure_code,
   dimension_code,dimension_value:"MED_CLASS",value:3,unit_code}]};
  assert.throws(()=>assertAggregateImport(command),{code:"SMALL_CELL_SUPPRESSION_REQUIRED"});
 }
});
test("rejects fractional pharmacy inventory and dispensing counts",()=>{
 for(const measure_code of ["stock_units","dispensed_units","prescribed_units"]){
  const command={...base,dataset_code:"pharmacy_stock",rows:[{...base.rows[0],
   measure_code,value:5.5,unit_code:"unit"}]};
  assert.throws(()=>assertAggregateImport(command),{code:"NON_INTEGER_COUNT"});
 }
});

test("disease counts require an allowlisted denominator source and non-disease measures reject it",()=>{
 const disease={...base,dataset_code:"disease_cases",rows:[{...base.rows[0],measure_code:"incident_cases",
  dimension_code:"condition_code",dimension_value:"N18",value:30,unit_code:"case",
  case_definition_ref:"ckd.case-definition.v1",denominator_source_code:"CONAPO"}]};
 assert.equal(assertAggregateImport(disease).rows[0].denominator_source_code,"CONAPO");
 const missing={...disease,rows:[{...disease.rows[0]}]};delete missing.rows[0].denominator_source_code;
 assert.throws(()=>assertAggregateImport(missing),{code:"DENOMINATOR_SOURCE_REQUIRED"});
 assert.throws(()=>assertAggregateImport({...disease,rows:[{...disease.rows[0],denominator_source_code:"UNKNOWN"}]}),
  {code:"DENOMINATOR_SOURCE_NOT_ALLOWLISTED"});
 assert.throws(()=>assertAggregateImport({...base,rows:[{...base.rows[0],denominator_source_code:"INEGI_EIC"}]}),
  {code:"DENOMINATOR_SOURCE_NOT_APPLICABLE"});
});


test("accepts reference-confirmed incidence rates only with full denominator and authorization provenance",()=>{
 const rateCommand={...base,source_code:"INSTITUTION_AGGREGATE",dataset_code:"disease_cases",
  source_metadata:{...base.source_metadata,source_version:"SESEQ-COHORT-2026-v1",extracted_at:"2026-12-23T12:00:00Z"},
  rows:[{geo_code:"22-014",geo_label:"Municipio de prueba",measure_code:"incidence_rate_per_100k",
   dimension_code:"condition_code",dimension_value:"I10",value:25,unit_code:"cases_per_100k",
   case_definition_ref:"I10.case-definition.v2",case_definition_version:"2",
   denominator_source_code:"INEGI_EIC",denominator_source_version:"INEGI-EIC-2025-v1",
   numerator_count:25,denominator_value:100000,evidence_policy_version:"qro-case-rates-v1",
   authorization_ref:"auth-chain-qro-v1",authorization_expires_at:"2027-12-01T00:00:00Z",
   privacy_assessment_ref:"privacy-assessment-qro-v1",privacy_expires_at:"2027-06-01T00:00:00Z",
   case_definition_approved_by:"institutional-epidemiology-committee",
   case_definition_approved_at:"2026-12-01T00:00:00Z",
   reference_standard:"independent_expert_panel",reference_verdict:"confirmed_against_reference",source_watermark_at:"2026-12-22T12:00:00Z",
   evidence_policy_approved_by:"institutional-epidemiology-committee",evidence_policy_approved_at:"2026-12-01T00:00:00Z"}]};
 const result=assertAggregateImport(rateCommand);
 assert.equal(result.rows[0].measure_code,"incidence_rate_per_100k");
 assert.equal(result.rows[0].numerator_count,25);
 assert.equal(result.rows[0].denominator_value,100000);
 assert.equal(result.rows[0].denominator_source_version,"INEGI-EIC-2025-v1");
 assert.equal(result.rows[0].case_definition_version,"2");
 assert.equal(result.rows[0].evidence_policy_version,"qro-case-rates-v1");
});

test("rejects incidence rates with suppressed numerator, invalid denominator or mismatched arithmetic",()=>{
 const row={geo_code:"22-014",geo_label:"Municipio de prueba",measure_code:"incidence_rate_per_100k",
  dimension_code:"condition_code",dimension_value:"I10",value:25,unit_code:"cases_per_100k",
  case_definition_ref:"I10.case-definition.v2",case_definition_version:"2",
  denominator_source_code:"INEGI_EIC",denominator_source_version:"INEGI-EIC-2025-v1",
  numerator_count:25,denominator_value:100000,evidence_policy_version:"qro-case-rates-v1",
  authorization_ref:"auth-chain-qro-v1",authorization_expires_at:"2027-12-01T00:00:00Z",
  privacy_assessment_ref:"privacy-assessment-qro-v1",privacy_expires_at:"2027-06-01T00:00:00Z",
  case_definition_approved_by:"institutional-epidemiology-committee",
  case_definition_approved_at:"2026-12-01T00:00:00Z",
  reference_standard:"independent_expert_panel",reference_verdict:"confirmed_against_reference",source_watermark_at:"2026-12-22T12:00:00Z",evidence_policy_approved_by:"institutional-epidemiology-committee",evidence_policy_approved_at:"2026-12-01T00:00:00Z"};
 const command={...base,source_code:"INSTITUTION_AGGREGATE",dataset_code:"disease_cases",
  source_metadata:{...base.source_metadata,extracted_at:"2026-12-23T12:00:00Z"},rows:[row]};
 assert.throws(()=>assertAggregateImport({...command,rows:[{...row,numerator_count:4}] }),{code:"SMALL_CELL_SUPPRESSION_REQUIRED"});
 assert.throws(()=>assertAggregateImport({...command,rows:[{...row,denominator_value:0}] }),{code:"INVALID_POPULATION_DENOMINATOR"});
 assert.throws(()=>assertAggregateImport({...command,rows:[{...row,value:99}] }),{code:"INCIDENCE_RATE_MISMATCH"});
});

test("rejects incidence rates without live privacy/authorization or approved evidence provenance",()=>{
 const row={geo_code:"22-014",geo_label:"Municipio de prueba",measure_code:"incidence_rate_per_100k",
  dimension_code:"condition_code",dimension_value:"I10",value:25,unit_code:"cases_per_100k",
  case_definition_ref:"I10.case-definition.v2",case_definition_version:"2",
  denominator_source_code:"INEGI_EIC",denominator_source_version:"INEGI-EIC-2025-v1",
  numerator_count:25,denominator_value:100000,evidence_policy_version:"qro-case-rates-v1",
  authorization_ref:"auth-chain-qro-v1",authorization_expires_at:"2026-12-22T00:00:00Z",
  privacy_assessment_ref:"privacy-assessment-qro-v1",privacy_expires_at:"2027-06-01T00:00:00Z",
  case_definition_approved_by:"institutional-epidemiology-committee",
  case_definition_approved_at:"2026-12-01T00:00:00Z",
  reference_standard:"independent_expert_panel",reference_verdict:"confirmed_against_reference",source_watermark_at:"2026-12-22T12:00:00Z",evidence_policy_approved_by:"institutional-epidemiology-committee",evidence_policy_approved_at:"2026-12-01T00:00:00Z"};
 const command={...base,source_code:"INSTITUTION_AGGREGATE",dataset_code:"disease_cases",
  source_metadata:{...base.source_metadata,extracted_at:"2026-12-23T12:00:00Z"},rows:[row]};
 assert.throws(()=>assertAggregateImport(command),{code:"RATE_PROVENANCE_TEMPORAL_CONFLICT"});
 assert.throws(()=>assertAggregateImport({...command,rows:[{...row,reference_standard:"administrative_coding_only"}]}),{code:"INVALID_REFERENCE_STANDARD"});
 const missingRef={...row};delete missingRef.privacy_assessment_ref;
 assert.throws(()=>assertAggregateImport({...command,rows:[missingRef]}),{code:"INVALID_RATE_PROVENANCE"});
});

test("disallows rate provenance on non-rate observations",()=>{
 const row={...base.rows[0],numerator_count:20};
 assert.throws(()=>assertAggregateImport({...base,rows:[row]}),{code:"RATE_PROVENANCE_NOT_APPLICABLE"});
});


test("incidence-rate contracts fail closed when reference adjudication or policy approval provenance is missing",()=>{
 const row={geo_code:"22-014",geo_label:"Municipio de prueba",measure_code:"incidence_rate_per_100k",
  dimension_code:"condition_code",dimension_value:"I10",value:25,unit_code:"cases_per_100k",
  case_definition_ref:"I10.case-definition.v2",case_definition_version:"2",
  denominator_source_code:"INEGI_EIC",denominator_source_version:"INEGI-EIC-2025-v1",
  numerator_count:25,denominator_value:100000,evidence_policy_version:"qro-case-rates-v1",
  authorization_ref:"auth-chain-qro-v1",authorization_expires_at:"2027-12-01T00:00:00Z",
  privacy_assessment_ref:"privacy-assessment-qro-v1",privacy_expires_at:"2027-06-01T00:00:00Z",
  case_definition_approved_by:"institutional-epidemiology-committee",
  case_definition_approved_at:"2026-12-01T00:00:00Z",
  reference_standard:"independent_expert_panel",reference_verdict:"confirmed_against_reference",
  source_watermark_at:"2026-12-22T12:00:00Z",
  evidence_policy_approved_by:"institutional-epidemiology-committee",
  evidence_policy_approved_at:"2026-12-01T00:00:00Z"};
 const command={...base,source_code:"INSTITUTION_AGGREGATE",dataset_code:"disease_cases",
  source_metadata:{...base.source_metadata,extracted_at:"2026-12-23T12:00:00Z"},rows:[row]};
 const missingVerdict={...row}; delete missingVerdict.reference_verdict;
 assert.throws(()=>assertAggregateImport({...command,rows:[missingVerdict]}),{code:"REFERENCE_ADJUDICATION_REQUIRED"});
 const missingApprover={...row}; delete missingApprover.evidence_policy_approved_by;
 assert.throws(()=>assertAggregateImport({...command,rows:[missingApprover]}),{code:"INVALID_RATE_PROVENANCE"});
 const missingApprovalAt={...row}; delete missingApprovalAt.evidence_policy_approved_at;
 assert.throws(()=>assertAggregateImport({...command,rows:[missingApprovalAt]}),{code:"INVALID_EVIDENCE_POLICY_APPROVED_AT"});
});
