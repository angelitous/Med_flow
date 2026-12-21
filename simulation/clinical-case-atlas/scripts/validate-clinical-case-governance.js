import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const DIMENSIONS=['structural_integrity','source_traceability','temporal_integrity','clinical_factuality','physiological_coherence','pharmacotherapy_documentation','terminology_and_writing','regulatory_alignment','safety_boundaries'];
const NOT_TERMINAL=new Set(['not_assessed','pending']);

function compile(file){
 const ajv=new Ajv2020({allErrors:true,strict:false});
 addFormats(ajv);
 return ajv.compile(JSON.parse(fs.readFileSync(path.join(ROOT,file),'utf8')));
}
function schemaErrors(validate,value,kind){
 if(validate(value)) return [];
 return (validate.errors??[]).map(error=>({code:'SCHEMA_VALIDATION',kind,path:error.instancePath||'$',message:error.message??'Invalid record'}));
}

export function validateAdjudicationRecord(record,validateSchema){
 const errors=schemaErrors(validateSchema,record,'adjudication');
 const refs=new Set(),reviewIds=new Set();
 for(const review of record.reviews??[]){
  if(refs.has(review.reviewer_ref)) errors.push({code:'DUPLICATE_REVIEWER_REF',path:review.reviewer_ref,message:'Reviewer identity must be unique within a case.'});
  refs.add(review.reviewer_ref);
  if(reviewIds.has(review.review_id)) errors.push({code:'DUPLICATE_REVIEW_ID',path:review.review_id,message:'Review identifiers must be unique.'});
  reviewIds.add(review.review_id);
  if(review.completed_at&&Date.parse(review.completed_at)<Date.parse(review.started_at)) errors.push({code:'REVIEW_TIME_REVERSAL',path:review.review_id,message:'Review completion precedes its start.'});
  if(review.status==='completed'){
   if(!review.completed_at||!review.decision) errors.push({code:'INCOMPLETE_REVIEW',path:review.review_id,message:'Completed reviews require completion time and decision.'});
   for(const dimension of DIMENSIONS) if(!review.dimensions_reviewed.includes(dimension)) errors.push({code:'REVIEW_DIMENSION_MISSING',path:review.review_id,message:'Missing review dimension '+dimension+'.'});
  }
 }
 const completed=(record.reviews??[]).filter(x=>x.status==='completed');
 const specialty=completed.filter(x=>['specialty_reviewer','independent_specialty_reviewer'].includes(x.role)&&x.independent_from_author);
 const independentDoc=completed.filter(x=>x.role==='independent_documentation_reviewer'&&x.independent_from_author);
 const adjudicators=completed.filter(x=>x.role==='adjudicator'&&x.independent_from_author);
 if(record.status==='adjudicated'||record.educational_release_authorized){
  if(record.complexity_tier<=2){
   if(!specialty.length||!independentDoc.length) errors.push({code:'REVIEW_QUORUM_NOT_MET',path:'reviews',message:'Tier 1-2 requires a completed specialty review and independent documentation review.'});
  } else if(new Set(specialty.map(x=>x.reviewer_ref)).size<2||!specialty.some(x=>x.role==='specialty_reviewer')||!specialty.some(x=>x.role==='independent_specialty_reviewer')){
   errors.push({code:'REVIEW_QUORUM_NOT_MET',path:'reviews',message:'Tier 3-5 requires two distinct independent specialty reviewers: one primary specialty review and one independent specialty review.'});
  }
  const knownReviewIds=new Set((record.reviews??[]).map(x=>x.review_id));
  for(const disagreement of record.disagreements??[]){
   if((disagreement.review_refs??[]).some(ref=>!knownReviewIds.has(ref))) errors.push({code:'UNKNOWN_DISAGREEMENT_REVIEW',path:disagreement.disagreement_id,message:'Disagreement references an unknown review.'});
   if(disagreement.status==='open') errors.push({code:'UNRESOLVED_DISAGREEMENT',path:disagreement.disagreement_id,message:'Open disagreement blocks adjudication.'});
   if(disagreement.status==='resolved'){
    const adjudicatorHasReviewed=adjudicators.some(x=>x.reviewer_ref===disagreement.adjudicator_ref);
    if(!disagreement.adjudicator_ref||!adjudicatorHasReviewed||!disagreement.resolution||!disagreement.resolved_at){
     errors.push({code:'ADJUDICATOR_RESOLUTION_MISSING',path:disagreement.disagreement_id,message:'A resolved disagreement requires a third-party adjudicator, timestamp and rationale.'});
    }
   }
  }
  if(record.status==='adjudicated'&&record.release_decision==='pending') errors.push({code:'ADJUDICATION_DECISION_MISSING',path:'release_decision',message:'Adjudicated status requires an explicit decision.'});
 }
 if(record.educational_release_authorized){
  if(record.status!=='adjudicated'||!['accepted','accepted_with_conditions'].includes(record.release_decision)) errors.push({code:'EDUCATIONAL_RELEASE_WITHOUT_APPROVAL',path:'educational_release_authorized',message:'Educational release requires adjudication and an accepted decision.'});
  if((record.reviews??[]).some(review=>review.findings.some(f=>['critical','major'].includes(f.severity)&&f.status==='open'))) errors.push({code:'OPEN_MAJOR_FINDING',path:'reviews',message:'Open critical/major findings block educational release.'});
 }
 if(record.clinical_use_authorized!==false) errors.push({code:'CLINICAL_USE_FORBIDDEN',path:'clinical_use_authorized',message:'Synthetic atlas records cannot authorize clinical use.'});
 return {valid:errors.length===0,errors};
}

