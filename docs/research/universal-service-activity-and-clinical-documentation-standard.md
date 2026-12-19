# MEDFLOW — Protocolo Universal de Actividades, Registros y Profundidad Clínica

- **ID:** MEDFLOW-UNIV-ACT-CLIN-001
- **Versión:** 1.0.0-draft
- **Fecha de corte:** 19-12-2026
- **Estado:** requiere revisión clínica, jurídica, de privacidad, archivo y gobierno institucional
- **Ámbito inicial:** Hospital General de Querétaro (SESA/SESEQ), HGR No. 1 IMSS y Hospital General ISSSTE Querétaro.
- **Protocolo estructurado:** `config/service-operations/universal-service-activity-protocol.v1.json`
- **Contrato de actividad:** `contracts/service-operations/v1/universal-service-activity-record.schema.json`
- **Estándar de profundidad clínica:** `config/service-operations/clinical-documentation-depth-standard.v1.json`
- **Contrato del estándar:** `contracts/service-operations/v1/clinical-documentation-depth-standard.schema.json`
- **Registro de evidencia:** `config/service-operations/clinical-documentation-evidence-register.v1.json`

## 1. Decisión central

Una historia clínica exhaustiva no es la que contiene más palabras. Es la que permite reconstruir de manera fiable:

1. qué ocurrió y en qué contexto;
2. qué información estaba disponible y de dónde provenía;
3. quién observó, preguntó, midió, ejecutó, revisó y decidió;
4. qué hallazgos y riesgos fueron relevantes;
5. qué alternativas y decisiones se consideraron cuando eran materiales;
6. qué intervención se realizó y qué respuesta produjo;
7. qué se explicó, preguntó, aceptó o rechazó;
8. qué se comunicó, transfirió y recibió;
9. qué quedó pendiente, quién lo asumió y cómo se cerró;
10. qué documento fue firmado, corregido, exportado o conservado.

MEDFLOW debe estandarizar la trazabilidad y los contratos de datos, pero no imponer un formulario extenso idéntico a todos los servicios. El contenido depende del tipo documental, el contexto, el riesgo, la complejidad, la norma aplicable y la política institucional.

La documentación no sustituye la atención debida, la pericia, el juicio profesional, la comunicación ni la continuidad del cuidado. Un expediente más largo no garantiza mejor medicina ni inmunidad frente a una reclamación.

## 2. Fuentes normativas y fuerza de la evidencia

### 2.1 Obligaciones mexicanas

**NOM-004-SSA3-2012 — Del expediente clínico.** El sistema oficial de normalización consultado al 19-12-2026 la marca vigente. Establece integración, conservación y requisitos por tipo de documento. Incluye historia clínica; notas de evolución; urgencias; ingreso y evolución hospitalaria; consulta especializada; cirugía/anestesia; reportes de diagnóstico; consentimientos; referencia/traslado y egreso voluntario. Define un mínimo de conservación de cinco años desde el último acto médico. Esto es un piso, no una instrucción de purga automática a los cinco años.

**NOM-024-SSA3-2012 — Sistemas de información de registro electrónico para la salud.** La ficha oficial consultada la marca vigente. Añade exigencias de estructura, intercambio, seguridad, integridad y trazabilidad para SIRES. La interoperabilidad no se agota en exportar documentos ni justifica crear un repositorio clínico central con autoridad sobre los expedientes fuente.

**Protección de datos 2025.** Se deben aplicar de forma diferenciada la Ley General de Protección de Datos Personales en Posesión de Sujetos Obligados a los organismos públicos y la Ley Federal de Protección de Datos Personales en Posesión de los Particulares en los escenarios privados correspondientes. Los datos de salud son sensibles. Base legal, finalidad, encargado/responsable, transferencias y excepciones deben revisarse por institución. El consentimiento clínico para un acto médico no es lo mismo que la base jurídica para tratar datos personales.

