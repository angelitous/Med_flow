import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { validateCaseCorpus } from '../scripts/validate-clinical-case-corpus.js';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const schema=JSON.parse(fs.readFileSync(path.join(ROOT,'clinical-case.schema.json'),'utf8'));
const manifest=JSON.parse(fs.readFileSync(path.join(ROOT,'corpus-manifest.json'),'utf8'));
const names=fs.readdirSync(path.join(ROOT,'fixtures')).filter(n=>n.endsWith('.json')||n.endsWith('.json.gz')).sort();
const records=names.map(name=>{
  const bytes=fs.readFileSync(path.join(ROOT,'fixtures',name));
  return JSON.parse(name.endsWith('.json.gz')?gunzipSync(bytes).toString('utf8'):bytes.toString('utf8'));
});
const clone=value=>structuredClone(value);
const codes=result=>new Set(result.errors.map(x=>x.code));
const byId=id=>records.find(record=>record.case_id===id);

test('all synthetic seeds pass schema and semantic validation',()=>{
  const result=validateCaseCorpus(records,schema);
  assert.equal(result.valid,true,JSON.stringify(result.errors,null,2));
  assert.equal(result.case_count,manifest.case_count);
});

test('manifest, fixture count and aggregate counts are coherent',()=>{
  assert.equal(manifest.case_count,records.length);
  assert.equal(manifest.records.length,records.length);
  assert.equal(manifest.note_count,records.reduce((n,r)=>n+r.notes.length,0));
  assert.equal(manifest.evidence_item_count,records.reduce((n,r)=>n+r.evidence.length,0));
  assert.equal(manifest.followup_count,records.reduce((n,r)=>n+r.followups.length,0));
  assert.equal(manifest.records.every(item=>typeof item.git_blob_sha==='string'&&item.git_blob_sha.length===40),true);
});

test('case identifiers are unique across the corpus',()=>{
  const result=validateCaseCorpus([records[0],clone(records[0])],schema);
  assert.ok(codes(result).has('DUPLICATE_CASE_ID'));
});

test('synthetic data cannot claim to contain real patient records',()=>{
  const altered=clone(records[0]);
  altered.provenance.real_patient_data_used=true;
  assert.ok(codes(validateCaseCorpus([altered],schema)).has('SCHEMA_VALIDATION'));
});

test('resource identifiers are unique within their own namespace, not globally across unrelated resources',()=>{
  const record=clone(byId('SYN-CASE-NEONATAL-SEPSIS-MENINGITIS-0014'));
  const result=validateCaseCorpus([record],schema);
  assert.equal(codes(result).has('DUPLICATE_RECORD_ID'),false,JSON.stringify(result.errors,null,2));
});

test('unresolved evidence references are rejected',()=>{
  const altered=clone(records[0]);
  altered.notes[0].sections[0].evidence_refs=['missing-ref'];
  assert.ok(codes(validateCaseCorpus([altered],schema)).has('UNRESOLVED_EVIDENCE_REF'));
});

test('chronology reversals are rejected',()=>{
  const altered=clone(records[0]);
  altered.timeline.reverse();
  assert.ok(codes(validateCaseCorpus([altered],schema)).has('TIMELINE_NOT_SORTED'));
});

test('present sections without evidence are rejected',()=>{
  const altered=clone(records[0]);
  altered.notes[0].sections.find(section=>section.state==='present').evidence_refs=[];
  assert.ok(codes(validateCaseCorpus([altered],schema)).has('PRESENT_SECTION_UNSOURCED'));
});

test('missing or unassessed domains need explicit explanations',()=>{
  const altered=clone(records[1]);
  altered.notes[0].sections.find(section=>section.state!=='present').exception_reason=null;
  assert.ok(codes(validateCaseCorpus([altered],schema)).has('MISSINGNESS_UNEXPLAINED'));
});

test('raw laboratory analytes require units',()=>{
  const altered=clone(records[0]);
  altered.evidence.find(item=>item.kind==='laboratory').raw_data.analytes[0].unit='';
  assert.ok(codes(validateCaseCorpus([altered],schema)).has('LAB_UNIT_MISSING'));
});

