export const CONTRACT_VERSION = "1.0.0";
export const ROLES = Object.freeze(["director","doctor","nurse","admissions","medical_records","quality","pharmacy","it_admin"]);
export const TASK_STATES = Object.freeze(["open","in_progress","blocked","completed"]);
export const MODULES = Object.freeze({
  director:["overview","patient-flow","beds","tasks","governance","diagnostics","pharmacy","workforce","supply","finance","facilities","intelligence"],
  doctor:["overview","patient-flow","clinical","diagnostics","tasks"],
  nurse:["overview","patient-flow","clinical","beds","diagnostics","tasks"],
  admissions:["overview","patient-flow","beds","tasks"],
  medical_records:["overview","clinical","governance","tasks"],
  quality:["overview","governance","intelligence","tasks"],
  pharmacy:["overview","pharmacy","supply","tasks"],
  it_admin:["overview","governance","facilities","tasks"]
});
export const ROLE_LABELS = Object.freeze({
  director:"Dirección hospitalaria", doctor:"Médico", nurse:"Enfermería",
  admissions:"Admisión", medical_records:"Archivo clínico", quality:"Calidad y seguridad",
  pharmacy:"Farmacia", it_admin:"Administración TI"
});
export function assertRole(value) {
  if (!ROLES.includes(value)) throw Object.assign(new Error("Rol no permitido"),{status:400,code:"INVALID_ROLE"});
  return value;
}
export function assertTaskPatch(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw Object.assign(new Error("Body inválido"),{status:400,code:"INVALID_BODY"});
  const allowed = new Set(["status","note"]);
  for (const key of Object.keys(body)) if (!allowed.has(key)) throw Object.assign(new Error(`Campo no permitido: ${key}`),{status:400,code:"UNKNOWN_FIELD"});
  if (!TASK_STATES.includes(body.status)) throw Object.assign(new Error("Estado de tarea inválido"),{status:400,code:"INVALID_TASK_STATE"});
  if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 500)) throw Object.assign(new Error("Nota inválida"),{status:400,code:"INVALID_NOTE"});
  return {status:body.status,note:body.note ?? ""};
}
export function envelope(type,data,meta={}) {
  return {contract_version:CONTRACT_VERSION,type,data,meta:{generated_at:new Date().toISOString(),...meta}};
}