**Ley General de Archivos.** Para sujetos obligados, la conservación y disposición documental se vinculan con series, catálogos, valores documentales y plazos institucionales. Por tanto, el mínimo de NOM-004 no debe transformarse en una regla universal de eliminación de registros.

### 2.2 Criterio judicial mexicano

La Primera Sala de la SCJN resolvió el Amparo Directo 7/2021 el 17-01-2024. En ese caso concreto, examinó un deber reforzado de información en una cirugía satisfactiva, los riesgos individuales derivados de los antecedentes de la paciente y la relevancia de conservar evidencia de las comunicaciones. También consideró que la falta de registro de las condiciones del material retirado impidió reconstruir hechos clínicamente relevantes.

Este precedente sirve para diseñar documentación del proceso de información y de hallazgos materiales. No debe generalizarse como garantía contra demandas, regla automática de responsabilidad para cualquier procedimiento o sustituto de asesoría legal institucional.

### 2.3 Literatura de investigación

El registro de evidencia estructurado incluye los siguientes hallazgos:

- **Tsou et al. (2017), revisión sistemática sobre copy/paste:** el reutilizado puede propagar errores, crear inconsistencias internas y generar note bloat. Recomienda hacer identificable el texto reutilizado, conservar su fuente y verificar exactitud, relevancia y vigencia antes de firmar.
- **Zegers et al. (2011), 7,926 ingresos en 21 hospitales de Países Bajos:** la mala calidad de la información registrada se asoció con mayor frecuencia de eventos adversos; la ausencia de componentes también dificultó su detección en auditorías retrospectivas. Es una asociación observacional, no una estimación para Querétaro ni prueba causal.
- **Wahyuni et al. (2024), revisión sistemática de documentación electrónica de enfermería:** 15 estudios incluidos reportaron efectos positivos en documentación, seguridad y calidad de enfermería, pero señalaron que se necesita estructura lógica y estándares. La evidencia no es específica de hospitales mexicanos.
- **Pallaci et al. (2025), revisión sobre documentación médico-legal en urgencias:** el expediente es una fuente central para reconstruir una atención tiempo después; el registro debe ser útil para el siguiente profesional, el paciente y quien revise legalmente el caso. Es una revisión de contexto estadounidense.
- **Vukmir (2024), revisión sobre documentación médico-legal y EHR:** el expediente electrónico mejora integración y reproducibilidad, pero también puede introducir atajos, problemas de eficiencia, fiabilidad y riesgo médico-legal. Recomienda evaluación continua y participación multidisciplinaria.
- **Virapongse et al. (2008), estudio de EHR y reclamaciones pagadas en consultorio:** el resultado sin ajustar favoreció a usuarios de EHR, pero tras ajuste por variables clínicas y de práctica la asociación dejó de ser estadísticamente significativa (OR ajustado 0.69; IC 95% 0.40–1.20; p=.18). Los autores calificaron los resultados como inconclusos.
- **Estudio retrospectivo de Colorado (2013):** el uso de EHR por sí solo tampoco mostró un efecto ajustado concluyente sobre reclamaciones. Es una advertencia contra prometer que digitalizar equivale a reducir demandas.
- **CONAMED, Modelo Mexicano de Arbitraje Médico (2023):** el consentimiento informado debe ser un proceso de información suficiente e idónea, no solo una firma; su material de revisión contempla expediente, consentimiento, egreso voluntario, resultados, recetas y razonamiento.

**Conclusión de evidencia:** no existe un número universal de palabras, secciones o páginas que proteja contra una reclamación. La arquitectura debe favorecer información exacta, relevante, atribuible, temporalmente íntegra, basada en fuentes y suficiente para la decisión. No debe incentivar documentación defensiva, redundante, inventada o desproporcionada.

## 3. El registro universal de actividad

El contrato `universal-service-activity-record.v1` define una unidad transversal para cualquier servicio. La actividad puede ser clínica, operativa, administrativa, técnica, de seguridad, logística, financiera o regulatoria.