test('a laboratory result cannot precede specimen collection',()=>{
  const altered=clone(records[0]);
  altered.evidence.find(item=>item.kind==='laboratory').resulted_at='2024-11-30T07:00:00Z';
  assert.ok(codes(validateCaseCorpus([altered],schema)).has('EVIDENCE_TIME_REVERSAL'));
});

test('direct identifiers are rejected by schema or key screening',()=>{
  const altered=clone(records[0]);
  altered.patient.curp='ABCD000000HQRXXX00';
  const found=codes(validateCaseCorpus([altered],schema));
  assert.ok(found.has('SCHEMA_VALIDATION')||found.has('SYNTHETIC_PII_FIELD'));
});

test('generated notes cannot be signed by the generator',()=>{
  const altered=clone(records[0]);
  altered.notes[0].status='signed';
  const found=codes(validateCaseCorpus([altered],schema));
  assert.ok(found.has('SCHEMA_VALIDATION')||found.has('UNAUTHORIZED_NOTE_ATTESTATION'));
});

test('imaging evidence requires modality, region, findings and impression',()=>{
  const altered=clone(records[0]);
  altered.evidence.find(item=>item.kind==='imaging').raw_data.impression='';
  assert.ok(codes(validateCaseCorpus([altered],schema)).has('IMAGING_REPORT_INCOMPLETE'));
});

test('microbiology evidence requires specimen and method provenance',()=>{
  const altered=clone(byId('SYN-CASE-DKA-PYELO-BACTEREMIA-0003'));
  altered.evidence.find(item=>item.kind==='microbiology').raw_data.method='';
  assert.ok(codes(validateCaseCorpus([altered],schema)).has('MICROBIOLOGY_METADATA_MISSING'));
});

test('initial histories expose missing domains rather than inventing negatives',()=>{
  for(const record of records){
    const sections=new Map(record.notes[0].sections.map(section=>[section.section_code,section]));
    for(const code of ['chief_complaint','family_history','personal_history','review_of_systems','vitals','prognosis']){
      assert.ok(sections.has(code),record.case_id+' missing '+code);
    }
    for(const code of ['family_history','personal_history','review_of_systems','prognosis']){
      const section=sections.get(code);
      if(section.state!=='present') assert.ok(section.exception_reason,record.case_id+' unexplained '+code);
      if(section.state==='present') assert.ok(section.evidence_refs.length,record.case_id+' unsourced '+code);
    }
  }
});

test('complexity tiers span the intended progressive range',()=>{
  const tiers=records.map(record=>record.complexity.tier).sort((a,b)=>a-b);
  assert.deepEqual([...new Set(tiers)],[1,2,3,4,5]);
  assert.equal(tiers.length,manifest.case_count);
});

