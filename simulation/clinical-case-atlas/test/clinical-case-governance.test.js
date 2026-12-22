import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import {validateAdjudicationRecord,validateSourceInventoryRecord,evaluateCaseReleaseGates,validateGovernanceRepository} from '../scripts/validate-clinical-case-governance.js';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=name=>JSON.parse(fs.readFileSync(path.join(ROOT,name),'utf8'));
const reviewSchema=read('clinical-adjudication.schema.json');
const sourceSchema=read('source-completeness.schema.json');
const reviewRegister=read('adjudication-register.json');
const sourceRegister=read('source-completeness-register.json');
const manifest=read('corpus-manifest.json');
function compile(schema){const ajv=new Ajv2020({allErrors:true,strict:false});addFormats(ajv);return ajv.compile(schema);}
const reviewValidate=compile(reviewSchema),sourceValidate=compile(sourceSchema);
const clone=value=>structuredClone(value);
const DIMENSIONS=['structural_integrity','source_traceability','temporal_integrity','clinical_factuality','physiological_coherence','pharmacotherapy_documentation','terminology_and_writing','regulatory_alignment','safety_boundaries'];

test('all atlas cases have lineage-matched pending adjudication and source inventories',()=>{
 const result=validateGovernanceRepository();
 assert.equal(result.valid,true,JSON.stringify(result.errors,null,2));
 assert.equal(result.case_count,manifest.case_count);
 assert.equal(result.review_record_count,manifest.case_count);
 assert.equal(result.source_inventory_count,manifest.case_count);
 assert.equal(reviewRegister.records.every(x=>x.status==='not_started'&&x.reviews.length===0&&x.educational_release_authorized===false),true);
 assert.equal(sourceRegister.records.every(x=>x.inventory_state==='not_started'),true);
});

test('tier 3-5 release cannot proceed with only one specialty reviewer',()=>{
 const record=clone(reviewRegister.records.find(x=>x.complexity_tier===4));
 record.status='adjudicated';record.release_decision='accepted';record.adjudicated_at='2026-12-21T20:00:00Z';record.educational_release_authorized=true;record.release_blockers=[];
 record.reviews=[{review_id:'REV-CASE-A-001',reviewer_ref:'REVIEWER-ABCD1234',role:'specialty_reviewer',specialty:'Medicina interna',qualification_state:'institutionally_verified',independent_from_author:true,status:'completed',decision:'approve',started_at:'2026-12-21T18:00:00Z',completed_at:'2026-12-21T19:00:00Z',dimensions_reviewed:DIMENSIONS,findings:[]}];
 const result=validateAdjudicationRecord(record,reviewValidate);
 assert.equal(result.valid,false);
 assert.ok(result.errors.some(x=>x.code==='REVIEW_QUORUM_NOT_MET'));
});

test('tier 3-5 adjudication requires two distinct independent specialty reviewers',()=>{
 const record=clone(reviewRegister.records.find(x=>x.complexity_tier===4));
 record.status='adjudicated';record.release_decision='accepted';record.adjudicated_at='2026-12-21T20:00:00Z';record.educational_release_authorized=true;record.release_blockers=[];
 record.reviews=['A','B'].map((suffix,index)=>({review_id:'REV-CASE-'+suffix+'-001',reviewer_ref:'REVIEWER-ABCD123'+suffix,role:index===0?'specialty_reviewer':'independent_specialty_reviewer',specialty:'Medicina interna',qualification_state:'institutionally_verified',independent_from_author:true,status:'completed',decision:'approve',started_at:'2026-12-21T18:00:00Z',completed_at:index===0?'2026-12-21T19:00:00Z':'2026-12-21T19:30:00Z',dimensions_reviewed:DIMENSIONS,findings:[]}));
 assert.equal(validateAdjudicationRecord(record,reviewValidate).valid,true);
});

test('resolved disagreement requires a third-party adjudicator, timestamp and rationale',()=>{
 const record=clone(reviewRegister.records.find(x=>x.complexity_tier===5));
 record.status='adjudicated';record.release_decision='accepted';record.adjudicated_at='2026-12-21T14:00:00Z';
 record.reviews=[
  {review_id:'REV-A-0001',reviewer_ref:'REVIEWER-AAA11111',role:'specialty_reviewer',specialty:'Oncología',qualification_state:'institutionally_verified',independent_from_author:true,status:'completed',decision:'approve',started_at:'2026-12-21T10:00:00Z',completed_at:'2026-12-21T11:00:00Z',dimensions_reviewed:DIMENSIONS,findings:[]},
  {review_id:'REV-B-0001',reviewer_ref:'REVIEWER-BBB22222',role:'independent_specialty_reviewer',specialty:'Oncología',qualification_state:'institutionally_verified',independent_from_author:true,status:'completed',decision:'revise',started_at:'2026-12-21T10:00:00Z',completed_at:'2026-12-21T11:30:00Z',dimensions_reviewed:DIMENSIONS,findings:[]}
 ];
 record.disagreements=[{disagreement_id:'DIS-0001',review_refs:['REV-A-0001','REV-B-0001'],statement:'Discordancia sobre la suficiencia de evidencia longitudinal.',status:'resolved',adjudicator_ref:'REVIEWER-CCC33333',resolved_at:'2026-12-21T13:00:00Z',resolution:'Se requiere evidencia longitudinal adicional antes de aceptar.'}];
 record.status='adjudicated';
 record.release_decision='accepted';
 record.adjudicated_at='2026-12-21T13:30:00Z';
 record.adjudicator_ref='REVIEWER-CCC33333';
 const result=validateAdjudicationRecord(record,reviewValidate);
 assert.ok(result.errors.some(x=>x.code==='ADJUDICATOR_RESOLUTION_MISSING'));
});

test('source inventory cannot mark an artifact present without a traceable reference',()=>{
 const record=clone(sourceRegister.records[0]);
 record.items[0].status='present_in_fixture';record.items[0].reason=null;
 const result=validateSourceInventoryRecord(record,sourceValidate);
 assert.ok(result.errors.some(x=>x.code==='SCHEMA_VALIDATION'));
});

test('known absent source artifacts require an explicit reason and cannot be mistaken for not performed',()=>{
 const record=clone(sourceRegister.records[0]);
 const item=record.items.find(x=>x.domain==='dicom_instances');
 assert.equal(item.status,'known_not_retained');
 item.reason=null;
 const result=validateSourceInventoryRecord(record,sourceValidate);
 assert.ok(result.errors.some(x=>x.code==='SCHEMA_VALIDATION'));
});

test('unassessed source domains block source inventory completion',()=>{
 const record=clone(sourceRegister.records[0]);
 record.inventory_state='complete_for_declared_scope';record.assessed_at='2026-12-21T20:00:00Z';record.assessor_ref='REVIEWER-ABCD1234';
 assert.ok(validateSourceInventoryRecord(record,sourceValidate).errors.some(x=>x.code==='SOURCE_INVENTORY_INCOMPLETE'));
});

test('current atlas records are not candidates for educational or clinical release',()=>{
 const gates=evaluateCaseReleaseGates(reviewRegister.records[0],sourceRegister.records[0]);
 assert.equal(gates.candidate_for_educational_release,false);
 assert.equal(gates.clinical_use_authorized,false);
 assert.equal(gates.review_complete,false);
 assert.equal(gates.source_inventory_assessed,false);
});