### 3.1 Datos mínimos de cada actividad

| Dimensión | Datos que deben quedar vinculados |
|---|---|
| Identidad institucional | tenant, organización, establecimiento, servicio, proceso y actividad |
| Sujeto | paciente, encuentro, muestra, fármaco, dispositivo, activo, personal, servicio o sistema; siempre mediante referencia opaca |
| Evento | tipo de evento, hora en que ocurrió, hora de registro, zona horaria, secuencia, correlación y causalidad |
| Actor/autoridad | ejecutor, autor del registro, rol, credencial/privilegio, ámbito de autoridad, supervisor, revisor y firmante |
| Propósito | atención directa, coordinación, administración, calidad, seguridad, investigación, facturación o cumplimiento; finalidad y base legal referenciadas |
| Disparador | solicitud, llegada, alarma, orden, calendario, excepción, evento clínico o condición que inicia la tarea |
| Trabajo ejecutado | acción manual en papel/digital/física/cognitiva, comunicación, dispositivo, sistema o automatización; pasos, herramientas y tiempos |
| Entradas y fuentes | órdenes, antecedentes, formularios, documentos, muestras, resultados, sistema origen, versión, autor y hash |
| Decisión | si se tomó una decisión, tipo, responsable, fundamento/evidencia, incertidumbre y alternativas consideradas cuando sea material |
| Salidas | documento, resultado, traslado, registro, tarea, recurso, solicitud, producto, mensaje o cambio de estado |
| Resultado | completada, parcial, no completada, cancelada, diferida, rechazada, transferida o indeterminada |
| Handoff | emisor, receptor, fecha, información entregada, aceptación/rechazo, motivo, escalamiento y cierre |
| Excepción y riesgo | dato no disponible, rechazo, caída, falta de recurso, detención de seguridad, impacto y mitigación |
| Integridad | versión, SHA-256, versión anterior, motivo y evento de modificación |
| Privacidad | clasificación, política de acceso, finalidad, retención, consentimiento cuando aplique y legal hold |

Una actividad que no produjo resultado también se registra. “No realizado”, “cancelado”, “rechazado”, “no disponible” y “sin evaluación” no significan lo mismo.

### 3.2 Una actividad no sustituye una nota clínica

Ejemplo: la administración de un medicamento genera un registro de actividad con producto, dosis administrada, vía, hora, responsable, respuesta, evento adverso y enlace a la orden fuente. Pero no sustituye la prescripción original, la evolución médica, la nota de enfermería ni el reporte de farmacovigilancia cuando estos documentos son requeridos.

El mismo principio aplica a una cirugía, una transfusión, un estudio de laboratorio, un traslado, una referencia o una entrega de turno.

## 4. Ocho capas de información

MEDFLOW conserva separación entre:

1. **Source artifact:** documento, formulario, audio/foto autorizado, resultado o mensaje original con custodia y hash.
2. **Normalized fact:** afirmación atómica normalizada con valor, unidad, temporalidad, fuente y revisión.
3. **Service activity:** evento/acción que ejecuta el proceso y vincula actores, entradas, salidas, decisiones, evidencia y resultado.
4. **Clinical document:** historia, nota, orden, resultado, consentimiento, informe quirúrgico, referencia, alta u otro documento regulado.
5. **Workflow state:** cola de tareas, espera, asignación, respuesta, aceptación, escalamiento y cierre.
6. **Audit event:** acceso, consulta, modificación, firma, exportación, override, break-glass y retención.
7. **Derived summary:** síntesis clínica longitudinal versionada con enlaces a las fuentes, ventana temporal y datos faltantes.
8. **Regulatory export:** paquete autorizado con selección de documentos, manifiesto, versión y trazabilidad.

El sobre de eventos usa el contrato CloudEvents MEDFLOW v2 existente. Los mensajes de cola transportan referencias seguras, no notas clínicas, nombre, CURP ni texto de expediente. Los objetos con datos de salud se recuperan desde almacenamiento cifrado y autorizado.