test('all expanded specialty cases cite at least one guideline source',()=>{
  const expandedIds=new Set([
    'SYN-CASE-STROKE-LVO-0004',
    'SYN-CASE-ACS-INFERIOR-0005',
    'SYN-CASE-APPENDICITIS-PERFORATED-0006',
    'SYN-CASE-COPD-HYPERCAPNIC-0007',
    'SYN-CASE-PREECLAMPSIA-SEVERE-0008',
    'SYN-CASE-RSV-BRONCHIOLITIS-0009',
    'SYN-CASE-MCRC-00010',
    'SYN-CASE-BILIARY-PANCREATITIS-CHOLANGITIS-0011',
    'SYN-CASE-VARICEAL-BLEED-CIRRHOSIS-0012',
    'SYN-CASE-POSTPARTUM-HEMORRHAGE-ATONY-0013',
    'SYN-CASE-NEONATAL-SEPSIS-MENINGITIS-0014',
    'SYN-CASE-TB-MDR-PULMONARY-0015',
    'SYN-CASE-POLYTRAUMA-SPLENIC-PELVIC-TBI-0016',
    'SYN-CASE-AML-IDH-WT-NEUTROPENIC-INFECTION-0017',
    'SYN-CASE-LUPUS-NEPHRITIS-CLASS-IV-V-0018',
    'SYN-CASE-GERIATRIC-HIP-FRACTURE-DELIRIUM-0019',
    'SYN-CASE-NONVARICEAL-PEPTIC-ULCER-BLEED-ANTICOAG-0020',
    'SYN-CASE-IMMUNE-TTP-ADAMTS13-NEUROCARDIAC-0021',
    'SYN-CASE-NATIVE-AORTIC-VALVE-ENDOCARDITIS-ABSCESS-0022',
    'SYN-CASE-ACUTE-PE-RV-DYSFUNCTION-0023',
    'SYN-CASE-HBSS-ACUTE-CHEST-SYNDROME-EXCHANGE-0024',
    'SYN-CASE-ACUTE-LIVER-FAILURE-ACETAMINOPHEN-0025',
    'SYN-CASE-ANTI-GBM-PULMONARY-RENAL-DAH-RPGN-0026',
    'SYN-CASE-CATASTROPHIC-APS-MULTIORGAN-THROMBOSIS-0027'
  ]);
  const expanded=records.filter(record=>expandedIds.has(record.case_id));
  assert.equal(expanded.length,expandedIds.size);
  for(const record of expanded){
    assert.ok(Array.isArray(record.provenance.source_guidelines),record.case_id+' lacks source_guidelines');
    assert.ok(record.provenance.source_guidelines.length>0,record.case_id+' has no cited guideline');
  }
});

test('DKA seed does not assert septic shock without primary evidence',()=>{
  const record=byId('SYN-CASE-DKA-PYELO-BACTEREMIA-0003');
  const text=[...record.problem_list.map(item=>item.label),...record.timeline.map(item=>item.narrative),...record.notes.map(item=>item.rendered_narrative)].join(' ').toLowerCase();
  assert.equal(/choque séptico confirmado|requerimiento vasopresor transitorio/.test(text),false);
});

test('stroke case does not claim IV thrombolysis without a primary order or MAR',()=>{
  const record=byId('SYN-CASE-STROKE-LVO-0004');
  const text=record.notes.map(note=>note.rendered_narrative).join(' ').toLowerCase();
  assert.equal(/se administró trombólisis intravenosa|trombólisis intravenosa administrada/.test(text),false);
  assert.ok(record.outcome.limitations.some(item=>item.includes('trombólisis intravenosa')));
});

test('STEMI case does not establish CKD from one reduced eGFR value',()=>{
  const record=byId('SYN-CASE-ACS-INFERIOR-0005');
  const renal=record.problem_list.find(item=>item.problem_id==='acs-ckd-05');
  assert.equal(renal.certainty,'not_established');
  assert.equal(renal.code,null);
  assert.equal(/enfermedad renal crónica g3a/i.test(renal.label),false);
});

test('serial troponin samples are represented as separate timed source events',()=>{
  const record=byId('SYN-CASE-ACS-INFERIOR-0005');
  const samples=record.evidence.filter(item=>item.evidence_id.startsWith('acs-troponin-05-'));
  assert.equal(samples.length,3);
  for(const sample of samples){
    assert.equal(sample.raw_data.analytes.length,1);
    assert.ok(Date.parse(sample.resulted_at)>=Date.parse(sample.collected_at));
  }
});

test('appendix culture collection precedes final identification',()=>{
  const record=byId('SYN-CASE-APPENDICITIS-PERFORATED-0006');
  const culture=record.evidence.find(item=>item.evidence_id==='app-culture-06');
  assert.ok(Date.parse(culture.resulted_at)>Date.parse(culture.collected_at));
});

test('COPD case does not assert chronic hypercapnia without a stable-state baseline gas',()=>{
  const record=byId('SYN-CASE-COPD-HYPERCAPNIC-0007');
  const text=record.notes.map(note=>note.rendered_narrative).join(' ').toLowerCase();
  assert.equal(/hipercapnia crónica confirmada/.test(text),false);
  assert.ok(record.outcome.limitations.some(item=>item.includes('gasometría basal')||item.includes('gasometría')));
});