export function validateSourceInventoryRecord(record,validateSchema,caseEvidenceIds){
 const errors=schemaErrors(validateSchema,record,'source_inventory');
 const domains=new Set();
 for(const item of record.items??[]){
  if(domains.has(item.domain)) errors.push({code:'DUPLICATE_SOURCE_DOMAIN',path:item.domain,message:'Each source domain may appear once per case.'});
  domains.add(item.domain);
  if(item.status==='present_in_fixture'&&caseEvidenceIds){
   for(const ref of item.evidence_refs??[]) if(!caseEvidenceIds.has(ref)) errors.push({code:'UNKNOWN_SOURCE_EVIDENCE_REF',path:item.domain,message:'Source inventory references unknown evidence '+ref+'.'});
  }
  if(item.status==='present_external_reference'&&!(item.artifact_refs??[]).every(ref=>/^[a-f0-9]{64}$/.test(ref.sha256))) errors.push({code:'INVALID_ARTIFACT_HASH',path:item.domain,message:'External source artifact requires a SHA-256 digest.'});
  if(['known_not_retained','unavailable','not_performed','not_applicable','pending','not_assessed'].includes(item.status)&&!String(item.reason??'').trim()) errors.push({code:'SOURCE_GAP_UNEXPLAINED',path:item.domain,message:'Non-present source state requires a reason.'});
 }
 if(record.assessed_at&&!record.assessor_ref) errors.push({code:'SOURCE_ASSESSOR_MISSING',path:'assessor_ref',message:'An assessed inventory requires a pseudonymous assessor reference.'});
 if(record.inventory_state==='not_started'&&(record.assessed_at||record.assessor_ref)) errors.push({code:'SOURCE_STATE_CONFLICT',path:'inventory_state',message:'not_started inventory cannot carry assessment metadata.'});
 const unresolved=(record.items??[]).filter(x=>NOT_TERMINAL.has(x.status));
 if(record.inventory_state==='assessed_with_gaps'||record.inventory_state==='complete_for_declared_scope'){
  if(unresolved.length) errors.push({code:'SOURCE_INVENTORY_INCOMPLETE',path:'items',message:'Assessed inventories cannot contain pending or not_assessed domains.'});
  if(!record.assessed_at||!record.assessor_ref) errors.push({code:'SOURCE_ASSESSMENT_METADATA_MISSING',path:'inventory_state',message:'Assessed inventory requires timestamp and assessor.'});
 }
 if(record.inventory_state==='complete_for_declared_scope'&&(record.items??[]).some(x=>x.applicability==='required'&&['known_not_retained','unavailable','not_performed'].includes(x.status))){
  errors.push({code:'REQUIRED_SOURCE_MISSING',path:'items',message:'A required source is missing; use assessed_with_gaps and document the blocker.'});
 }
 return {valid:errors.length===0,errors};
}

