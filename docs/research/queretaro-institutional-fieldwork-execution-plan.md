# MEDFLOW — Plan de levantamiento institucional y trabajo de campo en Querétaro

- **ID:** MEDFLOW-QRO-FIELD-001
- **Versión:** 1.0.0-draft
- **Corte de investigación:** 2026-12-19
- **Estado:** plan preparado; requiere autorización escrita de cada institución
- **Plan machine-readable:** `config/service-operations/queretaro-institutional-fieldwork-plan.v1.json`
- **Registros relacionados:** `queretaro-reference-institutions.v1.json`, `queretaro-facility-service-scope.v1.json`, `queretaro-seseq-hgq-document-leads.v1.json`, `queretaro-imss-document-leads.v1.json`, `queretaro-issste-document-leads.v1.json`, `queretaro-cross-institutional-sus-framework.v1.json`
- **Validación:** `npm run medflow:service-operations:validate`

## 1. Alcance de la primera ola

La primera ola de investigación de MEDFLOW en Querétaro comprende tres hospitales que pertenecen a autoridades diferentes:

| Institución | Sede | Código | Papel |
|---|---|---|---|
| SESA/SESEQ | Hospital General de Querétaro | `QRO.SESA.HGQ` | Referencia estatal primaria |
| IMSS | Hospital General Regional No. 1 Querétaro | `QRO.IMSS.HGR1` | Referencia IMSS primaria |
| ISSSTE | Hospital General Querétaro | `QRO.ISSSTE.HGQ` | Referencia ISSSTE primaria |

El alcance regional conserva además:
- **Comparador IMSS:** HGR No. 2 El Marqués (`QRO.IMSS.HGR2`).
- **Fase 1b:** HGZ No. 3 San Juan del Río (`QRO.IMSS.HGZ3.SJR`).
- **Watchlist de sitios relacionados, no hospitales:** CETS, Unidad Estatal de Hemodiálisis, CRUM y CMFEQ ISSSTE San Juan del Río.

El antiguo Hospital General estatal de avenida 5 de Febrero está excluido del baseline: SESEQ documentó que el nuevo Hospital General comenzó a operar el 26-02-2021. No debe confundirse con el HGR 1 del IMSS, que sí se encuentra en la zona de 5 de Febrero/Calzada Zaragoza.

## 2. Situación pública de partida

El registro regional mantiene cinco hospitales y 155 servicios canónicos por sede: **775 asignaciones servicio-sede**. Todas continúan sin activación y pendientes de descubrimiento.

| Sede | Publicado como ofrecido | Procedimiento histórico | Desconocido | Activo |
|---|---:|---:|---:|---:|
| Hospital General SESA/SESEQ | 40 | 3 | 112 | 0 |
| HGR 1 IMSS | 0 | 0 | 155 | 0 |
| HGR 2 IMSS | 13 | 0 | 142 | 0 |
| HGZ 3 IMSS | 0 | 0 | 155 | 0 |
| Hospital General ISSSTE | 9 | 0 | 146 | 0 |
| **Total** | **62** | **3** | **710** | **0** |

Los estados publicados o históricos no demuestran que un servicio esté actualmente dotado, abierto en todos los turnos, atendido por plantilla propia o ejecutado conforme al documento hallado. Un estado desconocido no significa que el servicio no exista.

### 2.1 Identidad y límites de los sitios

**SESA/SESEQ Hospital General.** El directorio de SESEQ identifica CLUES `QTSSA001752`, Av. José Antonio García Jimeno No. 1000, Col. Ex Hacienda la Capilla, C.P. 76180. Publica consulta externa, hospitalización, laboratorio, imagenología, urgencias y múltiples especialidades. El directorio reporta 24 horas para la sede; eso no prueba que cada especialidad o apoyo tenga cobertura continua por separado.

**IMSS HGR 1.** El directorio oficial del IMSS lo identifica como hospital en Calle 5 de Febrero y Calzada Zaragoza s/n, Col. Centro, C.P. 76000. La cartera actual por turno, capacidad dotada, roles, sistemas y contratos debe levantarse en la unidad. La compra/contrato subrogado de esterilización de 2024 y la comunicación de higiene de manos de 2022 son antecedentes históricos, no prueba de operación actual.

