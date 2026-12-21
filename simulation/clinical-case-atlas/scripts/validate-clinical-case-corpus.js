#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA_PATH = path.join(ROOT, 'clinical-case.schema.json');
const DEFAULT_FIXTURES = path.join(ROOT, 'fixtures');
const FORBIDDEN_KEYS = new Set(['curp','rfc','phone','telephone','email','address','street_address','full_name','first_name','last_name','date_of_birth','dob','national_id','ssn']);

function push(errors, code, message, at='$') { errors.push({ code, path: at, message }); }
function readJsonFile(file) {
  const bytes = fs.readFileSync(file);
  const text = file.endsWith('.json.gz') ? gunzipSync(bytes).toString('utf8') : bytes.toString('utf8');
  return { record: JSON.parse(text), bytes };
}
function screenKeys(value, errors, at='$') {
  if (Array.isArray(value)) { value.forEach((x,i)=>{ screenKeys(x,errors,`${at}[${i}]`); }); return; }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key.toLowerCase())) push(errors,'SYNTHETIC_PII_FIELD',`Forbidden identifier/contact key: ${key}`,`${at}.${key}`);
    screenKeys(child,errors,`${at}.${key}`);
  }
}
function semantics(record) {
  const errors=[], evidenceById=new Map(record.evidence.map(x=>[x.evidence_id,x])), evidenceIds=new Set(evidenceById.keys()), seen=new Map();
  const addId=(namespace,id,at)=>{ let values=seen.get(namespace); if(!values){ values=new Set(); seen.set(namespace,values); } if(values.has(id)) push(errors,'DUPLICATE_RECORD_ID',`Duplicate ${namespace} id: ${id}`,at); values.add(id); };
  const refs=(items,at)=>{ for(const ref of items??[]) if(!evidenceIds.has(ref)) push(errors,'UNRESOLVED_EVIDENCE_REF',`Unknown evidence ref: ${ref}`,at); };
  for(const item of record.evidence) {
    addId('evidence',item.evidence_id,`evidence.${item.evidence_id}`);
    if(Date.parse(item.resulted_at)<Date.parse(item.collected_at)) push(errors,'EVIDENCE_TIME_REVERSAL','Result precedes collection.',item.evidence_id);
    if(item.kind==='laboratory') {
      const raw=item.raw_data;
      if(typeof raw.specimen!=='string'||!raw.specimen.trim()) push(errors,'LAB_SPECIMEN_MISSING','Specimen required.',item.evidence_id);
      if(typeof raw.method!=='string'||!raw.method.trim()) push(errors,'LAB_METHOD_MISSING','Method required.',item.evidence_id);
      if(!Array.isArray(raw.analytes)||!raw.analytes.length) push(errors,'LAB_ANALYTES_MISSING','At least one analyte required.',item.evidence_id);
      else raw.analytes.forEach((a,i)=>{
        if(!a.name||!Object.hasOwn(a,'value')) push(errors,'LAB_ANALYTE_INCOMPLETE','Analyte requires name and value.',`${item.evidence_id}.analytes[${i}]`);
        if(typeof a.unit!=='string'||!a.unit.trim()) push(errors,'LAB_UNIT_MISSING','Analyte requires a unit.',`${item.evidence_id}.analytes[${i}]`);
      });
    }
    if(item.kind==='imaging') for(const key of ['modality','body_region','findings','impression']) if(typeof item.raw_data[key]!=='string'||!item.raw_data[key].trim()) push(errors,'IMAGING_REPORT_INCOMPLETE',`Missing ${key}.`,item.evidence_id);
    if(item.kind==='microbiology') for(const key of ['specimens','method']) if(!item.raw_data[key]||(Array.isArray(item.raw_data[key])&&!item.raw_data[key].length)) push(errors,'MICROBIOLOGY_METADATA_MISSING',`Missing ${key}.`,item.evidence_id);
  }
  for(const problem of record.problem_list){
    addId('problem',problem.problem_id,problem.problem_id);
    refs(problem.evidence_refs,problem.problem_id);
    if(record.provenance.problem_reference_temporal_audit==='reviewed'){
      const firstRecorded=Date.parse(problem.first_recorded_at);
      if(firstRecorded<Date.parse(record.episode.started_at)){
        push(errors,'PROBLEM_BEFORE_EPISODE','Problem first recorded before episode start.',problem.problem_id);
      }
      for(const ref of problem.evidence_refs??[]){
        const source=evidenceById.get(ref);
        if(source&&Date.parse(source.resulted_at)>firstRecorded){
          push(errors,'PROBLEM_CITES_FUTURE_EVIDENCE',`Problem ${problem.problem_id} first recorded ${problem.first_recorded_at} cites ${ref} (resulted ${source.resulted_at}).`,problem.problem_id);
        }
      }
    }
  }
  let prior=-Infinity;
  for(const event of record.timeline){
    addId('timeline_event',event.event_id,event.event_id); const time=Date.parse(event.occurred_at);
    if(time<prior) push(errors,'TIMELINE_NOT_SORTED','Timeline must be chronological.',event.event_id);
    if(time<Date.parse(record.episode.started_at)) push(errors,'EVENT_BEFORE_EPISODE','Event precedes episode start.',event.event_id);
    prior=time; refs(event.evidence_refs,event.event_id);
    for(const ref of event.evidence_refs??[]){
      const source=evidenceById.get(ref);
      // Timeline events represent clinical time, while evidence can be recorded/reported later.
      // Only a result event must not predate the result becoming available.
      if(event.event_type==='result'&&source&&Date.parse(source.resulted_at)>time){
        push(errors,'RESULT_EVENT_PRECEDES_EVIDENCE',`Result event precedes evidence result ${source.resulted_at}.`,event.event_id);
      }
    }
  }
  prior=-Infinity;
  for(const note of record.notes){
    addId('note',note.note_id,note.note_id); const time=Date.parse(note.authored_at);
    if(time<prior) push(errors,'NOTES_NOT_SORTED','Notes must be chronological.',note.note_id);
    prior=time;
    if(time<Date.parse(record.episode.started_at)) push(errors,'NOTE_BEFORE_EPISODE','Note authored before episode start.',note.note_id);
    if(note.status!=='draft_for_clinical_review') push(errors,'UNAUTHORIZED_NOTE_ATTESTATION','Generated notes must stay draft.',note.note_id);
    note.sections.forEach((section,i)=>{
      const at=`${note.note_id}.sections[${i}]`; refs(section.evidence_refs,at);
      for(const ref of section.evidence_refs??[]){
        const source=evidenceById.get(ref);
        if(source&&Date.parse(source.resulted_at)>time){
          const content=String(section.content??'').toLocaleLowerCase('es');
          const raw=source.raw_data??{};
          const finalClaims=[raw.final,raw.result,raw.organism,raw.identification].filter(value=>typeof value==='string'&&value.trim().length>=4);
          const assertsFinalResult=finalClaims.some(value=>content.includes(value.toLocaleLowerCase('es')))
            || /\b(positivo|positiva|creci[oó]|aisl[oó]|identific[oó]|susceptible|resistente|antibiograma final)\b/i.test(content);
          const refersToCollectedCulture=section.section_code==='plan'
            && source.kind==='microbiology'
            && Date.parse(source.collected_at)<=time
            && /cultiv|hemocultiv|urocultiv|microbiol/i.test(content)
            && !assertsFinalResult;
          if(!refersToCollectedCulture){
            push(errors,'NOTE_CITES_FUTURE_EVIDENCE',`Note ${note.note_id} authored ${note.authored_at} cites ${ref} (resulted ${source.resulted_at}) in section ${section.section_code}.`,at);
          }
        }
      }
      if(section.state==='present'&&!section.evidence_refs.length) push(errors,'PRESENT_SECTION_UNSOURCED','Present facts require evidence refs.',at);
      if(section.state!=='present'&&(!section.exception_reason||!section.exception_reason.trim())) push(errors,'MISSINGNESS_UNEXPLAINED','Missingness requires a reason.',at);
    });
  }
  for(const item of record.followups){ addId('followup',item.followup_id,item.followup_id); refs(item.evidence_refs,item.followup_id); }
  screenKeys(record,errors);
  return errors;
}
export function validateCaseCorpus(records,schema) {
  const ajv=new Ajv2020({allErrors:true,strict:false}); addFormats(ajv);
  const validSchema=ajv.compile(schema), seen=new Set(), reports=[], errors=[];
  for(const record of records){
    const local=[];
    if(!validSchema(record)) for(const issue of validSchema.errors??[]) push(local,'SCHEMA_VALIDATION',`${issue.instancePath||'$'} ${issue.message}`,issue.instancePath||'$');
    else local.push(...semantics(record));
    if(record?.case_id){ if(seen.has(record.case_id)) push(local,'DUPLICATE_CASE_ID',`Duplicate case_id ${record.case_id}`); seen.add(record.case_id); }
    reports.push({case_id:record?.case_id??'unknown',errors:local});
    errors.push(...local.map(error=>({case_id:record?.case_id??'unknown',...error})));
  }
  return {valid:errors.length===0,case_count:records.length,error_count:errors.length,reports,errors};
}
function main(){
  const dir=path.resolve(process.argv[2]??DEFAULT_FIXTURES), schema=JSON.parse(fs.readFileSync(SCHEMA_PATH,'utf8'));
  const names=fs.readdirSync(dir).filter(n=>n.endsWith('.json')||n.endsWith('.json.gz')).sort();
  const loaded=names.map(name=>({name,...readJsonFile(path.join(dir,name))}));
  const result=validateCaseCorpus(loaded.map(x=>x.record),schema);
  const output={...result,files:loaded.map(x=>({file:x.name,sha256:crypto.createHash('sha256').update(x.bytes).digest('hex')}))};
  process.stdout.write(JSON.stringify(output,null,2)+'\n'); if(!result.valid) process.exitCode=1;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) main();
