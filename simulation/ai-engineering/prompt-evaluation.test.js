import test from "node:test";
import assert from "node:assert/strict";
import { evaluateDataset, selectCandidate, validateDataset } from "./prompt-evaluation.js";
const base={schemaVersion:"medflow.prompt-eval.v1",experimentId:"EXP-AI-PROMPT-001",promptVersion:"prompt-v1",modelVersion:"synthetic-stub-0.1",split:"dev",cases:[
{caseId:"A",expectedFields:{unit:"Admissions",status:"pending"},actualFields:{unit:"Admissions",status:"pending"},expectedAbstain:false,actualAbstain:false,schemaValid:true},
{caseId:"B",expectedFields:{unit:"Records"},actualFields:{},expectedAbstain:false,actualAbstain:false,schemaValid:true},
{caseId:"C",expectedFields:{destination:"Pharmacy"},actualFields:{destination:"Pharmacy",medication:"UNSUPPORTED-CANARY"},expectedAbstain:false,actualAbstain:false,schemaValid:true},
{caseId:"D",expectedFields:{unit:"Nursing"},actualFields:{unit:"Billing"},expectedAbstain:false,actualAbstain:false,schemaValid:false},
{caseId:"E",expectedFields:{},actualFields:{},expectedAbstain:true,actualAbstain:true,schemaValid:true}]};
test("accepts well-formed synthetic dataset",()=>assert.deepEqual(validateDataset(base),[]));
test("rejects duplicate case IDs",()=>{const d=structuredClone(base);d.cases[1].caseId="A";assert.ok(validateDataset(d).some(e=>e.includes("duplicate caseId")));});
test("rejects non-scalar field values",()=>{const d=structuredClone(base);d.cases[0].actualFields.unit={value:"Admissions"};assert.ok(validateDataset(d).some(e=>e.includes("must be scalar or null")));});
test("computes field, omission, invention, schema and abstention metrics",()=>{const r=evaluateDataset(base);assert.equal(r.caseCount,5);assert.equal(r.counts.truePositiveFields,3);assert.equal(r.counts.falsePositiveFields,2);assert.equal(r.counts.falseNegativeFields,2);assert.equal(r.counts.omittedFields,1);assert.equal(r.counts.inventedFields,1);assert.equal(r.counts.schemaValidCases,4);assert.equal(r.counts.correctAbstentions,1);assert.equal(r.metrics.fieldPrecision,.6);assert.equal(r.metrics.fieldRecall,.6);assert.equal(r.metrics.omissionRate,.2);assert.equal(r.metrics.inventedFieldRate,.2);assert.equal(r.metrics.schemaValidRate,.8);assert.equal(r.metrics.abstentionAccuracy,1);});
test("schema-invalid response cannot count as exact case match",()=>{const d=structuredClone(base);d.cases[0].schemaValid=false;assert.equal(evaluateDataset(d).metrics.exactCaseMatchRate,.2);});
test("blocks test split during optimization",()=>{const d=structuredClone(base);d.split="test";assert.throws(()=>evaluateDataset(d,{mode:"optimize"}),/Locked test split/);});
test("requires test split for final evaluation",()=>{assert.throws(()=>evaluateDataset(base,{mode:"final"}),/requires the locked test split/);const d=structuredClone(base);d.split="test";assert.equal(evaluateDataset(d,{mode:"final"}).split,"test");});
test("candidate selector rejects test reports",()=>{const dev=evaluateDataset(base);assert.throws(()=>selectCandidate([dev,{...dev,split:"test"}],{minimumFieldF1:.5,minimumSchemaValidRate:.8,maximumInventedFieldRate:.2}),/development reports only/);});
test("requires explicit preregistered gates",()=>assert.throws(()=>selectCandidate([evaluateDataset(base)],{}),/preregistered gate/));
test("returns null if hard gates fail",()=>assert.equal(selectCandidate([evaluateDataset(base)],{minimumFieldF1:.9,minimumSchemaValidRate:1,maximumInventedFieldRate:0}),null));
test("selects highest eligible candidate deterministically",()=>{const low=evaluateDataset(base),high={...low,promptVersion:"prompt-v2",metrics:{...low.metrics,fieldF1:.9,exactCaseMatchRate:.8}};assert.equal(selectCandidate([low,high],{minimumFieldF1:.4,minimumSchemaValidRate:.8,maximumInventedFieldRate:.2}).promptVersion,"prompt-v2");});
test("does not treat inherited object properties as extracted fields",()=>{const d=structuredClone(base);d.cases=[{caseId:"PROTO",expectedFields:{toString:"literal"},actualFields:{},expectedAbstain:false,actualAbstain:false,schemaValid:true}];const r=evaluateDataset(d);assert.equal(r.counts.omittedFields,1);assert.equal(r.metrics.fieldRecall,0);});
test("rejects non-finite optimization thresholds",()=>{const dev=evaluateDataset(base);assert.throws(()=>selectCandidate([dev],{minimumFieldF1:Number.NaN,minimumSchemaValidRate:.8,maximumInventedFieldRate:.2}),/preregistered gate/);});
