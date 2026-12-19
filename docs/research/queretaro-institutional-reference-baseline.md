# MEDFLOW — Querétaro Institutional Reference Baseline

- **Document ID:** MEDFLOW-QRO-REF-001
- **Version:** 1.0.0-draft
- **Research cut-off:** 2026-12-19
- **Status:** public-source baseline; institutional discovery not yet performed
- **Canonical registry:** `config/service-operations/queretaro-reference-institutions.v1.json`
- **Facility/service scope matrix:** `config/service-operations/queretaro-facility-service-scope.v1.json`
- **Institutional fieldwork plan:** `docs/research/queretaro-institutional-fieldwork-execution-plan.md`
- **Fieldwork plan registry:** `config/service-operations/queretaro-institutional-fieldwork-plan.v1.json`
- **Contracts:** `contracts/service-operations/v1/reference-institution-register.schema.json` and `facility-service-scope-register.schema.json`
- **Validator:** `validateQuerétaroReferenceScope()` in `src/service-operations/validator.js`

## 1. Decision and scope

Querétaro is MEDFLOW's first institutional reference region. The baseline deliberately models three independent public healthcare authorities:

1. State health network: Secretaría de Salud del Poder Ejecutivo del Estado de Querétaro / Servicios de Salud del Estado de Querétaro (SESA/SESEQ).
2. Federal social security provider: Instituto Mexicano del Seguro Social (IMSS).
3. Federal state-worker social security provider: Instituto de Seguridad y Servicios Sociales de los Trabajadores del Estado (ISSSTE).

They are not one hospital network. Their patient eligibility, funding, governance, clinical authority, credentials, staffing, procurement, source systems, records, retention, and referral rules must remain separate unless a formal interinstitutional agreement explicitly governs a cross-organization process.

### 1.1 Initial hospital reference set

| Institution | Hospital site | Initial role | Public-source baseline |
|---|---|---|---|
| SESA/SESEQ | Hospital General de Querétaro (CLUES QTSSA001752) | Primary state-network reference | SESEQ lists outpatient consultation, specialty services, hospitalisation, lab, imaging and emergency care. |
| IMSS | Hospital General Regional No. 1 Querétaro | Primary IMSS comparator | IMSS directory confirms the hospital and its Querétaro location; detailed current service inventory remains to be collected. |
| IMSS | Hospital General Regional No. 2 El Marqués | Primary IMSS network comparator | IMSS 2026 communication names hemodynamics, ONCOCREAN, specialties, beds and equipment; use as a high-complexity comparator, not as the assumed portfolio for HGR 1. |
| ISSSTE | Hospital General Querétaro | Primary ISSSTE reference | ISSSTE 2026 communication confirms operating rehabilitated operating rooms, specialty bed areas and hemodynamics activity. |

The regional IMSS extension includes **Hospital General de Zona No. 3 San Juan del Río**. It is already a hospital unit in the official IMSS directory and must not be omitted from the statewide IMSS discovery backlog.

The ISSSTE **Clínica de Medicina Familiar con Especialidades y Quirófano (CMFEQ) San Juan del Río** is a separate non-hospital readiness watchlist item. ISSSTE reported in October 2026 that works had concluded and the facility was under tests before start-up. It is not counted as an operational hospital or included in the initial hospital activation baseline.

SESEQ also lists Hospital General de San Juan del Río, Hospital General de Cadereyta and Hospital General de Jalpan. These are potential later state-network extensions; this first baseline keeps the specifically requested Hospital General de Querétaro as its primary SESA site.

### 1.2 Current and former SESA Hospital General buildings

The active Hospital General de Querétaro is the new site at Av. José Antonio García Jimeno No. 1000 (CLUES QTSSA001752). SESEQ's own 2022 agreement states that the new hospital began operating on 2021-02-26 and that the former Hospital General building on Av. 5 de Febrero concluded its hospital operation after the COVID transition. The historical building is therefore recorded separately as `QRO.SESA.HGQ.OLD` and excluded from the active hospital list. This distinction is important because the IMSS HGR No. 1 is another, different hospital site in the 5 de Febrero / Calzada Zaragoza area. Do not use an image, address or process from the old building as evidence for the current SESEQ Hospital General.

Source: SESEQ, Acuerdo de trámites y servicios médicos hospitalarios — https://www.seseq.gob.mx/pages/organizacion/download.php?id=Organizacion_V%2Fimages%2FOrganizacion%2F%28110%29+Acuerdo+de+tramites+y+sevicios+medicos+hospitalarios.pdf

## 2. Institutional ownership: critical distinction

### 2.1 SESA/SESEQ is not the IMSS or ISSSTE

The current SESEQ hospital directory lists Hospital General de Querétaro under the state health directory with CLUES QTSSA001752. The SESEQ administrative-manual portal publishes the General Organization Manual of SESEQ (2026) as well as Hospital General-specific procedures and working instructions.

Querétaro's 2026 U013 agreement with IMSS-Bienestar is a budgetary resource-transfer/subsidy agreement for a non-concurrent state. It must be represented as a funding relationship. It does **not**, by itself, establish that IMSS-Bienestar became the hospital operator, employer, credential authority, contracting authority, medical-record owner or clinical governance authority of the Hospital General de Querétaro.

Implementation rule: funding, employer, operator, facility owner, clinical authority, record controller, data processor and referral partner are separate institutional relationships. The reference register makes the funding relationship explicit and blocks its use as an inference of operational control.

### 2.2 IMSS is one institution with several hospital sites