test('preeclampsia seed does not label HELLP as confirmed without hemolysis data',()=>{
  const record=byId('SYN-CASE-PREECLAMPSIA-SEVERE-0008');
  const text=[...record.problem_list.map(item=>item.label),...record.notes.map(note=>note.rendered_narrative)].join(' ').toLowerCase();
  assert.equal(/síndrome hellp confirmado|hellp completo confirmado/.test(text),false);
});

test('bronchiolitis seed does not invent routine antibiotic, steroid or bronchodilator therapy',()=>{
  const record=byId('SYN-CASE-RSV-BRONCHIOLITIS-0009');
  const text=record.notes.map(note=>note.rendered_narrative).join(' ').toLowerCase();
  assert.equal(/se administró salbutamol|se inició antibiótico|se administró corticosteroide/.test(text),false);
});

test('colorectal cancer case does not claim formal RECIST response from a single lesion measurement',()=>{
  const record=byId('SYN-CASE-MCRC-00010');
  const text=record.notes.map(note=>note.rendered_narrative).join(' ').toLowerCase();
  assert.equal(/respuesta parcial recist|recist 1\.1 parcial/.test(text),false);
  assert.ok(text.includes('recist')||record.outcome.limitations.some(item=>item.toLowerCase().includes('recist')));
});

test('clinical notes cannot cite evidence whose result became available later',()=>{
  const record=clone(byId('SYN-CASE-ACS-INFERIOR-0005'));
  const cath=record.evidence.find(item=>item.evidence_id==='acs-cath-05');
  cath.resulted_at='2026-02-03T07:50:00Z';
  const result=validateCaseCorpus([record],schema);
  assert.ok(codes(result).has('NOTE_CITES_FUTURE_EVIDENCE'));
});

test('presentation events may cite evidence documented after the clinical event',()=>{
  const record=clone(byId('SYN-CASE-STROKE-LVO-0004'));
  const event=record.timeline.find(item=>item.event_id==='stroke-event-01');
  event.evidence_refs.push('stroke-history-04');
  const result=validateCaseCorpus([record],schema);
  assert.equal(codes(result).has('EVENT_PRECEDES_EVIDENCE'),false);
});

test('result events cannot predate the result becoming available',()=>{
  const record=clone(byId('SYN-CASE-STROKE-LVO-0004'));
  const event=record.timeline.find(item=>item.event_type==='result');
  event.evidence_refs.push('stroke-mri-04');
  const result=validateCaseCorpus([record],schema);
  assert.ok(codes(result).has('RESULT_EVENT_PRECEDES_EVIDENCE'));
});

test('biliary pancreatitis seed distinguishes pancreatic inflammation from biliary source control',()=>{
  const record=byId('SYN-CASE-BILIARY-PANCREATITIS-CHOLANGITIS-0011');
  assert.ok(record.evidence.some(item=>item.evidence_id==='pan-ercp-11'));
  assert.ok(record.evidence.some(item=>item.evidence_id==='pan-chole-11'));
  assert.ok(record.notes.every(note=>note.status==='draft_for_clinical_review'));
});

test('variceal bleed seed documents endoscopic hemostasis and longitudinal follow-up',()=>{
  const record=byId('SYN-CASE-VARICEAL-BLEED-CIRRHOSIS-0012');
  assert.ok(record.evidence.some(item=>item.evidence_id==='var-egd-12'));
  assert.equal(record.followups.length,2);
  assert.ok(record.outcome.limitations.some(item=>item.includes('Child-Pugh/MELD-Na')));
});

test('postpartum hemorrhage uses quantified blood loss and separates transfusion start from completion',()=>{
  const record=byId('SYN-CASE-POSTPARTUM-HEMORRHAGE-ATONY-0013');
  const loss=record.evidence.find(item=>item.evidence_id==='pph-bleeding-13');
  const started=record.evidence.find(item=>item.evidence_id==='pph-transfusion-start-13');
  const completed=record.evidence.find(item=>item.evidence_id==='pph-transfusion-13');
  assert.equal(loss.raw_data.estimated_quantified_blood_loss_mL,1250);
  assert.equal(started.raw_data.status,'started');
  assert.equal(completed.raw_data.status,'completed');
  assert.ok(Date.parse(completed.resulted_at)>Date.parse(started.resulted_at));
  assert.equal(record.followups.length,2);
});

