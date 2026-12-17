import test from "node:test";
import assert from "node:assert/strict";
import {assertRole,assertTaskPatch,MODULES,ROLES} from "../../src/contracts/v1.js";
test("all user profiles have explicit workspace module sets",()=>{assert.equal(ROLES.length,8);for(const role of ROLES)assert.ok(MODULES[role].includes("overview"));});
test("unknown role fails closed",()=>{assert.throws(()=>assertRole("root"),/Rol no permitido/);});
test("task patch rejects unknown fields",()=>{assert.throws(()=>assertTaskPatch({status:"completed",patient_id:"p1"}),/Campo no permitido/);});
test("task patch only accepts declared states and bounded notes",()=>{assert.deepEqual(assertTaskPatch({status:"in_progress",note:"reviewed"}),{status:"in_progress",note:"reviewed"});assert.throws(()=>assertTaskPatch({status:"approved"}),/Estado de tarea inválido/);assert.throws(()=>assertTaskPatch({status:"open",note:"x".repeat(501)}),/Nota inválida/);});