The official IMSS directory identifies HGR 1 Querétaro, HGR 2 El Marqués and HGZ 3 San Juan del Río. Do not represent them as one hospital simply because they share the IMSS organization. Each site needs its own service-presence matrix, roles, processes, staffing, operating capacity, forms, device inventory, partner relationships and downtime profile.

HGR 2 has a richer official public snapshot than HGR 1 in the research currently available. That asymmetry is a source-coverage gap, not proof that HGR 1 lacks a service.

### 2.3 ISSSTE hospital and readiness watchlist

The Hospital General Querétaro is the operating hospital reference. The separate CMFEQ San Juan del Río was still reported as under commissioning/testing in the 2026-10-18 communication. MEDFLOW must retain explicit site readiness states so that pre-operational equipment, staffing, cleaning, validation and commissioning tasks are not mistaken for patient-care activity.

## 3. Publicly documented capabilities — discovery leads only

The claims below are leads for interview, procedure/document sampling and direct observation. They do not prove that a service is continuously available, appropriately staffed on every shift or executed according to a published process.

### 3.1 Hospital General de Querétaro — SESA/SESEQ

The SESEQ directory publishes a broad specialty/service list including internal medicine, gastroenterology/endoscopy, cardiology, dermatology, rheumatology, hematology, angiología/cirugía vascular, medical and surgical oncology, general surgery, nephrology, transplantation, ophthalmology, maxillofacial surgery, otorhinolaryngology, urology, plastic/reconstructive surgery, trauma/orthopedics, rehabilitation, psychiatry/psychology, nutrition, pain/palliative care, anesthesiology, neurology/neurosurgery, pulmonology, wound/catheter clinics, dialysis/hemodialysis, chemotherapy, inhalotherapy, hemodynamics, pathology, infectious diseases, speech therapy and geriatrics. The portal also lists outpatient consultation, hospitalisation, laboratory, imaging and emergency service.

A separate SESEQ directory lists the Hospital General's Director, Administrator, Human Resources responsible role, Statistics head, Teaching head and Anesthesiology head. These titles provide initial interview targets, not an approved organigram or complete authority matrix.

The exact service list, location, staffing, opening/closing conditions, referral boundaries and whether a named clinic is separately staffed must be confirmed locally. A published service listing is recorded as `published_as_offered`, not `confirmed_offered`, until the hospital validates it.

### 3.2 IMSS HGR 2 El Marqués

An IMSS communication dated 2026-04-30 documents a hemodynamics unit and ONCOCREAN pediatric oncology reference center, and names internal medicine, nephrology, gynecology, trauma/orthopedics, physical rehabilitation, general surgery and anesthesiology. It publishes a snapshot of beds and imaging/endoscopy equipment. Those quantities must be reconciled to current staffed beds and asset registers before use as operational baselines.

### 3.3 ISSSTE Hospital General Querétaro

ISSSTE communications in 2026 document rehabilitated operating rooms in operation; 40 beds distributed to gynecology/obstetrics, general surgery, internal medicine, pediatrics and adult ICU; and hemodynamics/electroporation activity for arrhythmia care. Separate official communications report a cataract-surgery campaign and donation/procuration of corneas and musculoskeletal tissue. An earlier equipment announcement documents selected imaging, anesthesia and hemodynamics equipment. These public facts justify service-specific research prompts for cardiology/hemodynamics, surgical services, inpatient bed flow, ICU, ophthalmology, donation/traceability, diagnostics, biomedical engineering, equipment maintenance and supply logistics.

### 3.4 HGR 1 and HGZ 3

The IMSS directory verifies their hospital status and addresses. For HGR 1, the public research packet additionally contains a 2024 procurement document for subrogated sterilization and a 2022 hygiene-of-hands/control-of-infections report. These are historical leads only: they do not prove the 2026/2027 operating model, the current sterilization contract or the current IPC programme. HGZ 3 is presently supported by the IMSS directory evidence only. The current packet does not have equally detailed site-specific public service inventories for HGR 1 or HGZ 3; their portfolios remain unknown until IMSS records, local manuals and observations are obtained.

## 4. Public document leads for Hospital General de Querétaro

The SESEQ portal at `https://www.seseq.gob.mx/organizacion` lists official organization manuals, procedures and work instructions. Twenty-one document leads are recorded individually in `config/service-operations/queretaro-seseq-hgq-document-leads.v1.json` with exact folio, publication date, download URI, candidate service scope and institutional evidence reference. They should be retrieved through an authorized source route, version-checked, sampled and mapped to owners before their contents become MEDFLOW rules.

| Document lead | Portal publication date | Discovery use |
|---|---:|---|
| Manual de Organización General de SESEQ | 2026-12-01 | Network governance, organizational units, responsibilities and institutional escalation. |
| Procedimiento del servicio de epidemiología del Hospital General de Querétaro | 2025-04-29 | Epidemiology, surveillance, notification and records. |
| Procedimiento del servicio de nutrición y dietética del Hospital General de Querétaro | 2024-08-26 | Diet orders, nutrition assessment, meal coordination and records. |
| Procedimiento para pacientes quirúrgicos del Hospital General de Querétaro | 2024-04-03 | Surgical intake, pre-op, scheduling, readiness and post-op handoff. |
| Procedimiento de Estadística y Archivo Clínico del Hospital General de Querétaro | 2023-12-26 | Record indexing, statistics, data quality, retrieval, custody and reporting. |
| Instrucción de trabajo: manejo RPBI Hospital General de Querétaro | 2024-06-07 | Waste segregation, custody, storage, manifests and handoffs. |
| Lineamientos de Ingeniería Biomédica Hospitalaria | 2024-05-13 | Asset, maintenance, calibration, fault and return-to-service processes. |
| IT: monitoreo de calidad del agua Hospital General de Querétaro | 2024-05-13 | Facility utility monitoring and evidence. |
| IT: guía terapéutica antimicrobiana Hospital General de Querétaro | 2024-01-31 | Antimicrobial stewardship evidence and professional review. |
| IT: manejo de ropa hospitalaria del Hospital General de Querétaro | 2024-01-31 | Linen logistics and infection-control coordination. |