test('MCRC unavailable vital signs do not cite later colonoscopy, pathology or staging evidence',()=>{
  const record=byId('SYN-CASE-MCRC-00010');
  const vitals=record.notes[0].sections.find(section=>section.section_code==='vitals');
  assert.equal(vitals.state,'unavailable');
  assert.deepEqual(vitals.evidence_refs,[]);
  assert.ok(vitals.exception_reason);
});

test('plan may cite a previously collected culture while its final result is pending',()=>{
  const record=clone(byId('SYN-CASE-DKA-PYELO-BACTEREMIA-0003'));
  const note=record.notes.find(item=>item.note_id==='dka-note-01');
  const plan=note.sections.find(section=>section.section_code==='plan');
  assert.ok(plan.evidence_refs.includes('dka-cultures-01'));
  assert.ok(Date.parse(record.evidence.find(item=>item.evidence_id==='dka-cultures-01').collected_at)<=Date.parse(note.authored_at));
  assert.ok(Date.parse(record.evidence.find(item=>item.evidence_id==='dka-cultures-01').resulted_at)>Date.parse(note.authored_at));
  const result=validateCaseCorpus([record],schema);
  assert.equal(codes(result).has('NOTE_CITES_FUTURE_EVIDENCE'),false);
});

test('plan cannot state a final culture result that was not available when written',()=>{
  const record=clone(byId('SYN-CASE-DKA-PYELO-BACTEREMIA-0003'));
  const note=record.notes.find(item=>item.note_id==='dka-note-01');
  const plan=note.sections.find(section=>section.section_code==='plan');
  plan.content += ' El cultivo definitivo fue positivo para Escherichia coli y el antibiograma confirma sensibilidad.';
  const result=validateCaseCorpus([record],schema);
  assert.ok(codes(result).has('NOTE_CITES_FUTURE_EVIDENCE'));
});

test('neonatal sepsis case separates pending cultures from final GBS identification and preserves neuro-audiology follow-up',()=>{
  const record=byId('SYN-CASE-NEONATAL-SEPSIS-MENINGITIS-0014');
  const initial=record.notes.find(note=>note.note_id==='neo-note-01');
  const final=record.notes.find(note=>note.note_id==='neo-note-02');
  const blood=record.evidence.find(item=>item.evidence_id==='neo-blood-culture-14');
  assert.ok(Date.parse(blood.collected_at)<Date.parse(initial.authored_at));
  assert.ok(Date.parse(blood.resulted_at)>Date.parse(initial.authored_at));
  assert.equal(initial.rendered_narrative.includes('Streptococcus agalactiae'),false);
  assert.ok(final.rendered_narrative.includes('Streptococcus agalactiae'));
  assert.ok(record.evidence.some(item=>item.evidence_id==='neo-eeg-14'));
  assert.ok(record.evidence.some(item=>item.evidence_id==='neo-hearing-14'));
  assert.equal(record.followups.length,2);
});

test('MDR-TB case does not classify multidrug resistance before isoniazid resistance is available',()=>{
  const record=byId('SYN-CASE-TB-MDR-PULMONARY-0015');
  const initial=record.notes.find(note=>note.note_id==='tb-note-01');
  const problem=record.problem_list.find(item=>item.problem_id==='tb-mdr-15');
  const lpa=record.evidence.find(item=>item.evidence_id==='tb-lineprobe-15');
  assert.equal(/tuberculosis multidrogorresistente/i.test(initial.rendered_narrative),false);
  assert.ok(Date.parse(problem.first_recorded_at)>=Date.parse(lpa.resulted_at));
  assert.ok(record.evidence.some(item=>item.evidence_id==='tb-culture-dst-15'));
  assert.ok(record.followups.length>=2);
});