## 5. Profundidad de documentación T0–T3

La profundidad se determina por el tipo de documento y luego se ajusta por riesgo, incertidumbre, invasividad, irreversibilidad, vulnerabilidad, complejidad de decisión y número de transferencias. Los cuatro niveles complementan los mínimos NOM; no los reemplazan.

| Nivel | Uso | Profundidad requerida |
|---|---|---|
| **T0** | Actividad administrativa/operativa sin decisión clínica | Evento, actor, hora, fuente/entrada, salida, estado, excepción y evidencia |
| **T1** | Atención/intervención rutinaria y estable de bajo riesgo | Estado actual relevante, mediciones pertinentes, acción y respuesta, plan/continuidad |
| **T2** | Decisión clínica, resultado, cambio terapéutico o coordinación | Evolución temporal, datos y resultados revisados, problemas, incertidumbre, decisión y fundamento material, alternativas pertinentes, plan y propietario de pendientes |
| **T3** | Urgencia, procedimiento invasivo/irreversible, consentimiento/rechazo, traslado complejo o evento grave | Cronología precisa; situación y riesgos individuales; hallazgos; decisión y alternativas; información/comprensión/consentimiento; intervención, equipo, complicaciones/respuesta; comunicación, aceptación del handoff y continuidad |

La documentación no aumenta por “defensividad”. Un hallazgo negativo solo se registra si se evaluó y es pertinente. El silencio, un espacio vacío o la ausencia de una medición no se convierte en “normal”.

## 6. Perfiles documentales clínicos

El estándar incluye 18 perfiles en el registro machine-readable. La siguiente tabla resume su selección y foco.

| Perfil | Nivel base | Información de profundidad |
|---|---:|---|
| Historia clínica ambulatoria | T2 | Antecedentes, padecimiento actual y tratamientos previos, ROS, exploración acorde a especialidad, signos, estudios, problemas, pronóstico y terapia |
| Evolución ambulatoria | T1 | Cambios, vitals relevantes, resultados, problemas, pronóstico y plan |
| Nota inicial de Urgencias | T3 | Cronología, triage/prioridad por profesional, signos, interrogatorio, exploración, estudios, diagnóstico/problemas, tratamiento y pronóstico |
| Evolución de Urgencias | T2 | Revaloración, resultados, respuesta, cambios de estado, consulta/disposición y seguimiento |
| Ingreso hospitalario | T2 | Situación, signos, antecedentes relevantes, exploración, resultados, tratamiento y plan inicial |
| Evolución diaria hospitalaria | T2 | Evolución real del día, resultados, problemas, respuesta, complicaciones, objetivos y pendientes |
| Interconsulta | T2 | Pregunta clínica, prioridad, criterios diagnósticos, plan de estudios, sugerencias y respuesta con cierre |
| Referencia/traslado | T3 | Origen/destino, motivo, diagnóstico, tratamiento, estabilidad, receptor, transporte, entrega y continuidad |
| Nota preoperatoria | T3 | Fecha, diagnóstico, plan, intervención, riesgo, cuidados preoperatorios y pronóstico |
| Reporte postoperatorio | T3 | Planeada vs realizada, diagnósticos, técnica, hallazgos, conteos, eventos, sangrado/transfusión, equipo, estado y plan |
| Registro anestésico | T3 | Evaluación, plan/técnica, vigilancia/tiempos, dosis, eventos, recuperación y transferencia |
| Reporte diagnóstico | T2 | Solicitud, paciente/muestra/estudio, método, resultados, limitaciones, emisor y comunicación de críticos |
| Consentimiento informado | T3 | Acto específico, riesgos/beneficios/alternativas, comprensión, preguntas, representación, decisión y firmas aplicables |
| Egreso voluntario | T3 | Solicitante/representación, capacidad cuando proceda, riesgos, alternativas, respuesta, mitigación y continuidad |
| Evolución de Enfermería | T2 | Valoración, problemas, intervenciones, respuesta, eventos y entrega de turno |
| Administración de medicamento | T2 | Orden fuente, producto, dosis, vía, hora, administrador, resultado, omisión/rechazo y reacción |
| Resumen de egreso | T2 | Motivo, diagnósticos, evolución/tratamiento, condición, medicamentos, resultados pendientes, signos de alarma y seguimiento |
| Registro administrativo de acceso | T0 | Evento de acceso/admisión, identidad/estado, actor, servicio destino, transacción y excepción; no es nota médica |