**ISSSTE Hospital General Querétaro.** Comunicados oficiales de 2026 reportan quirófanos rehabilitados en operación, camas para gineco-obstetricia, cirugía, medicina interna, pediatría y UCI de adultos, y actividad de hemodinamia/electroporación. Son pistas fechadas para entrevistar y observar, no una cartera exhaustiva ni un inventario actual de plantilla y capacidad.

### 2.2 Sitios SESEQ que no deben confundirse con el Hospital General

El directorio estatal muestra registros separados:

- **CETS**, CLUES `QTSSA012125`, en el mismo domicilio del HGQ. La fila del CETS marca donación disponible; la del HGQ marca donación no disponible. Debe quedar separado hasta verificar gobierno, personal, custodia, laboratorio y transferencia de productos. No asignar automáticamente `BLOOD.BANK` al HGQ.
- **Unidad Estatal de Hemodiálisis**, CLUES `QTSSA012590`, Av. Fray Luis de León No. 2990, Centro Sur. Tiene su propia fila y horario. El HGQ también publica nefrología/diálisis; hay que descubrir si existen dos rutas, una derivación o un modelo compartido.
- **CRUM**, Av. 5 de Febrero No. 101 Sur, Virreyes, listado como centro separado con horario 24 horas y funciones prehospitalarias/regulación. No es el servicio intrahospitalario de Urgencias.
- **Hospital de Especialidades del Niño y la Mujer**, CLUES `QTSSA001740`, es otro hospital estatal, fuera de la primera ola y candidato de expansión posterior.

## 3. Separación institucional obligatoria

SESA/SESEQ, IMSS e ISSSTE se modelan como autoridades distintas. Para cada sede se debe determinar por separado:
1. entidad operadora y fundamento jurídico;
2. propietario/administrador del inmueble y de los activos;
3. patrón laboral y autoridad de contratación;
4. autoridad clínica, profesional y de enfermería;
5. autoridad de compras, almacén, finanzas y proveedores;
6. custodio/responsable del expediente y de los sistemas;
7. responsable del tratamiento de datos y encargados;
8. elegibilidad, derechohabiencia, referencia y contrarreferencia;
9. delegaciones, suplencias, firmas y límites de aprobación;
10. acuerdos para los handoffs entre instituciones.

El convenio U013 con IMSS-Bienestar se registra como relación de financiación/subsidio. No prueba por sí solo transferencia de operación, patrón laboral, compras, autoridad clínica o custodia de expedientes.

## 4. Diez workstreams obligatorios

| ID | Área de investigación | Resultado exigido |
|---|---|---|
| QRO.WS.01 | Gobernanza, personalidad y autoridad | Carta de institución/sede, mapa de autoridad y relación interinstitucional |
| QRO.WS.02 | Cartera y alcance de servicios | Matriz 155 servicios × sede, con presencia, propietario, ubicación, turnos, capacidad y subrogación |
| QRO.WS.03 | Roles, credenciales y autoridad | RACI, privilegios, delegaciones, suplencias y firmas |
| QRO.WS.04 | Flujo del paciente | Mapas de acceso, identidad, ADT, camas, transferencia, egreso y referencia |
| QRO.WS.05 | Trabajo clínico y procedimientos | Inventario atómico de tareas, procesos BPMN, formatos clínicos y human gates |
| QRO.WS.06 | Diagnóstico, farmacia, sangre y dispositivos | Orden a resultado, muestra/estudio, control de calidad, dispensación y trazabilidad |
| QRO.WS.07 | Administración, RR. HH., compras y finanzas | Flujos de personal, turnos, requisiciones, compras, inventario, costos y reportes |
| QRO.WS.08 | Servicios generales e infraestructura | Agua, energía, gases, limpieza, alimentos, ropa, RPBI, transporte, seguridad y biomédica |
| QRO.WS.09 | Calidad, seguridad, epidemiología y cumplimiento | Incidentes, vigilancia, IPC, PROA, CAPA, auditoría y matriz normativa |
| QRO.WS.10 | Sistemas, datos, interoperabilidad y automatización | Inventario de aplicaciones, dispositivos, fuentes de verdad, interfaces, KPIs y safety cases |

Cada workstream debe producir artefactos y fuentes de evidencia, no solo notas narrativas.

## 5. Entrevistas por rol