test('polytrauma case links hemorrhagic physiology to anatomical source control and rehabilitation',()=>{
  const record=byId('SYN-CASE-POLYTRAUMA-SPLENIC-PELVIC-TBI-0016');
  assert.ok(record.evidence.some(item=>item.evidence_id==='trauma-efast-16'));
  assert.ok(record.evidence.some(item=>item.evidence_id==='trauma-embolization-16'));
  assert.ok(record.evidence.some(item=>item.evidence_id==='trauma-head-ct-repeat-16'));
  assert.ok(record.evidence.some(item=>item.evidence_id==='trauma-femur-orif-16'));
  assert.equal(record.followups.length,2);
  assert.ok(record.outcome.limitations.some(item=>item.toLowerCase().includes('consolidación ósea')));
});

test('2025 ACS guideline was available before the February 2026 synthetic STEMI episode',()=>{
  const record=byId('SYN-CASE-ACS-INFERIOR-0005');
  const guideline=record.provenance.source_guidelines.find(item=>item.title.startsWith('2025 ACC/AHA'));
  assert.ok(Date.parse(guideline.version_or_date)<=Date.parse(record.episode.started_at));
  assert.equal(guideline.temporal_role,'available_at_episode');
});

test('clinical guidelines and Mexican regulations use distinct provenance roles',()=>{
  const record=byId('SYN-CASE-POSTPARTUM-HEMORRHAGE-ATONY-0013');
  const who=record.provenance.source_guidelines.find(item=>item.title.startsWith('Consolidated guidelines'));
  const nom=record.provenance.source_guidelines.find(item=>item.title.startsWith('NOM-007'));
  assert.equal(who.temporal_role,'available_at_episode');
  assert.equal(nom.temporal_role,'mexican_regulatory_context');
});

test('problem-list references in temporally audited cases were available by first_recorded_at',()=>{
  const audited=records.filter(record=>record.provenance.problem_reference_temporal_audit==='reviewed');
  const expectedAudited=manifest.records.filter(item=>item.problem_reference_temporal_audit==='reviewed').length;
  assert.equal(audited.length,expectedAudited);
  for(const record of audited){
    const evidence=new Map(record.evidence.map(item=>[item.evidence_id,item]));
    for(const problem of record.problem_list){
      for(const ref of problem.evidence_refs){
        const source=evidence.get(ref);
        assert.ok(source,record.case_id+' '+problem.problem_id+' missing '+ref);
        assert.ok(
          Date.parse(source.resulted_at)<=Date.parse(problem.first_recorded_at),
          record.case_id+' '+problem.problem_id+' cites future evidence '+ref
        );
      }
    }
  }
});

test('validator rejects future evidence in a reviewed problem record',()=>{
  const record=clone(byId('SYN-CASE-STROKE-LVO-0004'));
  const problem=record.problem_list.find(item=>item.problem_id==='stroke-ischemic-04');
  problem.first_recorded_at='2026-01-18T08:10:00Z';
  const result=validateCaseCorpus([record],schema);
  assert.ok(codes(result).has('PROBLEM_CITES_FUTURE_EVIDENCE'));
});

test('older-adult AML preserves culture-result chronology and does not overstate marrow remission',()=>{
  const record=byId('SYN-CASE-AML-IDH-WT-NEUTROPENIC-INFECTION-0017');
  const fever=record.notes.find(note=>note.note_id==='aml-note-03');
  const culture=record.evidence.find(item=>item.evidence_id==='aml-blood-culture-17');
  const marrow=record.evidence.find(item=>item.evidence_id==='aml-response-marrow-17');
  assert.ok(Date.parse(culture.collected_at)<=Date.parse(fever.authored_at));
  assert.ok(Date.parse(culture.resulted_at)>Date.parse(fever.authored_at));
  assert.equal(/Escherichia coli/.test(fever.rendered_narrative),false);
  assert.equal(marrow.raw_data.abnormal_population_by_flow_percent,0.4);
  assert.ok(record.outcome.limitations.some(item=>item.includes('No se incorpora el expediente completo')));
  assert.equal(/remisión completa confirmada/i.test(record.notes.map(note=>note.rendered_narrative).join(' ')),false);
});

