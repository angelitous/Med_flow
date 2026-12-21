import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { validateCaseCorpus } from '../scripts/validate-clinical-case-corpus.js';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const schema=JSON.parse(fs.readFileSync(path.join(ROOT,'clinical-case.schema.json'),'utf8'));
const names=fs.readdirSync(path.join(ROOT,'fixtures')).filter(n=>n.endsWith('.json')||n.endsWith('.json.gz')).sort();
const records=names.map(name=>{
  const bytes=fs.readFileSync(path.join(ROOT,'fixtures',name));
  return JSON.parse(name.endsWith('.json.gz')?gunzipSync(bytes).toString('utf8'):bytes.toString('utf8'));
});
const clone=value=>structuredClone(value);
const codes=result=>new Set(result.errors.map(x=>x.code));

test('all synthetic seeds pass schema and semantic validation',()=>{const r=validateCaseCorpus(records,schema);assert.equal(r.valid,true,JSON.stringify(r.errors,null,2));assert.equal(r.case_count,3);});
test('case IDs must be unique across the corpus',()=>{const r=validateCaseCorpus([records[0],clone(records[0])],schema);assert.ok(codes(r).has('DUPLICATE_CASE_ID'));});
test('synthetic data cannot claim to contain real patient records',()=>{const x=clone(records[0]);x.provenance.real_patient_data_used=true;assert.ok(codes(validateCaseCorpus([x],schema)).has('SCHEMA_VALIDATION'));});
test('unresolved evidence references are rejected',()=>{const x=clone(records[0]);x.notes[0].sections[0].evidence_refs=['missing-ref'];assert.ok(codes(validateCaseCorpus([x],schema)).has('UNRESOLVED_EVIDENCE_REF'));});
test('chronology reversals are rejected',()=>{const x=clone(records[0]);x.timeline.reverse();assert.ok(codes(validateCaseCorpus([x],schema)).has('TIMELINE_NOT_SORTED'));});
test('present sections without evidence are rejected',()=>{const x=clone(records[0]);x.notes[0].sections.find(s=>s.state==='present').evidence_refs=[];assert.ok(codes(validateCaseCorpus([x],schema)).has('PRESENT_SECTION_UNSOURCED'));});
test('missing or unassessed domains need explicit explanations',()=>{const x=clone(records[1]);x.notes[0].sections.find(s=>s.state!=='present').exception_reason=null;assert.ok(codes(validateCaseCorpus([x],schema)).has('MISSINGNESS_UNEXPLAINED'));});
test('raw laboratory analytes require units',()=>{const x=clone(records[0]);x.evidence.find(e=>e.kind==='laboratory').raw_data.analytes[0].unit='';assert.ok(codes(validateCaseCorpus([x],schema)).has('LAB_UNIT_MISSING'));});
test('a laboratory result cannot precede specimen collection',()=>{const x=clone(records[0]);x.evidence.find(e=>e.kind==='laboratory').resulted_at='2024-11-30T07:00:00Z';assert.ok(codes(validateCaseCorpus([x],schema)).has('EVIDENCE_TIME_REVERSAL'));});
test('direct identifiers are rejected by schema or key screening',()=>{const x=clone(records[0]);x.patient.curp='ABCD000000HQRXXX00';const c=codes(validateCaseCorpus([x],schema));assert.ok(c.has('SCHEMA_VALIDATION')||c.has('SYNTHETIC_PII_FIELD'));});
test('generated notes cannot be signed by the generator',()=>{const x=clone(records[0]);x.notes[0].status='signed';const c=codes(validateCaseCorpus([x],schema));assert.ok(c.has('SCHEMA_VALIDATION')||c.has('UNAUTHORIZED_NOTE_ATTESTATION'));});
test('imaging evidence requires modality, region, findings and impression',()=>{const x=clone(records[0]);x.evidence.find(e=>e.kind==='imaging').raw_data.impression='';assert.ok(codes(validateCaseCorpus([x],schema)).has('IMAGING_REPORT_INCOMPLETE'));});
test('microbiology evidence requires specimen and method provenance',()=>{const x=clone(records[2]);x.evidence.find(e=>e.kind==='microbiology').raw_data.method='';assert.ok(codes(validateCaseCorpus([x],schema)).has('MICROBIOLOGY_METADATA_MISSING'));});
test('initial histories expose missing domains rather than inventing negatives',()=>{for(const x of records){const sections=new Map(x.notes[0].sections.map(s=>[s.section_code,s]));for(const code of ['chief_complaint','family_history','personal_history','review_of_systems','vitals','prognosis'])assert.ok(sections.has(code),x.case_id+' missing '+code);for(const code of ['family_history','personal_history','review_of_systems','prognosis'])assert.ok(sections.get(code).exception_reason,x.case_id+' unexplained '+code);}});
test('seed complexity is progressively tiered',()=>assert.deepEqual(records.map(x=>x.complexity.tier),[1,2,3]));
test('DKA case does not assert septic shock without primary evidence',()=>{const x=records.find(r=>r.case_id.includes('DKA-PYELO'));const text=[...x.problem_list.map(p=>p.label),...x.timeline.map(e=>e.narrative),...x.notes.map(n=>n.rendered_narrative)].join(' ').toLowerCase();assert.equal(/choque séptico confirmado|requerimiento vasopresor transitorio/.test(text),false);});