Metadata was verified in the official document portal. Some direct download endpoints could not be retrieved by the research client; therefore this baseline does not claim their full text has been reviewed or that they remain the current superseding versions.


### 4.1 Document retrieval status and interpretation

The 21 leads are divided into:
- **2 institution-level records:** Manual de Organización General and Organigrama SESEQ. These are not assigned automatically to a clinical department.
- **3 network-level records:** organ/tissue donation, referral/counter-referral and medical-report instruction.
- **16 service-level procedure/work-instruction leads:** epidemiology, nutrition/dietetics, hemodialysis, RPBI, water quality, biomedical engineering, surgical patient flow, clinical statistics/archive, emergency, adult ICU, internal medicine, pathology, pain/palliative care, social work, OR nursing handoff and CEyE material transfer.

The portal metadata, folio, publication date and download link were verified from the official SESEQ listing. However, the PDF file bodies were not retrievable by the research client during this pass. Therefore **zero of the 21 items is marked as full-text reviewed or confirmed current**. Older entries (2020–2023) require a supersession check in particular. Titles suggest where to investigate; they do not prove current tasks, required forms, role authorities or operational compliance.

Next steps for each item: obtain the complete PDF from the official institution, verify approval/signature/version/effective date, check for later replacements, extract roles/inputs/tasks/forms/outputs/exceptions and evidence requirements, then reconcile the written process against observed work-as-done with the service owner.

The 2026 SESEQ archive inventory, archival classification table and document disposition catalogue are additional control sources. They are archival governance instruments, not substitutes for the service-specific document register or records-retention approval.

### 4.2 Additional SESEQ sites and service boundaries discovered on 2026-12-19

The current SESEQ hospital directory presents several separate records that must remain distinct from the Hospital General facility record:

| SESEQ record | CLUES / address | Publicly listed role | MEDFLOW treatment |
|---|---|---|---|
| Centro Estatal de Transfusión Sanguínea (CETS) | QTSSA012125; Av. José Antonio García Jimeno No. 1000, same street address as HGQ | Separate row; donation marked available, while the Hospital General row marks donation unavailable | Related diagnostic/service site; do not automatically map it to the Hospital General `BLOOD.BANK` service |
| Unidad Estatal de Hemodiálisis | QTSSA012590; Av. Fray Luis de León No. 2990, Centro Sur | Separate unit and separate weekday schedule | Related service site; distinguish it from dialysis/hemodialysis activity listed in the HGQ portfolio until referral, staffing and clinical ownership are confirmed |
| Centro Regulador de Urgencias Médicas (CRUM) | Av. 5 de Febrero No. 101 Sur, Virreyes | Separate 24-hour prehospital regulation/coordination centre | Related prehospital site; model dispatch, pre-alert and receiving-hospital interfaces separately from the HGQ Emergency Department |
| Hospital de Especialidades del Niño y la Mujer Dr. Felipe Núñez Lara | QTSSA001740; Av. Luis Vega y Monroy No. 1000 | Separate state hospital with its own specialty portfolio | Future state-network expansion candidate; outside this first three-hospital fieldwork wave |

The directory fields also show that an address can host multiple institutional records with different CLUES and functions. Co-location does not prove shared staffing, records, clinical responsibility or service ownership. For example, CETS is listed separately from HGQ; therefore the presence of a blood/transfusion workflow at the same address cannot be attributed to the Hospital General without a verified organizational relationship and custody/handoff process.

The same caution applies to dialysis: HGQ's public portfolio lists nephrology, dialysis and hemodialysis, while SESEQ separately lists the Unidad Estatal de Hemodiálisis. The fieldwork must determine whether there are hospital-based sessions, referrals to the separate unit, multiple service paths or shared oversight.

The 2026 SESEQ organization portal, as viewed on 2026-12-19, includes recent institutional entries such as the General Organization Manual (2026-12-01), the organigram (2026-03-09), and the procedure for authorizing administrative manuals (2026-09-28), as well as the Hospital General epidemiology procedure (2025-04-29) and specific service procedures. Portal metadata is not full-text review; download endpoints for several PDFs remain inaccessible to the research client. The 21 selected document leads therefore remain metadata-only, with zero PDFs marked reviewed or confirmed current.

### 4.3 IMSS HGR 1 — manuales, procedimientos y evidencia local

El catálogo institucional oficial **Normas, Manuales y Procedimientos IMSS 2026** (consulta del 19-12-2026) identifica claves y títulos de varios documentos de segundo nivel. Se creó el registro `config/service-operations/queretaro-imss-document-leads.v1.json` con **22 leads**: 15 solo con metadatos de catálogo y 7 con revisión parcial de contenido/expediente. Ninguno está marcado como revisión integral ni como adopción confirmada por HGR 1.