export function evaluateCaseReleaseGates(adjudication,inventory){
 const reviewComplete=adjudication.status==='adjudicated'
  && ['accepted','accepted_with_conditions'].includes(adjudication.release_decision)
  && !adjudication.disagreements.some(x=>x.status==='open')
  && !adjudication.reviews.some(review=>review.findings.some(f=>['critical','major'].includes(f.severity)&&f.status==='open'));
 const sourceInventoryAssessed=['assessed_with_gaps','complete_for_declared_scope'].includes(inventory.inventory_state)
  && inventory.items.every(item=>!NOT_TERMINAL.has(item.status));
 const blockingMissingSources=inventory.items.filter(item=>item.applicability==='required'&&['known_not_retained','unavailable','not_performed'].includes(item.status)).map(item=>item.domain);
 const candidateForEducationalRelease=reviewComplete&&sourceInventoryAssessed&&blockingMissingSources.length===0&&adjudication.educational_release_authorized===true;
 return {review_complete:reviewComplete,source_inventory_assessed:sourceInventoryAssessed,blocking_missing_sources:blockingMissingSources,candidate_for_educational_release:candidateForEducationalRelease,clinical_use_authorized:false};
}

export function validateGovernanceRegisters(reviewRegister,sourceRegister,reviewSchema,sourceSchema,manifest){
 const errors=[];
 const ajv=new Ajv2020({allErrors:true,strict:false});addFormats(ajv);
 const reviewValidate=ajv.compile(reviewSchema),sourceValidate=ajv.compile(sourceSchema);
 const expected=new Map(manifest.records.map(row=>[row.case_id,row]));
 const reviewIds=new Set(),sourceIds=new Set();
 for(const record of reviewRegister.records??[]){
  if(reviewIds.has(record.case_id)) errors.push({code:'DUPLICATE_CASE_REVIEW',path:record.case_id});
  reviewIds.add(record.case_id);
  const expectedCase=expected.get(record.case_id);
  if(!expectedCase) errors.push({code:'UNKNOWN_REVIEW_CASE',path:record.case_id});
  else if(record.case_git_blob_sha!==expectedCase.git_blob_sha||record.case_file!==expectedCase.file||record.complexity_tier!==expectedCase.complexity_tier) errors.push({code:'REVIEW_CASE_LINEAGE_MISMATCH',path:record.case_id});
  errors.push(...validateAdjudicationRecord(record,reviewValidate).errors);
 }
 for(const record of sourceRegister.records??[]){
  if(sourceIds.has(record.case_id)) errors.push({code:'DUPLICATE_SOURCE_INVENTORY',path:record.case_id});
  sourceIds.add(record.case_id);
  const expectedCase=expected.get(record.case_id);
  if(!expectedCase) errors.push({code:'UNKNOWN_SOURCE_CASE',path:record.case_id});
  else if(record.case_git_blob_sha!==expectedCase.git_blob_sha||record.case_file!==expectedCase.file) errors.push({code:'SOURCE_CASE_LINEAGE_MISMATCH',path:record.case_id});
  errors.push(...validateSourceInventoryRecord(record,sourceValidate).errors);
 }
 for(const caseId of expected.keys()){
  if(!reviewIds.has(caseId)) errors.push({code:'MISSING_ADJUDICATION_RECORD',path:caseId});
  if(!sourceIds.has(caseId)) errors.push({code:'MISSING_SOURCE_INVENTORY',path:caseId});
 }
 return {valid:errors.length===0,case_count:expected.size,review_record_count:reviewIds.size,source_inventory_count:sourceIds.size,errors};
}

export function validateGovernanceRepository(){
 const read=name=>JSON.parse(fs.readFileSync(path.join(ROOT,name),'utf8'));
 const reviewSchema=read('clinical-adjudication.schema.json');
 const sourceSchema=read('source-completeness.schema.json');
 const reviewRegister=read('adjudication-register.json');
 const sourceRegister=read('source-completeness-register.json');
 const manifest=read('corpus-manifest.json');
 return validateGovernanceRegisters(reviewRegister,sourceRegister,reviewSchema,sourceSchema,manifest);
}