El plan machine-readable contiene 27 perfiles de entrevista. Como mínimo deben participar, por cada institución y sede: Dirección, Dirección/Subdirección Médica, Enfermería, Administración, Recursos Humanos, Calidad/Seguridad del Paciente, Epidemiología, Estadística/Archivo Clínico, Enseñanza, Urgencias, Admisión/ADT, Laboratorio/Patología, Imagenología, Farmacia, Banco/Servicio de Sangre o CETS cuando aplique, Cirugía/Anestesia/CEyE, Trabajo Social, Nutrición, Ingeniería Biomédica, Mantenimiento, TI, Seguridad de la Información/Privacidad, Adquisiciones/Almacén y Finanzas.

Por cada proceso se entrevista al ejecutor, verificador, aprobador y servicio receptor. Una entrevista con la jefatura no sustituye la observación del trabajo operativo.

## 6. Documentos que deben solicitarse

Prioridad **P0**:
- manual de organización vigente, organigrama aprobado y manual específico de la sede;
- cartera de servicios, horarios, ubicación, capacidad y servicios subrogados/compartidos;
- descripciones de puesto, credenciales, privilegios, delegaciones y firmas;
- procedimientos, guías y protocolos vigentes por servicio;
- formatos en blanco de notas, órdenes, solicitudes, registros, etiquetas, bitácoras, censos y reportes;
- inventario de HIS/EHR/ADT, LIS, RIS/PACS, farmacia, ERP, RH, nómina, archivo y sistemas locales;
- mapa de integraciones, archivos, APIs, dispositivos y transferencias manuales;
- rosters agregados por rol/turno, sin nombres personales innecesarios;
- censos e indicadores agregados, definiciones de denominador, reloj y fuente;
- contratos/alcances de servicios externos;
- inventario documental, cuadro de clasificación, retención y disposición;
- aviso de privacidad, matrices de acceso, transferencias y seguridad.

Prioridad **P1**:
- activos, calibración y mantenimiento;
- contingencias de red, electricidad, HIS, laboratorio y equipos;
- formatos de incidentes, auditorías, CAPA, vigilancia e infecciones;
- compras, almacén, facturas, costos y reportes administrativos.

Cada documento debe registrar ID, folio, emisor, sede, responsable, versión, aprobación, vigencia, fecha de revisión, documento sustituido y SHA-256. El título/fecha del portal no sustituye la lectura del PDF completo.

### 6.1 Documentos SESEQ que requieren revisión prioritaria

El portal SESEQ publica el Manual de Organización General 2026 (01-12-2026), el Organigrama 2026 (09-03-2026), Epidemiología del HGQ (29-04-2025), Nutrición/Dietética y Hemodiálisis (26-08-2024), RPBI, calidad del agua, Ingeniería Biomédica y procedimiento quirúrgico (2024), Archivo Clínico/Estadística (26-12-2023), Urgencias (27-01-2023), UCI Adultos (31-03-2023), Medicina Interna (17-03-2023), Patología, Clínica del Dolor, Trabajo Social, referencia/contrarreferencia, enlace de turno de Enfermería en quirófano y transferencia de material a CEyE.

El registro de documentos mantiene 21 leads, pero **cero de sus PDFs está marcado como texto completo revisado** en el paquete actual: los enlaces directos no fueron recuperables por el cliente de investigación. Es necesario obtenerlos por una ruta oficial autorizada, verificar vigencia/supersesión y después contrastar cada procedimiento con el trabajo real. No derivar reglas de operación a partir del título del documento.

### 6.2 Registros documentales específicos de IMSS e ISSSTE

Además de las 21 pistas documentales de SESEQ, MEDFLOW mantiene dos registros institucionales independientes:

| Institución | Leads | Revisión parcial del contenido | Solo metadatos | Revisión íntegra |
|---|---:|---:|---:|---:|
| IMSS — HGR 1 / marco de segundo nivel | 22 | 9 | 13 | 0 |
| ISSSTE — Hospital General / Región II | 6 | 6 | 0 | 0 |