| Clave / clase | Documento o evidencia | Estado del análisis | Uso en el levantamiento |
|---|---|---|---|
| 2000-002-005 | Manual de Organización de Unidades Médicas Hospitalarias de Segundo Nivel | 78 páginas; objetivo, alcance y extractos de funciones revisados parcialmente | Mapa inicial de Dirección, Subdirección, coordinación de turno, Enfermería, Trabajo Social, Nutrición y áreas administrativas; cotejar con organigrama y manual local |
| 2660-003-052 | Consulta externa de especialidades | 107 páginas; revisión parcial de agenda, ARIMAC y referencias a formularios | Programación, agenda, expediente, solicitud de servicios, nota médica y referencia/contrarreferencia |
| 2660-003-057 | Diálisis peritoneal y hemodiálisis | 178 páginas; extractos de comité, equipo multidisciplinario, Trabajo Social, Nutrición y censo revisados | Aplicar solo si HGR 1 confirma actividad local de diálisis/hemodiálisis; solicitar registros y formatos en blanco |
| 2660-003-066 | Planeación, programación y atención pre/trans/postoperatoria | 129 páginas; objetivo, ámbito y anexos identificables revisados parcialmente | Solicitud quirúrgica, programa diario, registro de intervención, consentimiento y handoff con CEyE |
| 2660-003-056 | Hospitalización | Metadatos del catálogo | Obtener texto completo y contrastar admisión, censo, traslados, egreso y archivo |
| 2660-003-053 | Gestión directiva de Enfermería | Metadatos del catálogo | Verificar plantilla, supervisión, asignación, pase de guardia, formularios e indicadores |
| 2660-003-045 | Urgencias de segundo nivel | Metadatos del catálogo | Solicitar procedimiento y formatos de recepción, atención, reevaluación, observación y disposición |
| 2660-003-027 | Gestión directiva de Trabajo Social | Metadatos del catálogo | Solicitar formatos, valoración, seguimiento y coordinación intra/extra institucional |
| 2660-003-012 / 013 | Gestión de Nutrición y Dietética / proceso de alimentos | Metadatos del catálogo | Distinguir dietoterapia, censo dietético, cocina, contratación, recepción y distribución |
| 2660-003-023 | Dotación fija, solicitud, suministro y custodia de medicamentos | Metadatos del catálogo | Farmacia, almacén, resurtimiento, control por lote y devoluciones |
| 2B50-B03-001 / 2K10-003-002 / 2B52-003-003 | Vigilancia epidemiológica / eventos de seguridad del paciente / expediente clínico en papel | Metadatos del catálogo | Epidemiología, Calidad/Seguridad y Archivo Clínico; no presumir que este procedimiento cubre el expediente electrónico |
| 2G00-003-002 / 2000-001-035 / 2B60-003-001 | Procuración/donación / acciones esenciales de seguridad / recepción de insumos para la salud | Metadatos del catálogo | Solicitar procedimientos y formatos autorizados a Seguridad, Donación, Calidad, Almacén y Farmacia |

#### Formatos y claves documentales que ya se identifican en extractos

El procedimiento de Farmacia 2660-003-023 también cuenta ahora con revisión parcial de páginas impresas 16–22 y 26–30. Documenta el cálculo de consumo ajustado por merma, dotación fija DDFM/1/2004, evaluación del Comité de Farmacia y Terapéutica Médica, autorización ADDFM/2/2004, catálogo en SAIF, conteo/reposición, solicitud 2640-009-006, receta individual, folios, recepción por ASI, bitácora 2660-009-074, custodia PEPS/PVPS, temperatura/cadena de frío, controles de medicamentos especiales, pruebas selectivas y queja por defecto 1082-014-003. La entrega/recepción remite además a 1082-003-001, aún no revisado; SAIF y todas las versiones/formas locales del HGR 1 siguen sin confirmar.

El procedimiento de Hospitalización 2660-003-056 tiene una revisión parcial adicional del PDF oficial de repositorio (260 páginas). Su índice identifica diez anexos, entre ellos Registro de pacientes hospitalizados `4-30-51/72`, Solicitud de internamiento `2660-009-131`, Registros de Enfermería `2660-009-144`, Tarjeta de identificación `2660-009-002`, laboratorio `4-105-2001`, radiología `4-30-2/2000` e interconsulta `4-30-8/83`. En las páginas 18 y 39 se revisaron las actividades de solicitud y asignación de cama, documentación de ingreso, traslado seguro, entrega a Enfermería y modalidades de egreso. El documento no se declara revisado íntegramente ni adoptado localmente.

El procedimiento de Diálisis 2660-003-057 tiene extractos adicionales revisados: la página 46 documenta la secuencia de internamiento desde Nefrología/Medicina Interna hasta la recepción y asignación de Enfermería; la página 93 describe la vigilancia hemodinámica, cuidados y desconexión del acceso vascular, signos vitales/peso final y educación al paciente; páginas 108–109 detallan la minuta del Comité 2660-009-169 y el censo por modalidad/CIRC. El índice de anexos identifica consentimientos `2660-009-103`, disentimiento `2660-009-170`, control de diálisis peritoneal intrahospitalaria `2660-009-174`, registros de Enfermería `2660-009-099` y `2660-009-102`, DPA `2660-009-100` y DPCA `2660-009-101`. El CIRC se define como plataforma institucional para ingresos, altas, bajas y cambios de modalidad. La aplicabilidad a HGR 1 permanece bloqueada hasta confirmar que ese servicio existe en la sede y que utiliza esta versión.

El procedimiento de Consulta Externa menciona, entre otros, Control e informe de consulta externa `4-30-6/17` (`2E10-009-001`), referencia/contrarreferencia `4-30-8/98`, nota médica/prescripción `4-30-128/72` y solicitud de servicio `4-30-200`. El procedimiento de diálisis referencia Expediente social del paciente `2660-009-154`, Ficha de identificación `2660-009-155` y Censo nominal `2660-009-156`. El de cirugía identifica solicitud/autorización/intervención `4-30-59/17` (`2E10-009-016`), registro de intervenciones en quirófano `4-30-27/17` (`2E10-009-012`) y programa diario de operaciones `4-30-IQ-1/87` (`2430-021-068`). Son identificadores encontrados en los documentos de red, no prueba de que esas ediciones sean las que HGR 1 usa actualmente. Se deben solicitar copias autorizadas en blanco y verificar anexos, versión, firma, retención y equivalencia digital.