Los perfiles exactos se mantienen vinculados a NOM-004, normas aplicables a servicios y aprobaciones institucionales. La nota diaria hospitalaria y los requisitos específicos de cirugía/consentimiento no deben convertirse en una plantilla libre ni sustituirse con un resumen de IA.

## 7. Controles médico-legales que MEDFLOW debe facilitar

El sistema no “defiende” por sí mismo al hospital ni garantiza que no exista responsabilidad. Facilita una reconstrucción fiel y reduce defectos documentales evitables:

1. **Cronología íntegra:** hora del hecho, de captura, de revisión y firma; entradas diferidas justificadas, nunca retrofechadas.
2. **Autoría y autoridad:** quién realizó, quién registró, quién revisó y quién firmó, con rol y privilegio efectivos.
3. **Hechos y fuentes:** separar relato del paciente, observación, medición, dispositivo, copia, importación, transcripción e inferencia.
4. **Razonamiento material:** conectar datos relevantes, problemas, incertidumbre, alternativas y decisión cuando influyen en el tratamiento o riesgo.
5. **Comunicación:** registrar conversación clínica, riesgos individualizados, alternativas, preguntas, comprensión, decisión y rechazo cuando aplique.
6. **Procedimientos:** conservar hallazgos transoperatorios/postoperatorios, técnica, conteos, complicaciones, piezas, implantes, dispositivos, muestras y cadena de custodia.
7. **Resultados:** vincular orden, muestra/estudio, resultado, interpretación, acuse de crítico y acción resultante.
8. **Rechazo/egreso voluntario:** documentación neutral de capacidad/representación cuando proceda, riesgos explicados, opciones, decisión y reducción de daño.
9. **Addenda:** cualquier corrección crea nueva versión vinculada; no reescribe una nota firmada ni borra huellas.
10. **Continuidad:** toda tarea, resultado pendiente, referencia, interconsulta o transferencia tiene responsable, plazo, aceptación y cierre.
11. **Copy-forward/IA:** texto reutilizado y generado se identifica, conserva fuente y requiere verificación; no puede inventar normalidad, firma o hecho no observado.

Las auditorías deben buscar falsos positivos de completitud, notas plantilla que no reflejan evaluación, textos duplicados, lenguaje juzgador, timestamps incompatibles, firmas de rol no autorizado, resultados sin seguimiento y handoffs sin aceptación.

## 8. Privacidad, conservación y archivo

- El expediente se mantiene bajo la autoridad de la institución que lo origina.
- SESA/SESEQ, IMSS e ISSSTE no se convierten en un único responsable por compartir plataforma.
- El tratamiento por MEDFLOW depende de su rol contractual real y de la finalidad/legal basis aprobada.
- La base legal del procesamiento de datos y el consentimiento clínico se documentan separadamente.
- Se minimizan datos en eventos, colas, logs y telemetría; los payloads clínicos se cifran y restringen.
- Acceso, consulta, exportación, impresión, break-glass, enmienda y firma quedan auditados.
- Cinco años desde último acto médico es el mínimo NOM-004, no una fecha universal de eliminación.
- En instituciones públicas deben atenderse series documentales, catálogo de disposición, archivos, plazos y valores; los legal holds bloquean destrucción.
- Ninguna eliminación automática se activa por antigüedad sin dictamen y autorización de archivo/jurídico/protección de datos.

## 9. Automatización permitida y prohibida