**IMSS.** El catálogo normativo público 2026 identifica por clave y título el Manual de Organización de segundo nivel `2000-002-005`, Consulta Externa `2660-003-052`, Diálisis `2660-003-057`, proceso quirúrgico `2660-003-066`, Hospitalización `2660-003-056`, Enfermería `2660-003-053`, Urgencias `2660-003-045`, Trabajo Social `2660-003-027`, Nutrición/Dietética `2660-003-012`, distribución de alimentos `2660-003-013`, control de medicamentos `2660-003-023`, vigilancia epidemiológica `2B50-B03-001`, seguridad del paciente `2K10-003-002`, expediente clínico en papel `2B52-003-003`, procuración/donación `2G00-003-002`, seguridad del paciente `2000-001-035` y recepción de insumos `2B60-003-001`.

Los PDFs de Manual, Consulta Externa, Diálisis y Cirugía tienen extractos revisados de manera parcial. Se identifican formatos candidatos (por ejemplo, `4-30-6/17`, `4-30-8/98`, `4-30-128/72`, `4-30-200`, `2660-009-154`, `2660-009-155`, `2660-009-156`, `4-30-59/17`, `4-30-27/17` y `4-30-IQ-1/87`). Ninguno se declara vigente en HGR 1 hasta obtener la copia local autorizada, anexos en blanco, versión y aprobación.

El registro IMSS también preserva antecedentes de contratación/actividad del HGR 1: esterilización subrogada 2024, desinfección por peróxido 2024, contratación de proceso/interpretación de Anatomía Patológica 2024, procuración de órganos/tejidos 2025 e higiene de manos 2022. Los contratos y comunicados son evidencia fechada, no procedimientos ni prueba de contrato vigente. Debe confirmarse la modalidad real y actual de cada servicio, quién recibe, valida, custodia, presta, supervisa y cierra.

**ISSSTE.** Las Reglas para la Regionalización Operativa (2025) describen niveles, microregionalización, referencia/contrarreferencia y SIRECO, e incluyen Querétaro en Región II. El Manual General de Organización (2010) limita su ámbito directo a unidades centrales y remite hospitales/desconcentradas a sus reglamentos orgánicos propios; por tanto, debe solicitarse el Reglamento Orgánico y Manual de Organización del Hospital General. El Programa Institucional 2025–2030 define líneas de acción sobre reuniones diarias, indicadores, Cero Filas, tablero de productividad, abasto y alertas; se usa para mapear indicadores y gobierno, no como SOP clínico local. Se registran además cinco comunicados de 2026 sobre quirófanos/camas, hemodinamia/electroporación, catarata y procuración. Esos comunicados no sustituyen procedimientos locales.

No se recuperó en el paquete público actual un manual de organización o SOP clínico específico del Hospital General ISSSTE comparable a los procedimientos IMSS; eso no prueba que no existan. Deben pedirse al custodio normativo, Dirección Médica, Enfermería, Administración, Archivo y cada jefatura, junto con los formatos en blanco y su control de versiones.

Los registros y el validador separan `catalogue_listing`, `direct_document`, `procurement_record`, `dated_communication` y `official_legal_publication`. También mantienen `candidate_pending_local_confirmation` o `applicable_by_institutional_scope_pending_local_confirmation`: los documentos nacionales de segundo nivel no se convierten por defecto en procedimientos aprobados de HGR 1 ni del HG ISSSTE.

### 6.3 Primeros extractos de proceso y formularios

Como puente entre la bibliografía y los expedientes de servicio, se añadió `config/service-operations/queretaro-imss-procedure-evidence-extracts.v1.json`: cinco extractos del HGR 1 a nivel de candidatos (Hospitalización 2660-003-056, Diálisis 2660-003-057, Consulta Externa 2660-003-052, Cirugía 2660-003-066 y Farmacia 2660-003-023), con **101 pasos, 59 referencias de formularios/anexos y cinco referencias de sistemas** (CIRC, MoCE, Agenda electrónica, INDOQ Central y SAIF). El validador compara cada extracto con el documento fuente, la sede y los servicios canónicos; comprueba páginas, pasos y formularios y mantiene el estado de observación local en `not_observed`, la adopción en `unverified` y activación `blocked`.

Este trabajo permite preparar guías de entrevista y formularios digitales candidatos, pero no sustituye la observación del HGR 1, la versión local de cada anexo, ni la verificación de servicios ofrecidos. En particular, la presencia de Diálisis, la aplicación local del proceso de Farmacia y el uso de CIRC, MoCE, Agenda electrónica, INDOQ Central y SAIF en HGR 1 siguen sin confirmar. El procedimiento 1082-003-001, al que remite el flujo de Farmacia para entrega/recepción, sigue pendiente de lectura.

