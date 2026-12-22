import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {once} from "node:events";
import {createHash} from "node:crypto";
import {createScimV2Handler} from "../../src/workforce/scim-http-handler.js";

const token="medflow-scim-http-token-0123456789-abcdefghijklmnopqrstuvwxyz";
const digest=createHash("sha256").update(token).digest("hex");
const connector={id:"hr-test",tenantId:"11111111-1111-4111-8111-111111111111",facilityId:"22222222-2222-4222-8222-222222222222",tokenDigests:[digest]};

async function start(t,handler){
  const server=createServer((req,res)=>void handler(req,res,new URL(req.url,"http://127.0.0.1")));
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  return "http://127.0.0.1:"+server.address().port;
}

test("SCIM v2 discovery reports the limited User service-provider profile",async t=>{
  const handler=createScimV2Handler({pool:null,connectors:[connector],publicOrigin:"https://medflow.example.test"});
  const base=await start(t,handler);
  const response=await fetch(base+"/scim/v2/ServiceProviderConfig");
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.patch.supported,true);
  assert.equal(body.bulk.supported,false);
  assert.equal(body.etag.supported,true);
  assert.equal(response.headers.get("content-type"),"application/scim+json; charset=utf-8");
  const resourceTypesResponse=await fetch(base+"/scim/v2/ResourceTypes");
  assert.equal(resourceTypesResponse.status,200);
  assert.equal((await resourceTypesResponse.json()).Resources[0].id,"User");
});
test("SCIM User requests reject absent, malformed and wrong connector bearer credentials",async t=>{
  const handler=createScimV2Handler({pool:null,connectors:[connector],publicOrigin:"https://medflow.example.test"});
  const base=await start(t,handler);
  const url=base+"/scim/v2/Users";
  const attempts=[
    {},
    {authorization:"Basic "+token,"x-medflow-scim-connector":"hr-test"},
    {authorization:"Bearer incorrect-token-value-0123456789","x-medflow-scim-connector":"hr-test"},
    {authorization:"Bearer "+token,"x-medflow-scim-connector":"unknown"}
  ];
  for(const headers of attempts){
    const response=await fetch(url,{headers});
    assert.equal(response.status,401);
    assert.equal(response.headers.get("www-authenticate"),'Bearer realm="MEDFLOW SCIM"');
  }
});
test("SCIM discovery does not require the public origin when no connector is enabled",async t=>{
  const handler=createScimV2Handler({pool:null,connectors:[]});
  const base=await start(t,handler);
  const response=await fetch(base+"/scim/v2/Users");
  assert.equal(response.status,503);
});
