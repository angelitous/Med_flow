import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {authenticateScimConnector,loadScimConnectorConfig} from "../../src/workforce/scim-config.js";

const tenant="11111111-1111-4111-8111-111111111111";
const facility="22222222-2222-4222-8222-222222222222";
const token="medflow-scim-test-token-0123456789-abcdefghijklmnopqrstuvwxyz";
const digest=createHash("sha256").update(token).digest("hex");
const configuration={version:1,connectors:[{id:"hr-test",tenant_id:tenant,facility_id:facility,token_sha256:digest}]};

test("SCIM connector config is disabled when no trusted connectors are provisioned",()=>{
  assert.deepEqual(loadScimConnectorConfig({}),[]);
  assert.deepEqual(loadScimConnectorConfig({MEDFLOW_SCIM_CONNECTORS_JSON:JSON.stringify({version:1,connectors:[]})}),[]);
});
test("SCIM connector config binds an id to exactly one tenant and facility",()=>{
  const [connector]=loadScimConnectorConfig({MEDFLOW_SCIM_CONNECTORS_JSON:JSON.stringify(configuration)});
  assert.equal(connector.id,"hr-test");
  assert.equal(connector.tenantId,tenant);
  assert.equal(connector.facilityId,facility);
  assert.equal(connector.tokenDigests.length,1);
  assert.equal(Object.isFrozen(connector),true);
});
test("SCIM connector accepts only a matching bearer secret and connector selector",()=>{
  const [connector]=loadScimConnectorConfig({MEDFLOW_SCIM_CONNECTORS_JSON:JSON.stringify(configuration)});
  assert.equal(authenticateScimConnector({"x-medflow-scim-connector":"hr-test",authorization:"Bearer "+token},[connector]),connector);
  for(const headers of [
    {"x-medflow-scim-connector":"hr-test",authorization:"Bearer invalid-token-value"},
    {"x-medflow-scim-connector":"unknown",authorization:"Bearer "+token},
    {"x-medflow-scim-connector":"hr-test"},
    {"x-medflow-scim-connector":"hr-test",authorization:"Basic "+token}
  ]){
    assert.throws(()=>authenticateScimConnector(headers,[connector]),e=>e.status===401);
  }
});
test("SCIM connector supports current and previous digest during controlled token rotation",()=>{
  const previous="a".repeat(64);
  const [connector]=loadScimConnectorConfig({MEDFLOW_SCIM_CONNECTORS_JSON:JSON.stringify({
    version:1,connectors:[{id:"hr-test",tenant_id:tenant,facility_id:facility,token_sha256:digest,previous_token_sha256:previous}]
  })});
  assert.equal(authenticateScimConnector({"x-medflow-scim-connector":"hr-test",authorization:"Bearer "+token},[connector]).id,"hr-test");
  const priorToken="old-token-0123456789-abcdefghijklmnopqrstuvwxyz-ABCDEFGH";
  const priorHash=createHash("sha256").update(priorToken).digest("hex");
  const [priorConnector]=loadScimConnectorConfig({MEDFLOW_SCIM_CONNECTORS_JSON:JSON.stringify({
    version:1,connectors:[{id:"hr-test",tenant_id:tenant,facility_id:facility,token_sha256:digest,previous_token_sha256:priorHash}]
  })});
  assert.equal(authenticateScimConnector({"x-medflow-scim-connector":"hr-test",authorization:"Bearer "+priorToken},[priorConnector]).id,"hr-test");
});
test("SCIM connector config rejects plaintext tokens, duplicate IDs, invalid scopes and malformed digests",()=>{
  assert.throws(()=>loadScimConnectorConfig({MEDFLOW_SCIM_CONNECTORS_JSON:JSON.stringify({version:1,connectors:[{id:"hr-test",tenant_id:tenant,facility_id:facility,token:token}]})}),/unsupported field/);
  assert.throws(()=>loadScimConnectorConfig({MEDFLOW_SCIM_CONNECTORS_JSON:JSON.stringify({version:1,connectors:[{id:"hr-test",tenant_id:tenant,facility_id:facility,token_sha256:digest},{id:"hr-test",tenant_id:tenant,facility_id:facility,token_sha256:digest}]})}),/duplicated/);
  assert.throws(()=>loadScimConnectorConfig({MEDFLOW_SCIM_CONNECTORS_JSON:JSON.stringify({version:1,connectors:[{id:"hr-test",tenant_id:"bad",facility_id:facility,token_sha256:digest}]})}),/UUIDs/);
  assert.throws(()=>loadScimConnectorConfig({MEDFLOW_SCIM_CONNECTORS_JSON:JSON.stringify({version:1,connectors:[{id:"hr-test",tenant_id:tenant,facility_id:facility,token_sha256:"not-a-hash"}]})}),/SHA-256 digest/);
});
