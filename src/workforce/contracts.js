const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SERVICE_TYPES=new Set(["clinical","diagnostic","therapeutic","administrative","operational","governance","research","digital"]);
const WORKFORCE_ROLES=new Set(["medical_intern","resident","attending_physician","nurse","nursing_supervisor","porter","laboratory_professional","imaging_professional","pharmacist","patient_access","social_worker","operations_coordinator"]);
const SUSPENSION_REASONS=new Set(["reassignment","employment_change","credential_expired","security_review","administrative_hold","other"]);
function fail(code,message,status=400){throw Object.assign(new Error(message),{code,status});}
function exactKeys(value,allowed){if(!value||typeof value!=="object"||Array.isArray(value))fail("INVALID_BODY","A JSON object is required");for(const key of Object.keys(value))if(!allowed.includes(key))fail("UNKNOWN_FIELD","Unsupported field: "+key);}
function textField(value,field,max=160){if(typeof value!=="string"||value.trim().length<2||value.trim().length>max)fail("INVALID_"+field.toUpperCase(),field+" must contain 2 to "+max+" characters");return value.trim();}
function iso(value,field){if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T/.test(value)||!Number.isFinite(Date.parse(value)))fail("INVALID_"+field.toUpperCase(),field+" must be an ISO-8601 timestamp");return new Date(value).toISOString();}
export function assertCreateHospitalService(body){
 exactKeys(body,["code","name","service_type","parent_service_id"]);
 if(typeof body.code!=="string"||! /^[A-Z][A-Z0-9_]{1,63}$/.test(body.code))fail("INVALID_SERVICE_CODE","code must be an uppercase stable service code");
 if(!SERVICE_TYPES.has(body.service_type))fail("INVALID_SERVICE_TYPE","Unsupported service_type");
 if(body.parent_service_id!=null&&(typeof body.parent_service_id!=="string"||!UUID.test(body.parent_service_id)))fail("INVALID_PARENT_SERVICE","parent_service_id must be a UUID or null");
 return {code:body.code,name:textField(body.name,"name"),serviceType:body.service_type,parentServiceId:body.parent_service_id??null};
}
export function assertCreateWorkforceAssignment(body){
 exactKeys(body,["issuer","subject","service_id","display_name","workforce_role_code","authorization_role_code","job_title","valid_from","valid_until","supervisor_issuer","supervisor_subject","credential_refs","source_code"]);
 if(typeof body.issuer!=="string"||!/^https:\/\//.test(body.issuer)||body.issuer.length>512)fail("INVALID_ISSUER","issuer must be an HTTPS identity issuer");
 if(typeof body.subject!=="string"||body.subject.length<1||body.subject.length>512)fail("INVALID_SUBJECT","subject must be a valid identity-provider subject");
 if(typeof body.service_id!=="string"||!UUID.test(body.service_id))fail("INVALID_SERVICE_ID","service_id must be a UUID");
 if(!WORKFORCE_ROLES.has(body.workforce_role_code))fail("INVALID_WORKFORCE_ROLE","Unsupported workforce_role_code");
 if(typeof body.authorization_role_code!=="string"||! /^[a-z][a-z0-9_]{1,63}$/.test(body.authorization_role_code))fail("INVALID_AUTHORIZATION_ROLE","authorization_role_code must reference an existing role binding");
 const validFrom=iso(body.valid_from,"valid_from"),validUntil=body.valid_until==null?null:iso(body.valid_until,"valid_until");
 if(validUntil&&Date.parse(validUntil)<=Date.parse(validFrom))fail("INVALID_VALIDITY_RANGE","valid_until must be later than valid_from");
 const credentials=body.credential_refs??[];
 if(!Array.isArray(credentials)||credentials.length>20||credentials.some(v=>typeof v!=="string"||v.length<3||v.length>160))fail("INVALID_CREDENTIAL_REFS","credential_refs must contain opaque references");
 const supervisorIssuer=body.supervisor_issuer??null,supervisorSubject=body.supervisor_subject??null;
 if((supervisorIssuer==null)!==(supervisorSubject==null))fail("INVALID_SUPERVISOR","Both supervisor fields must be supplied together");
 if(supervisorIssuer!=null&&(typeof supervisorIssuer!=="string"||!/^https:\/\//.test(supervisorIssuer)||typeof supervisorSubject!=="string"||supervisorSubject.length<1||supervisorSubject.length>512))fail("INVALID_SUPERVISOR","Supervisor must reference an institutional identity");
 if(["resident","medical_intern"].includes(body.workforce_role_code)&&(!credentials.length||!supervisorIssuer))fail("SUPERVISION_AND_CREDENTIALS_REQUIRED","Residents and interns require credential references and a supervisor");
 if(body.source_code!=null&&body.source_code!=="manual")fail("TRUSTED_CONNECTOR_REQUIRED","HR/SCIM assignments must be created by a trusted integration",403);
 return {issuer:body.issuer,subject:body.subject,serviceId:body.service_id,displayName:body.display_name==null?null:textField(body.display_name,"display_name"),workforceRoleCode:body.workforce_role_code,authorizationRoleCode:body.authorization_role_code,jobTitle:body.job_title==null?null:textField(body.job_title,"job_title"),validFrom,validUntil,supervisorIssuer,supervisorSubject,credentialRefs:credentials,sourceCode:body.source_code??"manual"};
}
export function assertExpectedVersion(body){exactKeys(body,["expected_version"]);if(!Number.isSafeInteger(body.expected_version)||body.expected_version<1)fail("INVALID_EXPECTED_VERSION","expected_version must be a positive integer");return body.expected_version;}
export function assertWorkforceSuspension(body){exactKeys(body,["expected_version","reason_code"]);const expectedVersion=assertExpectedVersion({expected_version:body.expected_version});if(!SUSPENSION_REASONS.has(body.reason_code))fail("INVALID_SUSPENSION_REASON","Unsupported suspension reason");return {expectedVersion,reasonCode:body.reason_code};}


const SERVICE_SELECTOR_ALLOWED_PREFIXES = ["organization.services.", "workforce.", "clinical.configuration."];
const PATIENT_SERVICE_SCOPED = new Set([
  "patient.read", "patient.create", "encounter.read", "encounter.create",
  "encounter.update", "bed.read", "bed.assign",
  "patient.care_team.read", "patient.care_team.assign",
  "patient.care_team.approve", "patient.care_team.end",
  "patient.care_team.initial_intake"
]);
const CLINICAL_CAPTURE_SERVICE_SCOPED = new Set([
  "capture.import.create", "capture.import.read", "capture.import.review",
  "capture.media.create", "capture.media.read", "capture.media.review",
  "capture.media.delete", "capture.media.reconcile", "capture.media.retention"
]);
const CLINICAL_WORKFLOW_SERVICE_SCOPED = new Set([
  "workflow.instance.start", "workflow.instance.read", "workflow.task.read",
  "workflow.task.claim", "workflow.task.update", "workflow.task.escalate",
  "workflow.stage.advance", "workflow.handoff.create", "workflow.handoff.read",
  "workflow.handoff.respond", "workflow.handoff.cancel"
]);
export function assertServiceSelectorScope(route, serviceId, purposeCode) {
  if (route.startsWith("workforce.lifecycle.")) {
    if (serviceId != null) fail("SERVICE_SELECTOR_NOT_SUPPORTED", "Service selectors are not supported for workforce lifecycle governance", 400);
    return;
  }
  if (PATIENT_SERVICE_SCOPED.has(route)) {
    if (purposeCode !== "treatment") fail("PURPOSE_NOT_SUPPORTED", "Patient and encounter access requires treatment purpose", 403);
    if (serviceId == null) fail("SERVICE_CONTEXT_REQUIRED", "Clinical routes require a verified service context backed by an active workforce assignment", 409);
    return;
  }
  if (CLINICAL_CAPTURE_SERVICE_SCOPED.has(route)) {
    if (purposeCode !== "treatment") fail("PURPOSE_NOT_SUPPORTED", "Clinical capture requires treatment purpose", 403);
    if (serviceId == null) fail("SERVICE_CONTEXT_REQUIRED", "Clinical capture requires a verified service context", 409);
    return;
  }
  if (CLINICAL_WORKFLOW_SERVICE_SCOPED.has(route)) {
    if (purposeCode === "operations") {
      if (serviceId != null) fail("SERVICE_SELECTOR_NOT_SUPPORTED", "Operational maintenance workflows do not use a clinical service selector", 400);
      return;
    }
    if (purposeCode !== "treatment") fail("PURPOSE_NOT_SUPPORTED", "Clinical workflow access requires treatment purpose", 403);
    if (serviceId == null) fail("SERVICE_CONTEXT_REQUIRED", "Clinical workflow access requires a verified service context", 409);
    return;
  }
  if (serviceId == null) return;
  if (SERVICE_SELECTOR_ALLOWED_PREFIXES.some(prefix => route.startsWith(prefix))) return;
  fail(
    "SERVICE_DATA_SCOPE_NOT_IMPLEMENTED",
    "Service selection is not implemented for this domain route",
    409
  );
}