El paquete local de HGR 1 también registra antecedentes de contratación/actividad:
- Contrato 2024 de esterilización subrogada de material, equipo e instrumental.
- Contrato 2024 de desinfección de superficies a base de peróxido, cuyo cuadro de unidades incluye HGR 1, HGR 2 y HGZ 3.
- Convocatoria 2024 de proceso e interpretación de piezas de Anatomía Patológica para HGR 1, HGR 2 y HGZ 3, con entrega física y electrónica de resultados.
- Comunicación IMSS de enero de 2025 sobre procuración de órganos/tejidos en HGR 1 y comunicación de higiene de manos de 2022.

Estos son contratos o actividades fechadas, no SOP ni demostración de que el proveedor/modelo de 2024 o el programa de 2022 sigan vigentes. Se usan para preguntar por el contrato actual, administrador, cadena de custodia, responsabilidades institucionales, servicio receptor, bitácoras y controles.

#### 4.3.1 Extracto paso-a-paso de Hospitalización y Diálisis

El registro `config/service-operations/queretaro-imss-procedure-evidence-extracts.v1.json` formaliza **2 extractos, 34 pasos documentados y 21 referencias a formularios/anexos** para los procedimientos 2660-003-056 (Hospitalización) y 2660-003-057 (Diálisis). Cada paso referencia número de actividad, páginas del PDF, responsable nombrado en el procedimiento, entradas, salidas, modalidad de trabajo, autoridad humana y formularios relacionados.

El extracto de Hospitalización incluye clasificación de ingreso inmediato/programado, solicitud de documentos, consulta de disponibilidad de cama, asignación y registro de unidad, agenda para ingresos programados, canalización a Trabajo Social, entrega del registro diario, interconsulta con acuse y libreta de control interno, transferencia segura a Enfermería y cuatro rutas de egreso (alta voluntaria, traslado, defunción y mejoría). Identifica formularios como `2660-009-131`, `4-30/7`, `2E10-009-003`, `4-30-51/72`, `4-30-128/72`, `4-30-8/83`, `2660-009-144`, `2660-009-002`, `4-105-2001` y `4-30-2/2000`, además de la libreta interna de interconsultas.

El extracto de Consulta Externa cubre otorgamiento de cita de primera vez/subsecuente, los cuatro canales de programación, validación de referencia y vigencia, agenda, control estadístico de consulta, continuidad desde Urgencias/Hospitalización, preparación del consultorio, identificación y signos vitales, handoff a Triage y referencia saliente. Incluye referencias como `4-30-8/98`, `4-30-8/21`, `4-30-6/17`, `2E10-009-001`, `4-30-200`, `4-30-128/72`, `4-30-7`, Cartilla Nacional de Salud y memorándum interno. Registra MoCE y la Agenda electrónica como plataformas citadas en el procedimiento, no como sistemas confirmados en HGR 1.

El extracto de Farmacia cubre cálculo y validación de dotación fija, Comité de Farmacia y Terapéutica Médica, actualización de catálogo en SAIF, conteo de existencias, cálculo de reposición, solicitud ordinaria/extraordinaria, autorización, receta individual, control de folios, recepción ASI/Farmacia, custodia PEPS/PVPS, medicamentos controlados/de alto costo, temperatura y cadena de frío, pruebas selectivas, comparación prescripción-dotación y devolución por defecto de calidad. Identifica DDFM/1/2004, ADDFM/2/2004, 2640-009-006, 2660-009-074, libretas de folios/consumo, anexos 2660-009-003(a)/(b), 2660-009-075/(076), reporte 1082-014-003 y registro de temperatura. SAIF se registra como sistema citado pero no confirmado en HGR 1; 1082-003-001, procedimiento que regula entrega/recepción, sigue pendiente de revisión.

El extracto de Cirugía cubre programación colegiada y capacidad semanal, minuta firmada, asignación de espacios/fechas/sala, captura en INDOQ Central, programa diario y distribución con 48 horas de anticipación, comunicación telefónica con paciente/familiar, consentimiento anestésico, preparación y recepción del paciente, revisión de equipo de anestesia, flujo de falla/sala alternativa/suspensión y firmas de lista de seguridad quirúrgica y registros postoperatorios. Identifica, entre otros, `2E10-009-016`, `2E10-009-012`, `2430-021-068`, `2430-021-073`, `2660-009-094`, `2660-009-105`, `2430-021-160`, `4-30-128/72`, `4-30-60/72` y `2660-009-001`; registra INDOQ Central como sistema institucional citado, todavía no confirmado localmente.

El extracto de Diálisis cubre la solicitud de internamiento, handoff a Admisión/Enfermería, preparación de insumos, peso pre/post, integridad y cuidados del acceso vascular, vigilancia hemodinámica, escalamiento al médico, prescripción, técnica aséptica, educación y cierre de sesión. Identifica los formatos `2660-009-169`, `2660-009-103`, `2660-009-170`, `2660-009-174`, `2660-009-099`, `2660-009-102`, `2660-009-100`, `2660-009-101`, `2660-009-131` y `4-30-128/72`, así como el sistema institucional CIRC.

