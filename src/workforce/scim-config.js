import {createHash,timingSafeEqual} from "node:crypto";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONNECTOR_ID=/^[a-z][a-z0-9_-]{2,63}$/;
const SHA256=/^[a-f0-9]{64}$/;

function fail(message){throw new TypeError(message);}
function exactKeys(value,allowed,label){
  if(!value||typeof value!=="object"||Array.isArray(value))fail(label+" must be an object");
  for(const key of Object.keys(value))if(!allowed.includes(key))fail(label+" contains unsupported field: "+key);
}

export function loadScimConnectorConfig(env=process.env){
  const raw=typeof env.MEDFLOW_SCIM_CONNECTORS_JSON==="string"?env.MEDFLOW_SCIM_CONNECTORS_JSON.trim():"";
  if(!raw)return Object.freeze([]);
  let parsed;
  try{parsed=JSON.parse(raw);}catch{fail("MEDFLOW_SCIM_CONNECTORS_JSON must be valid JSON");}
  exactKeys(parsed,["version","connectors"],"SCIM connector configuration");
  if(parsed.version!==1||!Array.isArray(parsed.connectors)||parsed.connectors.length>64){
    fail("SCIM connector configuration requires version 1 and 0 to 64 connectors");
  }
  const ids=new Set();
  const connectors=parsed.connectors.map((item,index)=>{
    exactKeys(item,["id","tenant_id","facility_id","token_sha256","previous_token_sha256"],"SCIM connector "+index);
    if(typeof item.id!=="string"||!CONNECTOR_ID.test(item.id)||ids.has(item.id))fail("SCIM connector id is invalid or duplicated");
    ids.add(item.id);
    if(typeof item.tenant_id!=="string"||!UUID.test(item.tenant_id)||typeof item.facility_id!=="string"||!UUID.test(item.facility_id)){
      fail("SCIM connector tenant_id and facility_id must be UUIDs");
    }
    if(typeof item.token_sha256!=="string"||!SHA256.test(item.token_sha256))fail("SCIM connector token_sha256 must be a lowercase SHA-256 digest");
    const previous=item.previous_token_sha256??null;
    if(previous!==null&&(typeof previous!=="string"||!SHA256.test(previous)||previous===item.token_sha256)){
      fail("SCIM previous_token_sha256 must be a different SHA-256 digest or null");
    }
    return Object.freeze({
      id:item.id,
      tenantId:item.tenant_id.toLowerCase(),
      facilityId:item.facility_id.toLowerCase(),
      tokenDigests:Object.freeze([item.token_sha256,...(previous?[previous]:[])])
    });
  });
  return Object.freeze(connectors);
}

export function authenticateScimConnector(headers,connectors){
  const connectorId=headers?.["x-medflow-scim-connector"];
  const authorization=headers?.authorization;
  if(typeof connectorId!=="string"||!CONNECTOR_ID.test(connectorId)||typeof authorization!=="string"){
    throw Object.assign(new Error("SCIM connector authentication is required"),{status:401,code:"UNAUTHENTICATED"});
  }
  const match=/^Bearer ([A-Za-z0-9._~-]{32,512})$/i.exec(authorization);
  if(!match)throw Object.assign(new Error("SCIM connector authentication is required"),{status:401,code:"UNAUTHENTICATED"});
  const connector=connectors.find(item=>item.id===connectorId);
  if(!connector)throw Object.assign(new Error("SCIM connector authentication failed"),{status:401,code:"UNAUTHENTICATED"});
  const digest=createHash("sha256").update(match[1],"utf8").digest();
  let accepted=false;
  for(const candidate of connector.tokenDigests){
    const expected=Buffer.from(candidate,"hex");
    accepted=timingSafeEqual(digest,expected)||accepted;
  }
  if(!accepted)throw Object.assign(new Error("SCIM connector authentication failed"),{status:401,code:"UNAUTHENTICATED"});
  return connector;
}
