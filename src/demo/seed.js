export const demoSeed = Object.freeze({
  institution:{id:"demo-state-health",name:"Red Estatal de Salud · MEDFLOW",environment:"DEMO",facility:"Hospital General Estatal",timezone:"America/Mexico_City"},
  metrics:{occupied_beds:142,total_beds:180,ed_waiting:18,admissions_today:27,discharges_today:19,open_tasks:34,critical_alerts:3,documentation_completion:86},
  beds:[
    {id:"B-101",unit:"Medicina Interna",status:"occupied",patient:"Paciente DEMO-001",since:"08:20"},
    {id:"B-102",unit:"Medicina Interna",status:"available",patient:null,since:null},
    {id:"B-103",unit:"Medicina Interna",status:"cleaning",patient:null,since:"14:05"},
    {id:"U-201",unit:"Urgencias",status:"occupied",patient:"Paciente DEMO-002",since:"13:10"},
    {id:"U-202",unit:"Urgencias",status:"reserved",patient:"Paciente DEMO-003",since:"15:30"},
    {id:"U-203",unit:"Urgencias",status:"available",patient:null,since:null},
    {id:"C-301",unit:"Cirugía",status:"occupied",patient:"Paciente DEMO-004",since:"09:45"}
  ],
  patients:[
    {id:"DEMO-001",name:"María Fernanda R.",age:64,sex:"F",unit:"Medicina Interna",bed:"B-101",encounter:"ENC-DEMO-1001",status:"Hospitalizada",risk:"Alto",updated:"16:42",completeness:92,allergies:"Por confirmar",pending:"Revisión de conciliación"},
    {id:"DEMO-002",name:"José Luis M.",age:51,sex:"M",unit:"Urgencias",bed:"U-201",encounter:"ENC-DEMO-1002",status:"Observación",risk:"Medio",updated:"16:35",completeness:78,pending:"Resultado de laboratorio"},
    {id:"DEMO-003",name:"Paciente DEMO-003",age:37,sex:"F",unit:"Urgencias",bed:"—",encounter:"ENC-DEMO-1003",status:"Admisión pendiente",risk:"Por valorar",updated:"16:28",completeness:54,pending:"Asignación de cama"},
    {id:"DEMO-004",name:"Carlos A. G.",age:72,sex:"M",unit:"Cirugía",bed:"C-301",encounter:"ENC-DEMO-1004",status:"Hospitalizado",risk:"Medio",updated:"15:58",completeness:88,pending:"Plan de egreso"}
  ],
  tasks:[
    {id:"TASK-001",title:"Validar identidad y datos de ingreso",patient:"DEMO-003",unit:"Urgencias",owner:"Admisión",priority:"Alta",status:"open",due:"17:15",kind:"Administrativa"},
    {id:"TASK-002",title:"Revisar resultado pendiente",patient:"DEMO-002",unit:"Urgencias",owner:"Equipo médico",priority:"Crítica",status:"in_progress",due:"17:00",kind:"Clínica"},
    {id:"TASK-003",title:"Completar conciliación de medicamentos",patient:"DEMO-001",unit:"Medicina Interna",owner:"Enfermería",priority:"Alta",status:"open",due:"17:30",kind:"Seguridad"},
    {id:"TASK-004",title:"Confirmar limpieza y disponibilidad",patient:"—",unit:"Medicina Interna",owner:"Gestión de camas",priority:"Media",status:"blocked",due:"17:40",kind:"Operaciones"},
    {id:"TASK-005",title:"Revisar documentación de egreso",patient:"DEMO-004",unit:"Cirugía",owner:"Archivo clínico",priority:"Media",status:"open",due:"18:00",kind:"Documental"}
  ],
  activity:[
    {time:"16:42",title:"Expediente DEMO-001 actualizado",detail:"Nota en borrador · pendiente de validación profesional",actor:"Enfermería"},
    {time:"16:35",title:"Resultado de laboratorio recibido",detail:"Pendiente de reconocimiento y seguimiento",actor:"Integración DEMO"},
    {time:"16:28",title:"Solicitud de admisión registrada",detail:"Identidad pendiente de confirmación",actor:"Admisión"},
    {time:"16:05",title:"Cama B-103 pasó a limpieza",detail:"Cambio operativo registrado",actor:"Gestión de camas"}
  ]
});
