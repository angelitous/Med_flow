import {randomUUID} from "node:crypto";
import {authenticateScimConnector} from "./scim-config.js";
import {
  SCIM_USER_SCHEMA,SCIM_ENTERPRISE_USER_SCHEMA,SCIM_LIST_SCHEMA,
  assertScimUserCreate,applyScimPatch,scimUserResource,parseScimUserFilter
} from "./scim-contracts.js";
import {createScimUser,getScimUser,listScimUsers,patchScimUser,deleteScimUser} from "./scim-repository.js";

const SCIM_ERROR_SCHEMA="urn:ietf:params:scim:api:messages:2.0:Error";
const USER_PATH=/^\/scim\/v2\/Users(?:\/([0-9a-f-]{36}))?$/i;
const MAX_BODY_BYTES=65536;

function statusError(error){
  if(Number.isInteger(error?.status)&&error.status>=400&&error.status<=599)return error.status;
  if(error instanceof URIError)return 400;
  return 500;
}
function send(res,status,body,headers={}){
  res.writeHead(status,{
    "content-type":"application/scim+json; charset=utf-8",
    "cache-control":"no-store",
    "x-content-type-options":"nosniff",
    "referrer-policy":"no-referrer",
    ...headers
  });
  if(status===204)return res.end();
  return res.end(JSON.stringify(body));
}
function errorBody(error,status){
  return {
    schemas:[SCIM_ERROR_SCHEMA],
    status:String(status),
    ...(error?.scimType?{scimType:error.scimType}:{}),
    detail:status>=500?"SCIM request failed":String(error?.message||"SCIM request failed")
  };
}
async function readScimBody(req){
  const contentType=String(req.headers["content-type"]||"").toLowerCase();
  if(!/^application\/scim\+json(?:\s*;|$)/.test(contentType)){
    throw Object.assign(new Error("Content-Type application/scim+json is required"),{status:415,scimType:"invalidSyntax"});
  }
  const chunks=[];
  let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    if(size>MAX_BODY_BYTES)throw Object.assign(new Error("SCIM payload exceeds 65536 bytes"),{status:413});
    chunks.push(chunk);
  }
  try{
    const body=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if(!body||typeof body!=="object"||Array.isArray(body))throw new Error("object required");
    return body;
  }catch{
    throw Object.assign(new Error("SCIM payload must be a valid JSON object"),{status:400,scimType:"invalidSyntax"});
  }
}
function assertPublicOrigin(value){
  let url;
  try{url=new URL(value);}catch{throw new TypeError("MEDFLOW_PUBLIC_ORIGIN must be an absolute HTTPS origin");}
  if(url.protocol!=="https:"||url.username||url.password||url.pathname!=="/"||url.search||url.hash){
    throw new TypeError("MEDFLOW_PUBLIC_ORIGIN must be an HTTPS origin without path, query or fragment");
  }
  return url.origin;
}
function scimListResponse(result,origin){
  return {
    schemas:[SCIM_LIST_SCHEMA],
    totalResults:result.totalResults,
    startIndex:result.startIndex,
    itemsPerPage:result.itemsPerPage,
    Resources:result.Resources.map(profile=>scimUserResource(profile,origin).resource)
  };
}
const serviceProviderConfig=Object.freeze({
  schemas:["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
  patch:{supported:true},
  bulk:{supported:false,maxOperations:0,maxPayloadSize:0},
  filter:{supported:true,maxResults:200},
  changePassword:{supported:false},
  sort:{supported:false},
  etag:{supported:true},
  authenticationSchemes:[{
    type:"oauthbearertoken",
    name:"MEDFLOW SCIM connector bearer token",
    description:"Connector-scoped high-entropy bearer token over TLS",
    primary:true
  }]
});
const resourceTypes=Object.freeze({
  schemas:["urn:ietf:params:scim:schemas:core:2.0:ResourceType"],
  Resources:[{
    schemas:["urn:ietf:params:scim:schemas:core:2.0:ResourceType"],
    id:"User",
    name:"User",
    endpoint:"/Users",
    description:"Workforce lifecycle observation; does not provision an identity or authorization grant",
    schema:SCIM_USER_SCHEMA,
    schemaExtensions:[{schema:SCIM_ENTERPRISE_USER_SCHEMA,required:false}]
  }]
});
const schemas=Object.freeze({
  schemas:["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
  totalResults:2,
  startIndex:1,
  itemsPerPage:2,
  Resources:[
    {schemas:["urn:ietf:params:scim:schemas:core:2.0:Schema"],id:SCIM_USER_SCHEMA,name:"User",description:"Supported SCIM User subset",attributes:[
      {name:"externalId",type:"string",multiValued:false,required:true,caseExact:false,mutability:"readWrite",returned:"default",uniqueness:"server"},
      {name:"userName",type:"string",multiValued:false,required:true,caseExact:false,mutability:"readWrite",returned:"default",uniqueness:"none"},
      {name:"displayName",type:"string",multiValued:false,required:false,caseExact:false,mutability:"readWrite",returned:"default"},
      {name:"name",type:"complex",multiValued:false,required:false,mutability:"readWrite",returned:"default",subAttributes:[
        {name:"givenName",type:"string",multiValued:false,required:false,caseExact:false,mutability:"readWrite",returned:"default"},
        {name:"familyName",type:"string",multiValued:false,required:false,caseExact:false,mutability:"readWrite",returned:"default"}
      ]},
      {name:"active",type:"boolean",multiValued:false,required:false,mutability:"readWrite",returned:"default"},
      {name:"title",type:"string",multiValued:false,required:false,mutability:"readWrite",returned:"default"}
    ]},
    {schemas:["urn:ietf:params:scim:schemas:core:2.0:Schema"],id:SCIM_ENTERPRISE_USER_SCHEMA,name:"EnterpriseUser",description:"Supported department attribute",attributes:[
      {name:"department",type:"string",multiValued:false,required:false,mutability:"readWrite",returned:"default"}
    ]}
  ]
});

export function createScimV2Handler({pool,connectors=[],publicOrigin}){
  const origin=connectors.length?assertPublicOrigin(publicOrigin):null;
  return async function handleScimV2(req,res,url){
    if(!url.pathname.startsWith("/scim/v2"))return false;
    const traceId=typeof req.headers["x-correlation-id"]==="string"&&req.headers["x-correlation-id"].length<=128
      ?req.headers["x-correlation-id"]:randomUUID();
    try{
      if(!connectors.length)return send(res,503,{schemas:[SCIM_ERROR_SCHEMA],status:"503",detail:"SCIM connector provisioning is not configured"},{ "x-correlation-id":traceId }),true;
      if(req.method==="GET"&&url.pathname==="/scim/v2/ServiceProviderConfig"){
        return send(res,200,serviceProviderConfig,{"x-correlation-id":traceId}),true;
      }
      if(req.method==="GET"&&url.pathname==="/scim/v2/ResourceTypes"){
        return send(res,200,resourceTypes,{"x-correlation-id":traceId}),true;
      }
      if(req.method==="GET"&&url.pathname==="/scim/v2/Schemas"){
        return send(res,200,schemas,{"x-correlation-id":traceId}),true;
      }
      const match=url.pathname.match(USER_PATH);
      if(!match)return send(res,404,errorBody({message:"SCIM endpoint not found"},404),{"x-correlation-id":traceId}),true;
      let connector;
      try{connector=authenticateScimConnector(req.headers,connectors);}
      catch(error){
        return send(res,401,errorBody(error,401),{"www-authenticate":'Bearer realm="MEDFLOW SCIM"',"x-correlation-id":traceId}),true;
      }
      if(!pool)return send(res,503,errorBody({message:"SCIM persistence is unavailable"},503),{"x-correlation-id":traceId}),true;
      const profileId=match[1]??null;
      if(req.method==="POST"&&!profileId){
        const body=await readScimBody(req);
        const command=assertScimUserCreate(body);
        const profile=await createScimUser(pool,connector,command,{idempotencyKey:req.headers["idempotency-key"],correlationId:traceId});
        const result=scimUserResource(profile,origin);
        return send(res,profile.replayed?200:201,result.resource,{location:result.location,etag:result.etag,"x-correlation-id":traceId}),true;
      }
      if(req.method==="GET"&&!profileId){
        const filter=parseScimUserFilter(url.searchParams.get("filter"));
        const startIndex=Number(url.searchParams.get("startIndex")??1);
        const count=Number(url.searchParams.get("count")??100);
        const result=await listScimUsers(pool,connector,{filter,startIndex,count});
        return send(res,200,scimListResponse(result,origin),{"x-correlation-id":traceId}),true;
      }
      if(req.method==="GET"&&profileId){
        const profile=await getScimUser(pool,connector,profileId);
        const result=scimUserResource(profile,origin);
        return send(res,200,result.resource,{etag:result.etag,"x-correlation-id":traceId}),true;
      }
      if((req.method==="PATCH"||req.method==="DELETE")&&profileId){
        const ifMatch=typeof req.headers["if-match"]==="string"?req.headers["if-match"]:null;
        if(!ifMatch)throw Object.assign(new Error("If-Match with the current MEDFLOW ETag is required for SCIM updates"),{status:428,scimType:"invalidValue"});
        const current=await getScimUser(pool,connector,profileId);
        if(req.method==="DELETE"){
          await deleteScimUser(pool,connector,profileId,{idempotencyKey:req.headers["idempotency-key"],ifMatch});
          return send(res,204,null,{"x-correlation-id":traceId}),true;
        }
        const body=await readScimBody(req);
        const next=applyScimPatch(current,body);
        const profile=await patchScimUser(pool,connector,profileId,next,{requestBody:body,idempotencyKey:req.headers["idempotency-key"],ifMatch});
        const result=scimUserResource(profile,origin);
        return send(res,200,result.resource,{etag:result.etag,location:result.location,"x-correlation-id":traceId}),true;
      }
      return send(res,405,errorBody({message:"HTTP method not supported for this SCIM resource"},405),{"allow":profileId?"GET, PATCH, DELETE":"GET, POST","x-correlation-id":traceId}),true;
    }catch(error){
      const status=statusError(error);
      const body=errorBody(error,status);
      return send(res,status,body,{"x-correlation-id":traceId}),true;
    }
  };
}