El registro mantiene todos los pasos como `local_observation_state=not_observed`, `local_adoption_state=unverified` y `activation_state=blocked`. CIRC tampoco se declara presente o integrado en HGR 1. Los formularios se describen por nombre/campos conocidos; no se copian muestras llenas ni datos sensibles. El modelo no activa la asignación autónoma de camas, decisiones de egreso, tratamiento dialítico ni actuación clínica de Enfermería.

### 4.4 ISSSTE Hospital General Querétaro — reglas de regionalización y evidencia fechada

El registro `config/service-operations/queretaro-issste-document-leads.v1.json` contiene **8 leads**: un documento institucional regional, el Manual General de Organización del ISSSTE, el Programa Institucional 2025–2030 y cinco comunicados de actividad/capacidad del Hospital General. Los ocho tienen revisión parcial del contenido público; **ninguno es un procedimiento clínico local íntegramente revisado**.

La fuente normativa-operativa más concreta localizada es **Reglas para la Regionalización Operativa del Sistema Institucional de Servicios de Salud en el ISSSTE**, revisión 0, elaborada el 06-06-2025 y publicada el 18-06-2025. Describe los tres niveles de atención, microregionalización, referencia/contrarreferencia y SIRECO. La tabla consultada ubica Querétaro en Región II e incluye al Hospital General Querétaro. Los indicadores agregados de Región II (población potencial, consultorios, camas y quirófanos) no deben asignarse sin más al Hospital General individual: el denominador y la distribución deben confirmarse con ISSSTE.

Las comunicaciones institucionales de 2026 son fuentes para orientar entrevistas:
- **18-10-2026:** quirófanos rehabilitados reportados en operación y camas/áreas de gineco-obstetricia, cirugía, medicina interna, pediatría y UCI de adultos; también refiere que la CMFEQ de San Juan del Río seguía en proceso previo a puesta en operación en esa fecha. El estado actual de CMFEQ continúa como desconocido por falta de una fuente posterior.
- **15-10-2026:** sala de hemodinamia y actividad de electroporación/ablación por campo pulsado para arritmias.
- **26-08-2026:** distribución reportada de 40 camas en cinco áreas del Hospital General.
- **05-09-2026:** jornada de cirugía de catarata.
- **31-10-2026:** dos procuraciones de tejido musculoesquelético y canalización a un banco de tejidos.

Ninguno de estos comunicados sustituye manuales de quirófano, Anestesia, Enfermería, UCI, Cardiología/Hemodinamia, Oftalmología, donación, archivo, farmacia, laboratorio, ingeniería biomédica o mantenimiento. En la búsqueda pública actual no se recuperó un paquete equivalente de procedimientos locales específicos del Hospital General ISSSTE; esto **no significa que no existan**. Se deben solicitar al custodio normativo y a las jefaturas locales el organigrama, manual de organización, procedimientos vigentes, formatos en blanco, anexos y protocolos autorizados.

## 5. MEDFLOW data model for Querétaro

The implementation maintains four distinct objects:

1. **Institution register:** the three legal/organizational authorities and their governance/funding relationships.
2. **Facility register:** five hospital sites with individual operational and public-evidence snapshots.
3. **Related non-hospital sites:** CETS, Unidad Estatal de Hemodiálisis and CRUM (SESA/SESEQ), plus ISSSTE CMFEQ San Juan del Río; separately tagged and excluded from hospital counts and hospital activation.
4. **Facility-to-service scope matrix:** exactly one discovery assignment for each of 155 canonical services at each hospital site.

This produces 775 site-service assignments (5 hospitals × 155 services). As of the current public-source pass:
- 62 assignments are `published_as_offered` and cite a facility-level public portfolio claim: 40 at SESA/SESEQ Hospital General, 13 at IMSS HGR 2 and 9 at ISSSTE Hospital General;
- 3 additional SESA Hospital General assignments are `historical_procedure_documented` based on official portal metadata: adult ICU, operating-room nursing shift handoff and water-quality monitoring;
- 710 assignments remain `unknown` because no sufficiently specific public claim or historical procedure lead has been mapped;
- all 775 remain `discovery_state = not_started` and `activation_state = blocked`;
- the 21 SESEQ document leads include 2 institution-level, 3 network-level and 16 service-level candidates. Zero full-text PDFs have been reviewed; historical documentation must not be treated as current service confirmation.
- HGR 1 and HGZ 3 have no service marked published-as-offered in this baseline; HGR 1 has separate historical evidence leads for sterilization contracting and hand hygiene.

This is deliberate. `published_as_offered` means only that an official source publicly lists or reports a service/capability. It is not equivalent to `confirmed_offered`, staffed capacity, active hours, observed work-as-done or readiness for automation. Each public claim must be confirmed by the institution. The validator checks that each published service assignment references a claim belonging to the same facility, each historical procedure lead remains blocked and distinct from current presence, and activation requires institution-confirmed presence plus approved discovery. The SESEQ document-lead register validates each document against its official source and scope; institution-specific IMSS and ISSSTE registries separately validate 28 manual/procedure/procurement/dated-activity leads, source evidence, candidate facilities and service mappings.

## 5.1 Servicio Universal de Salud: marco posterior y convenios de Querétaro

El 11-12-2026 se publicaron los Lineamientos para el acceso y la operación del SUS; entraron en vigor el 12-12-2026 y prevén primera etapa el 01-01-2027. El marco obliga a IMSS e ISSSTE; los servicios estatales de entidades no concurrentes pueden adherirse voluntariamente mediante convenio formal. Cada institución conserva personalidad, atribuciones, personal, activos, presupuesto, órganos de gobierno y administración. La red integrada no fusiona a las instituciones.

La situación por organización en MEDFLOW:

