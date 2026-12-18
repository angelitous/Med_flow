const floor = (id, level, label, bedCapacity, departments) => ({
  id, level, label, bedCapacity, departments
});

export const HOSPITAL_MODEL = {
  schemaVersion: "1.0.0",
  classification: "SYNTHETIC_ONLY",
  hospital: {
    id: "SYN-HOSP-01",
    name: "Hospital Universitario de Alta Especialidad",
    shortName: "MEDFLOW Synthetic Hospital",
    institutionType: "Hospital público de alta especialidad",
    country: "MX",
    state: "Querétaro",
    city: "Querétaro",
    referencePattern: "Large academic multi-specialty hospital and regional network",
    referenceDisclosure: "Conceptual reference pattern only. This is not a replica, affiliate, floor plan or operational dataset of Chang Gung Memorial Hospital.",
    totalBedCapacity: 1240,
    campusCount: 1,
    networkSiteCount: 5
  },
  campus: {
    id: "SYN-CAMPUS-01",
    name: "Campus Central",
    locationLabel: "Querétaro, México · emplazamiento conceptual",
    visualModel: "isometric-2.5d-svg",
    visualDisclaimer: "Esquema espacial sintético; no es plano arquitectónico, BIM ni levantamiento topográfico."
  },
  departments: [
    { id: "ED", name: "Urgencias", type: "acute", buildingId: "BLD-A", floorId: "A-01" },
    { id: "ICU", name: "Cuidados intensivos", type: "acute", buildingId: "BLD-A", floorId: "A-02" },
    { id: "IM", name: "Medicina interna", type: "inpatient", buildingId: "BLD-A", floorId: "A-02" },
    { id: "SUR", name: "Cirugía y recuperación", type: "surgical", buildingId: "BLD-A", floorId: "A-03" },
    { id: "CARD", name: "Cardiología", type: "specialty", buildingId: "BLD-B", floorId: "B-02" },
    { id: "NEURO", name: "Neurología", type: "specialty", buildingId: "BLD-B", floorId: "B-03" },
    { id: "OUT", name: "Consulta externa", type: "outpatient", buildingId: "BLD-B", floorId: "B-01" },
    { id: "MAT", name: "Obstetricia", type: "maternal", buildingId: "BLD-C", floorId: "C-01" },
    { id: "PED", name: "Pediatría", type: "maternal", buildingId: "BLD-C", floorId: "C-02" },
    { id: "NEO", name: "Neonatología", type: "maternal", buildingId: "BLD-C", floorId: "C-03" },
    { id: "LAB", name: "Laboratorio clínico", type: "diagnostic", buildingId: "BLD-D", floorId: "D-01" },
    { id: "IMG", name: "Imagenología", type: "diagnostic", buildingId: "BLD-D", floorId: "D-01" },
    { id: "PATH", name: "Patología", type: "diagnostic", buildingId: "BLD-D", floorId: "D-02" },
    { id: "ONCO", name: "Oncología", type: "specialty", buildingId: "BLD-E", floorId: "E-01" },
    { id: "RAD", name: "Radioterapia", type: "specialty", buildingId: "BLD-E", floorId: "E-02" },
    { id: "REHAB", name: "Rehabilitación", type: "rehabilitation", buildingId: "BLD-F", floorId: "F-01" },
    { id: "PT", name: "Terapia física", type: "rehabilitation", buildingId: "BLD-F", floorId: "F-02" },
    { id: "PHARM", name: "Farmacia central", type: "support", buildingId: "BLD-G", floorId: "G-01" },
    { id: "CSSD", name: "Esterilización", type: "support", buildingId: "BLD-G", floorId: "G-01" },
    { id: "FAC", name: "Ingeniería y mantenimiento", type: "support", buildingId: "BLD-G", floorId: "G-02" },
    { id: "ADMIN", name: "Administración institucional", type: "administrative", buildingId: "BLD-G", floorId: "G-02" }
  ],
  buildings: [
    {
      id: "BLD-A", code: "A", name: "Hospital general y atención aguda", shortName: "General y agudos",
      purpose: "Urgencias, hospitalización, cuidados intensivos y cirugía", bedCapacity: 420,
      floors: [
        floor("A-01", 1, "Acceso, urgencias y observación", 40, ["ED"]),
        floor("A-02", 2, "Cuidados intensivos y medicina interna", 120, ["ICU", "IM"]),
        floor("A-03", 3, "Cirugía y recuperación", 120, ["SUR"]),
        floor("A-04", 4, "Hospitalización general", 140, ["IM"])
      ],
      visual: { x: 90, y: 330, width: 150, depth: 62, height: 98 }
    },
    {
      id: "BLD-B", code: "B", name: "Centro de especialidades médicas", shortName: "Especialidades",
      purpose: "Consulta externa, cardiología, neurología y especialidades", bedCapacity: 340,
      floors: [
        floor("B-01", 1, "Consulta externa", 60, ["OUT"]),
        floor("B-02", 2, "Cardiología", 70, ["CARD"]),
        floor("B-03", 3, "Neurología y especialidades", 70, ["NEURO"]),
        floor("B-04", 4, "Hospitalización especializada I", 70, ["CARD"]),
        floor("B-05", 5, "Hospitalización especializada II", 70, ["NEURO"])
      ],
      visual: { x: 360, y: 345, width: 132, depth: 58, height: 125 }
    },
    {
      id: "BLD-C", code: "C", name: "Centro materno-infantil", shortName: "Materno-infantil",
      purpose: "Obstetricia, pediatría, neonatología y atención perinatal", bedCapacity: 160,
      floors: [
        floor("C-01", 1, "Obstetricia", 35, ["MAT"]),
        floor("C-02", 2, "Pediatría", 40, ["PED"]),
        floor("C-03", 3, "Neonatología", 40, ["NEO"]),
        floor("C-04", 4, "Hospitalización materna", 45, ["MAT"])
      ],
      visual: { x: 105, y: 535, width: 125, depth: 54, height: 92 }
    },
    {
      id: "BLD-D", code: "D", name: "Centro de diagnóstico", shortName: "Diagnóstico",
      purpose: "Laboratorio, imagenología y patología", bedCapacity: 0,
      floors: [
        floor("D-01", 1, "Laboratorio e imagenología", 0, ["LAB", "IMG"]),
        floor("D-02", 2, "Patología", 0, ["PATH"]),
        floor("D-03", 3, "Diagnóstico avanzado", 0, ["IMG"]),
        floor("D-04", 4, "Investigación diagnóstica", 0, ["LAB"])
      ],
      visual: { x: 365, y: 540, width: 150, depth: 65, height: 82 }
    },
    {
      id: "BLD-E", code: "E", name: "Centro de oncología y alta especialidad", shortName: "Oncología",
      purpose: "Oncología, radioterapia y tratamientos especializados", bedCapacity: 180,
      floors: [
        floor("E-01", 1, "Oncología ambulatoria", 45, ["ONCO"]),
        floor("E-02", 2, "Radioterapia", 45, ["RAD"]),
        floor("E-03", 3, "Hospitalización oncológica I", 45, ["ONCO"]),
        floor("E-04", 4, "Hospitalización oncológica II", 45, ["ONCO"])
      ],
      visual: { x: 640, y: 360, width: 132, depth: 58, height: 94 }
    },
    {
      id: "BLD-F", code: "F", name: "Centro de rehabilitación", shortName: "Rehabilitación",
      purpose: "Rehabilitación física, terapia y continuidad asistencial", bedCapacity: 140,
      floors: [
        floor("F-01", 1, "Rehabilitación", 35, ["REHAB"]),
        floor("F-02", 2, "Terapia física", 35, ["PT"]),
        floor("F-03", 3, "Hospitalización de rehabilitación I", 35, ["REHAB"]),
        floor("F-04", 4, "Hospitalización de rehabilitación II", 35, ["REHAB"])
      ],
      visual: { x: 650, y: 545, width: 118, depth: 52, height: 75 }
    },
    {
      id: "BLD-G", code: "G", name: "Servicios centrales y administración", shortName: "Servicios centrales",
      purpose: "Farmacia, esterilización, ingeniería, mantenimiento y administración", bedCapacity: 0,
      floors: [
        floor("G-01", 1, "Farmacia y esterilización", 0, ["PHARM", "CSSD"]),
        floor("G-02", 2, "Ingeniería y administración", 0, ["FAC", "ADMIN"]),
        floor("G-03", 3, "Centro de coordinación institucional", 0, ["ADMIN"])
      ],
      visual: { x: 380, y: 190, width: 112, depth: 48, height: 66 }
    }
  ],
  network: [
    { id: "NET-01", name: "Hospital Regional Oriente", type: "regional-hospital", city: "Querétaro", role: "Referencia regional y hospitalización general", synthetic: true },
    { id: "NET-02", name: "Hospital Comunitario Valle", type: "community-hospital", city: "Querétaro", role: "Atención general y estabilización", synthetic: true },
    { id: "NET-03", name: "Unidad de Especialidades Norte", type: "specialty-clinic", city: "Querétaro", role: "Consulta especializada y seguimiento", synthetic: true },
    { id: "NET-04", name: "Centro Ambulatorio Sur", type: "outpatient-center", city: "Querétaro", role: "Atención ambulatoria y continuidad", synthetic: true },
    { id: "NET-05", name: "Unidad de Diagnóstico Regional", type: "diagnostic-center", city: "Querétaro", role: "Apoyo diagnóstico de la red", synthetic: true }
  ]
};