test('lupus nephritis case preserves class IV plus V histology and avoids premature formal response labels',()=>{
  const record=byId('SYN-CASE-LUPUS-NEPHRITIS-CLASS-IV-V-0018');
  const biopsy=record.evidence.find(item=>item.evidence_id==='ln-biopsy-18');
  const latest=record.notes.find(note=>note.note_id==='ln-note-04');
  assert.equal(biopsy.raw_data.classification,'Nefritis lúpica ISN/RPS clase IV-G activa con componente clase V.');
  assert.equal(biopsy.raw_data.activity_index,'10/24');
  assert.equal(biopsy.raw_data.chronicity_index,'2/12');
  assert.ok(latest.rendered_narrative.includes('no se afirma remisión completa'));
  assert.ok(record.outcome.limitations.some(item=>item.includes('no equivale a remisión completa')));
});

test('geriatric hip fracture case distinguishes postoperative delirium from baseline dementia and avoids inferring apixaban activity from INR',()=>{
  const record=byId('SYN-CASE-GERIATRIC-HIP-FRACTURE-DELIRIUM-0019');
  const head=record.evidence.find(item=>item.evidence_id==='hip-head-ct-19');
  const delirium=record.evidence.find(item=>item.evidence_id==='hip-delirium-19');
  const initial=record.notes.find(note=>note.note_id==='hip-note-01');
  assert.ok(head.raw_data.impression.includes('Sin evidencia tomográfica de lesión intracraneal aguda'));
  assert.equal(delirium.raw_data.screening_tool,'4AT');
  assert.equal(delirium.raw_data.score,8);
  assert.ok(record.outcome.limitations.some(item=>item.includes('INR no cuantifica')));
  assert.ok(record.outcome.limitations.some(item=>item.includes('no se adjuntan receta, dispensación')));
});

test('nonvariceal ulcer bleed preserves endoscopy and H. pylori result chronology',()=>{
  const record=byId('SYN-CASE-NONVARICEAL-PEPTIC-ULCER-BLEED-ANTICOAG-0020');
  const initial=record.notes.find(note=>note.note_id==='ugib-note-01');
  const endoscopy=record.evidence.find(item=>item.evidence_id==='ugib-endoscopy-20');
  const pathology=record.evidence.find(item=>item.evidence_id==='ugib-pathology-20');
  const endoscopyNote=record.notes.find(note=>note.note_id==='ugib-note-02');
  assert.equal(initial.rendered_narrative.toLowerCase().includes('forrest ii'),false);
  assert.ok(Date.parse(endoscopy.resulted_at)<=Date.parse(endoscopyNote.authored_at));
  assert.ok(Date.parse(pathology.resulted_at)>Date.parse(endoscopyNote.authored_at));
  assert.equal(initial.rendered_narrative.toLowerCase().includes('helicobacter pylori'),false);
  assert.ok(record.followups.some(item=>item.status==='scheduled'));
  assert.ok(record.outcome.limitations.some(item=>item.includes('no prueba cicatrización endoscópica')));
});

test('immune TTP case collects ADAMTS13 before plasma exchange and confirms diagnosis only after result',()=>{
  const record=byId('SYN-CASE-IMMUNE-TTP-ADAMTS13-NEUROCARDIAC-0021');
  const draw=record.evidence.find(item=>item.evidence_id==='ttp-adamts13-draw-21');
  const tpe=record.evidence.find(item=>item.evidence_id==='ttp-tpe-21');
  const result=record.evidence.find(item=>item.evidence_id==='ttp-adamts13-21');
  const initial=record.notes.find(note=>note.note_id==='ttp-note-01');
  const confirmation=record.notes.find(note=>note.note_id==='ttp-note-03');
  assert.ok(Date.parse(draw.collected_at)<Date.parse(tpe.collected_at));
  assert.ok(Date.parse(draw.collected_at)<Date.parse(result.resulted_at));
  assert.ok(Date.parse(result.resulted_at)>Date.parse(initial.authored_at));
  assert.equal(initial.rendered_narrative.includes('3%'),false);
  assert.ok(confirmation.rendered_narrative.includes('3%'));
  assert.equal(result.raw_data.analytes[0].value,3);
});