## 7. Observación y muestreo

Cada servicio debe observarse en las once modalidades contractuales: papel, captura manual digital, teléfono/radio, correo/mensajería, hojas de cálculo, acciones físicas, juicio cognitivo, datos de dispositivo, software, integración y workaround.

Contextos a cubrir cuando sean pertinentes: turno matutino, vespertino, nocturno, día laborable, fin de semana/festivo, rutina, sobrecarga, alta acuidad, bajo volumen, downtime, handoff externo y operación entre sedes.

No existe un número fijo de observaciones para todos los servicios. El propietario del proceso, Calidad y Seguridad determinan una muestra basada en volumen, variabilidad, frecuencia y severidad de error. Un evento raro de alto riesgo requiere análisis experto, incidentes/near misses y simulación, además de observación rutinaria. El tiempo activo de trabajo se separa del tiempo de espera.

Cada microtarea registra: disparador, actor/autoridad, dato fuente, formato, sistema/dispositivo, acción física/cognitiva/digital, secuencia, tiempo activo, espera, interrupción, reentrada, retrabajo, handoff, salida, evidencia, excepción y condición de cierre.

Estados permitidos:
- `observed_confirmed`: observado y triangulado;
- `documented_confirmed`: confirmado por documento/sistema y dueño;
- `prescribed_only`: existe en procedimiento, no observado;
- `ruled_out_with_evidence`: demostrado como no aplicable/no ejecutado;
- `unknown`: evidencia insuficiente.

## 8. Automatización segura

La unidad de automatización es la acción atómica:
- read-only: consultar, comparar, mostrar y medir;
- candidate generation: sugerir coincidencias, extraer, resumir y preparar borradores;
- reversible administrative: crear tareas, enrutar, recordar y asignar colas bajo regla aprobada;
- human approval required: preparar una operación y esperar aprobación autenticada;
- prohibited autonomous action: diagnóstico, prescripción, cambio de tratamiento, juicio profesional, consentimiento, decisión de triage, firma o liberación de productos sin autoridad humana.

La voz/escritura puede convertir información en borrador, reconstruir texto y proponer campos; el profesional corrige, confirma y firma. Una caída administrativa no debe bloquear automáticamente una atención urgente. Toda excepción requiere un camino humano y reconciliación posterior.

## 9. Fases del trabajo y entregables

El plan implementado define nueve fases:
1. autorización institucional;
2. perfil legal/organizacional;
3. cartera y capacidad por sede;
4. recuperación y lectura de documentos;
5. observación del trabajo real;
6. expedientes, BPMN, DMN, formularios y fuentes;
7. diseño objetivo y safety cases de automatización;
8. validación/pruebas/aceptación;
9. piloto limitado y decisión de activación.

Por sede deben quedar: carta institucional, cartera servicio-sede validada, matriz de roles, proceso as-is, inventario de actividades, formatos y registros, diccionario de datos, inventario de sistemas, rulebook, safety case, baseline/KPIs, registro de brechas, target state y paquete de aceptación.

## 10. Gates de activación

Un servicio/sede no puede activarse hasta demostrar: autorización; operador y autoridad verificados; presencia y propiedad del servicio confirmadas; trabajo real observado/triangulado; documentos completos y vigentes; roles/credenciales y datos aprobados; reglas y tablas probadas; excepciones/downtime; riesgos mitigados o aceptados; métricas de baseline; pruebas y firmas de aceptación.

El validador de MEDFLOW reconcilia el plan contra los tres registros canónicos, verifica los cinco hospitales, 155 servicios por sede y los 775 assignments. Mantiene los cuatro sitios relacionados en watchlist y evita que CETS, la Unidad Estatal de Hemodiálisis o CRUM se conviertan en departamentos del Hospital General por compartir institución o domicilio.

## 11. Estado real

La documentación, el registro estructurado, el contrato JSON Schema, el validador y las pruebas están incorporados en la rama de trabajo de MEDFLOW. El estado sigue siendo `draft / not_started`: no hay autorización institucional de campo, entrevistas oficiales completadas, PDFs del portal SESEQ revisados íntegramente ni observaciones reales. No se afirma que MEDFLOW esté instalado, conectado o autorizado en ninguna de las sedes.