export function assertHospitalModelIntegrity(model = HOSPITAL_MODEL) {
  const buildingIds = new Set();
  const floorIds = new Set();
  const floorBuildings = new Map();
  const departmentIds = new Set();
  const departments = new Map(model.departments.map(item => [item.id, item]));
  let totalBeds = 0;
  let totalFloors = 0;

  for (const department of model.departments) {
    if (departmentIds.has(department.id)) throw new Error("Duplicate department id: " + department.id);
    departmentIds.add(department.id);
  }

  for (const building of model.buildings) {
    if (buildingIds.has(building.id)) throw new Error("Duplicate building id: " + building.id);
    buildingIds.add(building.id);
    const buildingCapacity = building.floors.reduce((sum, item) => sum + item.bedCapacity, 0);
    if (buildingCapacity !== building.bedCapacity) {
      throw new Error("Floor bed capacity does not reconcile for " + building.id);
    }
    totalBeds += buildingCapacity;
    totalFloors += building.floors.length;

    for (const item of building.floors) {
      if (floorIds.has(item.id)) throw new Error("Duplicate floor id: " + item.id);
      floorIds.add(item.id);
      floorBuildings.set(item.id, building.id);
      for (const departmentId of item.departments) {
        const department = departments.get(departmentId);
        if (!department) throw new Error("Unknown department " + departmentId + " in " + item.id);
        if (department.buildingId !== building.id) {
          throw new Error("Department location does not reconcile for " + departmentId);
        }
      }
    }
  }

  for (const department of model.departments) {
    if (!buildingIds.has(department.buildingId) || !floorIds.has(department.floorId)) {
      throw new Error("Department references an unknown location: " + department.id);
    }
    if (floorBuildings.get(department.floorId) !== department.buildingId) {
      throw new Error("Department primary floor belongs to another building: " + department.id);
    }
  }
  if (totalBeds !== model.hospital.totalBedCapacity) {
    throw new Error("Hospital capacity does not reconcile with building capacity");
  }

  return {
    valid: true,
    buildingCount: model.buildings.length,
    floorCount: totalFloors,
    departmentCount: model.departments.length,
    bedCapacity: totalBeds,
    networkSiteCount: model.network.length
  };
}

assertHospitalModelIntegrity();
