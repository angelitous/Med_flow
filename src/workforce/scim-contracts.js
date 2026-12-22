export const SCIM_USER_SCHEMA="urn:ietf:params:scim:schemas:core:2.0:User";
export const SCIM_ENTERPRISE_USER_SCHEMA="urn:ietf:params:scim:schemas:extension:enterprise:2.0:User";
export const SCIM_PATCH_SCHEMA="urn:ietf:params:scim:api:messages:2.0:PatchOp";
export const SCIM_LIST_SCHEMA="urn:ietf:params:scim:api:messages:2.0:ListResponse";

function fail(code,message,status=400,scimType="invalidValue"){
  throw Object.assign(new Error(message),{code,status,scimType});
}
function text(value,field,max,{nullable=false}={}){
  if(value==null&&nullable)return null;
  if(typeof value!=="string"||value.trim().length<1||value.trim().length>max)fail("INVALID_SCIM_ATTRIBUTE",field+" must be a non-empty string of at most "+max+" characters");
  if(/[\u0000-\u001f\u007f]/.test(value))fail("INVALID_SCIM_ATTRIBUTE",field+" contains control characters");
  return value.trim();
}
function exactKeys(value,allowed,label){
  if(!value||typeof value!=="object"||Array.isArray(value))fail("INVALID_SCIM_BODY",label+" must be an object");
  for(const key of Object.keys(value))if(!allowed.includes(key))fail("UNSUPPORTED_SCIM_ATTRIBUTE","Unsupported "+label+" attribute: "+key,400,"invalidValue");
}
function schemas(value,expected,label){
  if(!Array.isArray(value)||!value.includes(expected))fail("INVALID_SCIM_SCHEMA",label+" must declare "+expected);
}
function extensionValue(value){
  if(value===undefined)return null;
  exactKeys(value,["department"],"enterprise User extension");
  return value.department==null?null:text(value.department,"department",160,{nullable:true});
}
function readUserFields(body,{create=false}={}){
  exactKeys(body,["schemas","externalId","userName","displayName","name","title","active",SCIM_ENTERPRISE_USER_SCHEMA],"SCIM User");
  schemas(body.schemas,SCIM_USER_SCHEMA,"SCIM User");
  if(create&&body.externalId===undefined)fail("EXTERNAL_ID_REQUIRED","SCIM externalId is required");
  if(create&&body.userName===undefined)fail("USERNAME_REQUIRED","SCIM userName is required");
  const result={};
  for(const [key,field,max] of [["externalId","externalId",256],["userName","userName",256],["displayName","displayName",160],["title","title",160]]){
    if(body[key]!==undefined)result[field]=text(body[key],field,max,{nullable:key==="displayName"||key==="title"});
  }
  if(body.name!==undefined){
    exactKeys(body.name,["givenName","familyName"],"name");
    if(body.name.givenName!==undefined)result.givenName=text(body.name.givenName,"name.givenName",100,{nullable:true});
    if(body.name.familyName!==undefined)result.familyName=text(body.name.familyName,"name.familyName",100,{nullable:true});
  }
  if(body[SCIM_ENTERPRISE_USER_SCHEMA]!==undefined)result.department=extensionValue(body[SCIM_ENTERPRISE_USER_SCHEMA]);
  if(body.active!==undefined){
    if(typeof body.active!=="boolean")fail("INVALID_SCIM_ACTIVE","active must be a boolean");
    result.employmentActive=body.active;
  }else if(create)result.employmentActive=true;
  if(create&&typeof result.employmentActive!=="boolean")fail("INVALID_SCIM_ACTIVE","active must be a boolean");
  return result;
}

export function assertScimUserCreate(body){
  const value=readUserFields(body,{create:true});
  return Object.freeze({
    externalId:value.externalId,
    userName:value.userName,
    displayName:value.displayName??null,
    givenName:value.givenName??null,
    familyName:value.familyName??null,
    jobTitle:value.title??null,
    department:value.department??null,
    employmentActive:value.employmentActive
  });
}

