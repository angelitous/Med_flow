import test from "node:test";
import assert from "node:assert/strict";
import {
  PISET_ANALYTICS_OBSERVATION_LIMIT,
  assertPisetAnalyticsObservationLimit
} from "../../src/piset/repository.js";

test("PISET analytics accepts datasets at or below the configured synchronous limit",()=>{
 const rows=Array.from({length:3},(_,index)=>({id:index+1}));
 assert.equal(PISET_ANALYTICS_OBSERVATION_LIMIT,50000);
 assert.deepEqual(assertPisetAnalyticsObservationLimit(rows,3),rows);
 assert.deepEqual(assertPisetAnalyticsObservationLimit(rows,4),rows);
});
test("PISET analytics fails closed rather than returning partial results above the limit",()=>{
 const rows=Array.from({length:4},(_,index)=>({id:index+1}));
 assert.throws(
  ()=>assertPisetAnalyticsObservationLimit(rows,3),
  error=>error.status===503&&error.code==="ANALYTICS_ROW_LIMIT_EXCEEDED"
 );
});
test("PISET analytics rejects invalid limit arguments",()=>{
 assert.throws(()=>assertPisetAnalyticsObservationLimit({},10),TypeError);
 assert.throws(()=>assertPisetAnalyticsObservationLimit([],0),TypeError);
 assert.throws(()=>assertPisetAnalyticsObservationLimit([],1.5),TypeError);
});