test('native aortic endocarditis separates blood-culture collection from later MSSA identification',()=>{
  const record=byId('SYN-CASE-NATIVE-AORTIC-VALVE-ENDOCARDITIS-ABSCESS-0022');
  const collection=record.evidence.find(item=>item.evidence_id==='ie-blood-culture-collection-22');
  const culture=record.evidence.find(item=>item.evidence_id==='ie-blood-culture-22');
  const initial=record.notes.find(note=>note.note_id==='ie-note-01');
  const diagnosis=record.notes.find(note=>note.note_id==='ie-note-02');
  const tee=record.evidence.find(item=>item.evidence_id==='ie-tee-22');
  assert.ok(Date.parse(collection.collected_at)<Date.parse(record.evidence.find(item=>item.evidence_id==='ie-antibiotic-22').collected_at));
  assert.ok(Date.parse(culture.resulted_at)>Date.parse(initial.authored_at));
  assert.equal(initial.rendered_narrative.includes('MSSA'),false);
  assert.ok(diagnosis.rendered_narrative.includes('MSSA'));
  assert.ok(tee.raw_data.impression.toLowerCase().includes('absceso periannular'));
  assert.ok(record.evidence.some(item=>item.evidence_id==='ie-valve-culture-22'));
  assert.ok(record.evidence.some(item=>item.evidence_id==='ie-followup-cultures-22'));
});


test('case 0026 preserves problem-list chronology and does not backdate anti-GBM confirmation',()=>{
  const record=byId('SYN-CASE-ANTI-GBM-PULMONARY-RENAL-DAH-RPGN-0026');
  assert.ok(record);
  const evidence=new Map(record.evidence.map(x=>[x.evidence_id,x]));
  for(const problem of record.problem_list) for(const ref of problem.evidence_refs) {
    assert.ok(Date.parse(evidence.get(ref).resulted_at)<=Date.parse(problem.first_recorded_at),problem.problem_id+' cites future evidence '+ref);
  }
  const antibody=evidence.get('gbm-antibody-panel-26');
  assert.ok(Date.parse(record.notes[0].authored_at)<Date.parse(antibody.resulted_at));
  assert.equal(record.notes[0].sections.some(x=>x.evidence_refs.includes('gbm-antibody-panel-26')),false);
  assert.ok(Date.parse(record.notes[2].authored_at)>=Date.parse(antibody.resulted_at));
});


test('case 0027 preserves CAPS evidence, aPL persistence and pre-TPE ADAMTS13 chronology',()=>{
 const record=byId('SYN-CASE-CATASTROPHIC-APS-MULTIORGAN-THROMBOSIS-0027');
 assert.ok(record);
 const evidence=new Map(record.evidence.map(item=>[item.evidence_id,item]));
 for(const problem of record.problem_list) for(const ref of problem.evidence_refs) {
  assert.ok(Date.parse(evidence.get(ref).resulted_at)<=Date.parse(problem.first_recorded_at),problem.problem_id+' cites future evidence '+ref);
 }
 const first=evidence.get('caps-apl-first-27'), repeat=evidence.get('caps-apl-repeat-27');
 const sample=evidence.get('caps-adamts13-sample-27'), plex=evidence.get('caps-plex-first-27');
 const skin=evidence.get('caps-skin-pathology-27'), acute=evidence.get('caps-apl-acute-27');
 assert.ok(Date.parse(repeat.resulted_at)-Date.parse(first.resulted_at)>=84*24*60*60*1000);
 assert.ok(Date.parse(sample.collected_at)<Date.parse(plex.collected_at));
 assert.ok(Date.parse(record.notes[0].authored_at)<Date.parse(acute.resulted_at));
 assert.ok(Date.parse(record.notes[1].authored_at)>=Date.parse(skin.resulted_at));
 assert.equal(record.provenance.problem_reference_temporal_audit,'reviewed');
});