**Permitida con validación y políticas aprobadas:** captura multimodal, transcripción, extracción de candidatos, cotejo de fuentes, borradores, detección de discrepancias, creación de tareas, recordatorios y escalamiento administrativo.

**Requiere revisión humana antes de promoverse:** hallazgos clínicos, listas de problemas, notas, razonamiento, diagnósticos, interconsultas, resúmenes y resultados importados.

**No se automatiza autónomamente:** diagnóstico, triage, prescripción, sustitución de fármaco, inicio/modificación de tratamiento, consentimiento, firma, alta, transfusión, liberación de productos y decisiones profesionales.

La excepción de urgencias permite documentar por fases y completar después, con tiempo real del evento, tiempo de captura, motivo, elementos pendientes y responsable. La atención urgente no se detiene por un formulario incompleto.

## 10. Modelo de auditoría y calidad

Los indicadores deben medir dimensiones distintas, no producir un puntaje simplista:
- integridad contextual frente al tipo de documento;
- exactitud comparada con fuente;
- pertinencia y actualidad;
- autoría/autoridad;
- integridad temporal;
- fundamento de decisiones materiales;
- comunicación/consentimiento;
- continuidad y aceptación de handoffs;
- procedencia de fuentes;
- integridad, privacidad y retención.

Cada indicador requiere definición, población, denominador, ventana temporal, fuente de verdad, criterios de exclusión, dato faltante y revisión de caso. No usar longitud de nota, número de diagnósticos o tasa de completitud como ranking punitivo individual. Calidad y seguridad requieren revisión no punitiva y análisis de causas de sistema.

## 11. Puertas de aceptación

Las diez puertas del protocolo universal son bloqueantes antes de activar servicios:
1. código de servicio y sede/institución coincidentes;
2. separación de capas y tipos de registro;
3. mapeo NOM y perfil de documento;
4. integridad de tiempo, autor y autoridad;
5. procedencia y copy-forward seguros;
6. consentimiento, información y rechazo;
7. integridad append-only, addenda y legal hold;
8. privacidad y seguridad;
9. safety case y bypass de urgencias;
10. aprobación local y evidencia observacional.

El registro universal no se considera “observado” por tener un contrato válido. Cada actividad en las tres sedes debe confirmarse mediante observación, entrevista, documento o log, con dueño de proceso y revisor de seguridad.

## 12. Estado de implementación

Incorporado a la rama MEDFLOW:
- contrato de registro universal de actividad;
- contrato del estándar de profundidad clínica;
- estándar estructurado T0–T3 con 18 perfiles documentales;
- registro de evidencia con 13 fuentes: NOM, leyes, sentencia, CONAMED y literatura de investigación;
- protocolo universal con 8 capas, 9 clases de registro, 10 automatizaciones controladas y 10 gates.

Integración de software incorporada en la rama:
- cuatro contratos JSON Schema para el registro universal, protocolo, estándar de profundidad y evidencia;
- cuatro validadores transversales en `src/service-operations/validator.js`;
- prueba sintética de registro de actividad clínica de Urgencias, sin datos reales;
- 155 paquetes de descubrimiento ahora referencian el protocolo universal, el contrato de actividad, el estándar clínico y la evidencia controlada;
- pruebas positivas y adversariales para procedencia, identidad de institución/sede, tiempos, firma, addenda, handoffs, AI review, evidencia normativa y políticas de retención.

Pendiente de validación institucional y despliegue:
- CI de la nueva entrega aún en ejecución al momento de esta versión; no se declara aprobado hasta que todos los jobs concluyan;
- revisión por SESEQ, IMSS e ISSSTE de formatos, autoridad, firma, retención, especialidades y flujos locales;
- aprobación clínica, jurídica, privacidad, archivo y seguridad por cada institución;
- observación de campo y validación de actividades reales antes de activar cualquier servicio.

**Este estándar sirve para diseñar registros y auditorías; no es dictamen jurídico, póliza de seguro ni garantía contra reclamaciones.**
