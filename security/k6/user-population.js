export const ROLE_DISTRIBUTION = Object.freeze([
  Object.freeze({role:"doctor",sharePercent:35}),
  Object.freeze({role:"nurse",sharePercent:30}),
  Object.freeze({role:"admissions",sharePercent:10}),
  Object.freeze({role:"medical_records",sharePercent:7}),
  Object.freeze({role:"pharmacy",sharePercent:7}),
  Object.freeze({role:"quality",sharePercent:5}),
  Object.freeze({role:"director",sharePercent:4}),
  Object.freeze({role:"it_admin",sharePercent:2})
]);

const ROLE_CYCLE_SIZE = ROLE_DISTRIBUTION.reduce((total,item)=>total+item.sharePercent,0);

if(ROLE_CYCLE_SIZE!==100) {
  throw new Error("Synthetic hospital role distribution must sum to exactly 100 percent.");
}

export function roleForVirtualUser(virtualUserId) {
  if(!Number.isSafeInteger(virtualUserId)||virtualUserId<1) {
    throw new RangeError("Virtual user ID must be a positive safe integer.");
  }
  const slot=(virtualUserId-1)%ROLE_CYCLE_SIZE;
  let boundary=0;
  for(const item of ROLE_DISTRIBUTION) {
    boundary+=item.sharePercent;
    if(slot<boundary)return item.role;
  }
  throw new Error("Synthetic role distribution did not resolve a virtual user.");
}

export function expectedRolePopulation(virtualUsers) {
  if(!Number.isSafeInteger(virtualUsers)||virtualUsers<0) {
    throw new RangeError("Virtual user population must be a non-negative safe integer.");
  }
  const counts=Object.fromEntries(ROLE_DISTRIBUTION.map(item=>[item.role,0]));
  for(let id=1;id<=virtualUsers;id++)counts[roleForVirtualUser(id)]+=1;
  return counts;
}

export const ROLE_READ_PATHS = Object.freeze({
  doctor: "/api/synthetic-operations/patients",
  nurse: "/api/synthetic-operations/beds",
  admissions: "/api/synthetic-operations/hospitals",
  medical_records: "/api/synthetic-operations/patients",
  pharmacy: "/api/synthetic-operations/tasks",
  quality: "/api/piset/overview",
  director: "/api/piset/overview",
  it_admin: "/api/piset/overview"
});

export const PISET_READ_ROLES = Object.freeze(["director","quality","it_admin"]);

export function canReadPiset(role) {
  return PISET_READ_ROLES.includes(role);
}