| Organización | Participación general | Estado de verificación MEDFLOW |
|---|---|---|
| IMSS | Obligatoria en los lineamientos generales | HGR 1 queda en alcance; la preparación, servicios, enlaces y sistemas locales se confirman |
| ISSSTE | Obligatoria en los lineamientos generales | Hospital General Querétaro queda en alcance; la preparación y el despliegue local se confirman |
| SESA/SESEQ | Incorporación estatal voluntaria mediante convenio formal cuando sea aplicable | No se ha verificado convenio estatal de incorporación al SUS |

El convenio `QRO-01-2021-ES` figura en la página oficial de convenios específicos publicada el 06-03-2025. El registro archivístico con corte a 31-03-2022 marca participación de Secretaría de Salud, IMSS e ISSSTE, firma/inicio 01-10-2021 y vigencia indicada como indefinida en ese corte. Aún debe obtenerse el texto firmado y sus anexos, identificar unidades y prestaciones, revisar modificaciones/terminación y confirmar la vigencia actual. No equivale a la incorporación formal de SESA/SESEQ al SUS.

Los lineamientos generales definen cuatro vías: acceso inmediato por riesgo; espontánea limitada a Consultorios de Primer Contacto y vacunación; programada/referida; y permanencia para continuidad de tratamientos específicos cuando cambia la institución responsable. En urgencias se realiza triage y atención clínica; si una unidad carece de capacidad, estabiliza y coordina transferencia. En la vía programada la institución verifica disponibilidad/aceptación antes de referir; no se traslada esa coordinación al paciente.

El intercambio clínico previsto es cifrado y de consulta de solo lectura en la institución receptora. Cada institución conserva la responsabilidad de sus registros originales; los lineamientos no ordenan una base clínica centralizada ni un HIS único. La interoperabilidad progresa en niveles técnico, sintáctico, semántico y organizacional, conforme a especificaciones oficiales por emitirse. Por tanto, MEDFLOW conserva un adapter boundary y bloquea conectores productivos hasta revisar la especificación oficial.

Al corte 19-12-2026, los instrumentos complementarios tienen fecha límite 31-12-2026: tarifas, modelo de acceso/navegación, protocolo de interrupciones, registro asistido, estándares de calidad/seguridad, gobernanza de datos/ciberseguridad, indicadores y lineamientos específicos. Deben volver a buscarse y revisarse al vencer el plazo; hasta entonces no se inventan interfaces, tarifas o reglas locales.

Documentos de la misma capa:
- `config/service-operations/queretaro-cross-institutional-sus-framework.v1.json`
- `config/service-operations/queretaro-imss-document-leads.v1.json` — 23 leads; 10 con revisión parcial, 13 solo metadatos y 0 de texto completo.
- `config/service-operations/queretaro-issste-document-leads.v1.json` — 12 leads; 12 con revisión parcial y 0 de texto completo.
- `config/service-operations/queretaro-imss-procedure-evidence-extracts.v1.json` — 5 extractos, 101 pasos y 59 referencias de formatos; todos permanecen no observados, pendientes de confirmación local y bloqueados.

El comunicado ISSSTE del 17-09-2026 documenta Triage Manchester en 23 salas y avance hacia el segundo nivel, pero no identifica al Hospital General Querétaro como sede implementadora. La adopción local permanece pendiente. El reglamento ISSSTE de surtimiento/abasto 49.1379.2022 sí incluye hospitales generales por ámbito institucional; los procedimientos y sistemas específicos del Hospital General deben confirmarse. Los comunicados nacionales de higiene de manos tampoco prueban auditoría o adherencia del sitio.

## 6. Institutional discovery protocol

The execution sequence, 27 interview role profiles, 16 document request packages, observation contexts, 10 workstreams, 9 fieldwork phases and 8 acceptance gates are maintained in `config/service-operations/queretaro-institutional-fieldwork-plan.v1.json` and the corresponding fieldwork plan. The first deep-dive sites are SESEQ HGQ, IMSS HGR 1 and ISSSTE Hospital General; HGR 2 is the IMSS comparator and HGZ 3 the phase-1b extension.

For each facility, collect the following, with source authority and responsible owner:

### Governance and legal
- current legal operator, facility owner, delegated authorities, current organigram and organizational manual;
- relationship between state, federal and social-security bodies;
- financial flows, employer/contracting authority and inter-institutional service agreements;
- access/eligibility rules, service population and cross-institution referral rules.

### Service portfolio and scope
- official service portfolio, specialty clinics, inpatient areas, urgent services, diagnostic areas, procedures and externalized services;
- site vs network ownership: which service exists at this site, which is shared, referred, outsourced or not offered;
- hours, shifts, coverage, on-call, staffed vs physical capacity and closures/suspensions.

### Work-as-done
- observation by shift/area, role interviews and safe form/system sampling;
- manual registers, forms, copies, spreadsheets, whiteboards, phone/radio patterns, emails, handoff practices and workarounds;
- actual task sequence, physical movement, waiting, re-entry, interruption, rework and exceptions.

### Digital and technical systems
- HIS/EHR, ADT, laboratory, radiology/PACS, pharmacy, billing, HR, payroll, inventory, maintenance, archive and external reporting systems;
- local integrations, identifiers, source-of-truth, file/manual exchange, downtime and reconciliation;
- medical devices, asset registers, maintenance logs, calibration, network and power dependencies.

### Institutional rulebook
- each rule linked to the applicable law/NOM, edition, clause, effective date, institutional policy, professional authority and test evidence;
- differences between state SESA, IMSS and ISSSTE workflows must remain explicit;
- cross-institution exchange is governed by agreement and receiving-system authority, not by a shared generic workflow assumption.

## 7. Public-source references