export function applyScimPatch(current,body){
  exactKeys(body,["schemas","Operations"],"SCIM PatchOp");
  schemas(body.schemas,SCIM_PATCH_SCHEMA,"SCIM PatchOp");
  if(!Array.isArray(body.Operations)||body.Operations.length<1||body.Operations.length>20)fail("INVALID_SCIM_PATCH","Operations must contain 1 to 20 items");
  const next={
    externalId:current.external_id,
    userName:current.user_name,
    displayName:current.display_name,
    givenName:current.given_name,
    familyName:current.family_name,
    jobTitle:current.job_title,
    department:current.department,
    employmentActive:current.employment_active
  };
  const apply=(key,value,op)=>{
    const nullable=["displayName","givenName","familyName","jobTitle","department"];
    if(key==="externalId")fail("IMMUTABLE_SCIM_ATTRIBUTE","externalId is immutable",400,"mutability");
    if(key==="employmentActive"){
      if(op==="remove")fail("INVALID_SCIM_PATCH","active cannot be removed");
      if(typeof value!=="boolean")fail("INVALID_SCIM_PATCH","active must be a boolean");
      next.employmentActive=value;return;
    }
    if(!["userName","displayName","givenName","familyName","jobTitle","department"].includes(key))fail("INVALID_SCIM_PATH","Unsupported SCIM patch path",400,"invalidPath");
    if(op==="remove"){
      if(!nullable.includes(key))fail("INVALID_SCIM_PATCH",key+" cannot be removed");
      next[key]=null;return;
    }
    next[key]=text(value,key, key==="userName"?256:key==="givenName"||key==="familyName"?100:160,{nullable:nullable.includes(key)});
  };
  for(const operation of body.Operations){
    exactKeys(operation,["op","path","value"],"PatchOp operation");
    const op=typeof operation.op==="string"?operation.op.toLowerCase():"";
    if(!["add","replace","remove"].includes(op))fail("INVALID_SCIM_PATCH","Only add, replace and remove are supported");
    if(operation.path){
      const path=String(operation.path).toLowerCase();
      const paths={
        externalid:"externalId",username:"userName",displayname:"displayName",title:"jobTitle",
        active:"employmentActive","name.givenname":"givenName","name.familyname":"familyName",
        [(SCIM_ENTERPRISE_USER_SCHEMA+":department").toLowerCase()]:"department"
      };
      const key=paths[path];
      if(!key)fail("INVALID_SCIM_PATH","Unsupported SCIM patch path",400,"invalidPath");
      apply(key,operation.value,op);
    }else{
      if(op==="remove")fail("INVALID_SCIM_PATCH","A path is required for remove");
      const partial=operation.value;
      exactKeys(partial,["userName","displayName","title","active","name",SCIM_ENTERPRISE_USER_SCHEMA],"PatchOp value");
      if(partial.userName!==undefined)apply("userName",partial.userName,op);
      if(partial.displayName!==undefined)apply("displayName",partial.displayName,op);
      if(partial.title!==undefined)apply("jobTitle",partial.title,op);
      if(partial.active!==undefined)apply("employmentActive",partial.active,op);
      if(partial.name!==undefined){
        exactKeys(partial.name,["givenName","familyName"],"name");
        if(partial.name.givenName!==undefined)apply("givenName",partial.name.givenName,op);
        if(partial.name.familyName!==undefined)apply("familyName",partial.name.familyName,op);
      }
      if(partial[SCIM_ENTERPRISE_USER_SCHEMA]!==undefined){
        const department=extensionValue(partial[SCIM_ENTERPRISE_USER_SCHEMA]);
        if(department!==null)apply("department",department,op);else next.department=null;
      }
    }
  }
  return Object.freeze(next);
}

export function scimUserResource(profile,baseUrl){
  const id=profile.id;
  const location=new URL("/scim/v2/Users/"+encodeURIComponent(id),baseUrl).toString();
  const etag='"'+profile.record_version+"-"+String(profile.last_payload_sha256).slice(0,12)+'"';
  const resource={
    schemas:[SCIM_USER_SCHEMA,SCIM_ENTERPRISE_USER_SCHEMA],
    id,
    externalId:profile.external_id,
    userName:profile.user_name,
    active:profile.employment_active,
    meta:{
      resourceType:"User",
      created:new Date(profile.created_at).toISOString(),
      lastModified:new Date(profile.updated_at).toISOString(),
      version:etag,
      location
    }
  };
  if(profile.display_name)resource.displayName=profile.display_name;
  if(profile.given_name||profile.family_name){
    resource.name={};
    if(profile.given_name)resource.name.givenName=profile.given_name;
    if(profile.family_name)resource.name.familyName=profile.family_name;
  }
  if(profile.job_title)resource.title=profile.job_title;
  if(profile.department)resource[SCIM_ENTERPRISE_USER_SCHEMA]={department:profile.department};
  return {resource,etag,location};
}

export function parseScimUserFilter(filter){
  if(!filter)return null;
  if(typeof filter!=="string"||filter.length>512)fail("INVALID_FILTER","SCIM filter is invalid");
  const match=/^(externalId|userName)\s+eq\s+"([^"\\]{1,256})"$/i.exec(filter.trim());
  if(!match)fail("UNSUPPORTED_FILTER","Only externalId eq and userName eq filters are supported",400,"invalidFilter");
  return {attribute:match[1].toLowerCase()==="externalid"?"external_id":"user_name",value:match[2]};
}