- SESEQ hospital directory and published portfolio: https://www.seseq.gob.mx/hospitales
- SESEQ institutional directory and hospital roles: https://www.seseq.gob.mx/directorio
- SESEQ administrative manuals and procedures: https://www.seseq.gob.mx/organizacion
- SESEQ 2026 archive inventory: https://www.seseq.gob.mx/img/varios/coord_arc/Inventario_General_de_Servicios_de_Salud_del_Estado_de_Queretaro_2026.pdf
- SESEQ 2026 archival classification: https://www.seseq.gob.mx/img/varios/coord_arc/Cuadro_General_de_Clasificacion_Archivistica_2026.pdf
- SESEQ 2026 document disposition: https://www.seseq.gob.mx/img/varios/coord_arc/Catalogo_de_Disposicion_Documental_2026.pdf
- IMSS directory: https://www.imss.gob.mx/directorio
- IMSS HGR 1 sterilization procurement record (2024): https://reposipot.imss.gob.mx/OOAD/QUERETARO/2%C2%B0%20Trimestre%202024/LICITACIONES%20E%20INVITACIONES/LA-50-GYR-050GYR075-N-84-2024/CONVOCATORIA%20esterilizacionB.pdf
- IMSS HGR 1 hygiene-of-hands report (2022): https://www.imss.gob.mx/prensa/archivo/202211/573
- IMSS HGR 2 official service/capacity snapshot (2026-04-30): https://www.imss.gob.mx/prensa/archivo/202604/233
- ISSSTE regionalization rules and DOF publication (2025-06-18): https://dof.gob.mx/2025/ISSSTE/Reglas-Regionalizacion-Operativa-del-ISSSTE.pdf
- IMSS official norms/manuals/procedures catalogue 2026: https://www.imss.gob.mx/normas-manuales-procedimientos-2026
- IMSS second-level hospital organization manual 2000-002-005: https://www.imss.gob.mx/sites/all/statics/pdf/manualesynormas/2000-002-005.pdf
- IMSS outpatient consultation procedure 2660-003-052: https://www.imss.gob.mx/sites/all/statics/pdf/procedimientos/2660-003-052.pdf
- IMSS dialysis procedure 2660-003-057: https://www.imss.gob.mx/sites/all/statics/pdf/procedimientos/2660-003-057.pdf
- IMSS perioperative procedure 2660-003-066: https://www.imss.gob.mx/sites/all/statics/pdf/procedimientos/2660-003-066.pdf
- IMSS HGR 1 HGR 2 HGZ 3 pathology procurement record (2024): https://reposipot.imss.gob.mx/OOAD/QUERETARO/1er%20Trimestre%202024/Licitaciones%20Publicas/LA-50-GYR-050GYR075-N-6-2024/CONVOCATORIA%20PATOLOGIA.pdf
- IMSS HGR 1 peroxide disinfection contract (2024): https://reposipot.imss.gob.mx/OOAD/QUERETARO/2%C2%B0%20Trimestre%202024/ADJUDICACIONES%20DIRECTAS/AA-50-GYR-050GYR075-N-93-2024/S4M0088_DESINFECCI%C3%93N%20PEROXIDO.pdf
- ISSSTE Querétaro infrastructure/service report (2026-10-18): https://www.gob.mx/issste/prensa/fortalece-issste-infraestructura-y-atencion-medica-en-queretaro?idiom=es
- ISSSTE Querétaro hemodynamics/electroporation (2026-10-15): https://www.gob.mx/issste/prensa/incorpora-hospital-general-del-issste-en-queretaro-tecnologia-de-ultima-generacion-para-tratar-arritmias-cardiacas
- ISSSTE Querétaro 40-bed area distribution (2026-08-26): https://www.gob.mx/issste/prensa/hospital-general-del-issste-en-queretaro-recibe-40-camas-nuevas-hospitalarias-se-instalaran-en-cinco-areas-de-atencion?state=published
- ISSSTE Querétaro cataract campaign (2026-09-05): https://www.gob.mx/issste/prensa/beneficia-hospital-general-del-issste-en-queretaro-a-109-derechohabientes-en-jornada-de-cirugia-de-catarata?idiom=es-MX
- ISSSTE Querétaro donation/procurement of corneas and musculoskeletal tissue (2026-07-02): https://www.gob.mx/issste/prensa/realiza-hospital-general-del-issste-en-queretaro-donaciones-de-corneas-y-tejido-musculoesqueletico
- Federal 2026 Querétaro hospital designation list: https://www.gob.mx/salud/articulos/recomendaciones-de-salud-durante-los-eventos-del-mundial-en-mexico-2026
- ISSSTE equipment report (2024-12-08): https://www.gob.mx/issste/videos/nuevos-equipos-medicos-en-el-hospital-general-queretaro
- 2026 U013 coordination agreement (SESEQ/IMSS-Bienestar): https://www.seseq.gob.mx/img/juridico/U013_2026_TOTAL_FIRMADO.pdf

## 8. Acceptance boundary

This baseline validates site identity, institutional separation, source references and discovery backlog completeness. It does not prove:
- every named service is currently active or staffed;
- any published equipment count is still current;
- every procedure listed in SESEQ remains in force;
- current facility organigrams or delegated authorities have been approved;
- actual task steps, manual formats, EHR/HIS applications or interfaces have been observed;
- any site is ready for MEDFLOW activation.

No site or site-service assignment may become active until the institution has reviewed its evidence, actual processes, roles, forms, data authority, exception paths, risk controls, tests and sign-off. A document lead is not sufficient for activation: its full text, current version and local applicability must be reviewed, and the actual process must still be observed.
