# MEDFLOW — Arquitectura de coordinación interinstitucional y Servicio Universal de Salud (SUS) en Querétaro

- **ID:** MEDFLOW-QRO-SUS-ARCH-001
- **Versión:** 1.0.0-draft
- **Corte normativo:** 19-12-2026
- **Estado:** marco general vigente; instrumentos operativos complementarios pendientes de revisión
- **Registro canónico:** `config/service-operations/queretaro-cross-institutional-sus-framework.v1.json`
- **Contrato:** `contracts/service-operations/v1/queretaro-cross-institutional-sus-framework.schema.json`
- **Validador:** `validateQueretaroSusFramework()`
- **Plan de campo:** `config/service-operations/queretaro-institutional-fieldwork-plan.v1.json`

## 1. Decisión de arquitectura

MEDFLOW debe tratar el SUS como un **marco de coordinación interinstitucional y acceso**, no como una fusión de los sistemas hospitalarios.

En Querétaro, las tres autoridades permanecen separadas:

- SESA/SESEQ: red estatal.
- IMSS: institución federal de seguridad social.
- ISSSTE: institución federal de seguridad social para personas trabajadoras del Estado.

Los lineamientos generales del SUS se publicaron el 11 de diciembre de 2026 y entraron en vigor el 12 de diciembre de 2026. Su primera etapa está prevista para el 1 de enero de 2027. Los artículos 1–3 regulan la red integrada y preservan personalidad jurídica, atribuciones, personal, infraestructura, patrimonio, presupuesto y órganos de gobierno de cada institución.

### Participación de las tres instituciones

| Institución | Base de participación | Estado del registro MEDFLOW |
|---|---|---|
| IMSS | Ámbito obligatorio de los lineamientos generales | En alcance obligatorio; preparación local de HGR 1 pendiente |
| ISSSTE | Ámbito obligatorio de los lineamientos generales | En alcance obligatorio; preparación local del Hospital General pendiente |
| SESA/SESEQ | Incorporación estatal voluntaria cuando corresponda; requiere convenio formal | No se ha verificado convenio de incorporación SUS |

La participación obligatoria en el marco general no significa que todos los servicios, sedes, etapas o interfaces estén ya operativos. El alcance de servicios universalizados se determina por el Decreto, el catálogo y los instrumentos específicos de cada etapa.

**SESA/SESEQ no se configura como integrante del SUS hasta verificar el convenio de incorporación, sus firmantes, alcance y fecha efectiva.** La existencia del financiamiento U013 o de un acuerdo anterior de intercambio no es evidencia suficiente.

## 2. Separación de convenios: SUS y QRO-01-2021-ES

La Secretaría de Salud mantiene una página oficial de convenios de intercambio específicos que lista `QRO-01-2021-ES`. El Registro Nacional de Convenios con corte al 31 de marzo de 2022 presenta la fila de Querétaro con marcas de participación para Secretaría de Salud, IMSS e ISSSTE, firma/inicio el 1 de octubre de 2021 y vigencia indicada como indefinida en ese corte.

MEDFLOW registra ese convenio como antecedente separado:

- código: `QRO-01-2021-ES`;
- tipo: intercambio específico pre-SUS;
- fuentes: página oficial de convenios publicada en marzo de 2025 y registro archivístico al 31 de marzo de 2022;
- estado: listado oficialmente, términos completos y vigencia actual pendientes de revisión;
- no equivale a incorporación formal de SESA/SESEQ al SUS.

Antes de reutilizarlo en un flujo productivo deben recuperarse el convenio firmado, anexos, unidades participantes, catálogo de prestaciones, criterios de acceso, obligaciones económicas, mecanismos de resolución de controversias, modificaciones y vigencia actual. Los renglones del registro no identifican por sí solos qué tres hospitales de este piloto están cubiertos.

## 3. Las cuatro vías de acceso que deben modelarse

El artículo 9 de los lineamientos generales define cuatro vías. No se deben sustituir por un único flujo de admisión.

### 3.1 Vía inmediata por riesgo

Comprende urgencias generales, urgencia obstétrica, Código Infarto y Código Cerebro. Permite acceso sin cita a una unidad de la red integrada que tenga la capacidad correspondiente.

Requisitos de modelado:
- marca de llegada y vía de acceso;
- valoración de triage y prioridad clínica profesional;
- captura administrativa no bloqueante;
- registro de capacidad resolutiva y decisiones de estabilización;
- referencia/traslado seguro cuando la unidad no puede resolver;
- aceptación y continuidad por la unidad receptora.

La comprobación de disponibilidad previa a la referencia programada no debe utilizarse como condición para el acceso inmediato por riesgo. Si una sede no tiene capacidad, debe valorar, estabilizar cuando corresponda y gestionar la continuidad.

### 3.2 Vía espontánea

Se limita a Consultorios de Primer Contacto SUS y vacunación, además de las vías inmediatas por riesgo, y solo en las unidades que ofrezcan el servicio. No debe interpretarse como acceso espontáneo a toda especialidad o procedimiento hospitalario.

### 3.3 Vía programada o por referencia

Comprende servicios universalizados que requieren cita o referencia. En segundo y tercer nivel se requiere referencia.

Antes del envío programado, la institución responsable debe verificar capacidad y disponibilidad efectiva de la unidad receptora y reservar la cita/espacio cuando aplique. La coordinación corresponde a las instituciones; no se traslada al paciente.

### 3.4 Permanencia para continuidad de tratamiento

Aplica a cáncer, VIH, trasplante, hemofilia e insuficiencia renal crónica cuando cambia la institución responsable por pérdida o adquisición de derechohabiencia. El tratamiento puede continuar en la institución inicial por un mínimo de un año, prorrogable por acuerdo, o transferirse cuando el traslado sea clínicamente seguro y no interrumpa la continuidad.

MEDFLOW debe distinguir la vía de continuidad de una referencia programada ordinaria, conservar el contexto clínico/temporal y documentar la institución responsable y la prestadora.

## 4. Reglas para urgencias, cero rechazo y continuidad

El principio de cero rechazo prohíbe que una unidad del SUS niegue valoración, atención o canalización por motivos institucionales o administrativos, dentro de las vías/servicios y reglas de acceso aplicables.

No significa que todas las sedes deban realizar todos los procedimientos ni que la capacidad clínica deje de importar. Cuando la necesidad excede la capacidad resolutiva, la unidad valora, estabiliza según corresponda, canaliza de forma segura y documenta el seguimiento.

MEDFLOW no debe:
- negar el inicio de una valoración urgente por falta de credencial o identificación completa;
- convertir la falta de derechohabiencia, convenio o trámite en un rechazo institucional;
- asignar triage, diagnóstico, prioridad clínica, estabilización o alta de manera autónoma;
- enviar al paciente a coordinar la búsqueda de receptor;
- cerrar una transferencia solo porque se generó una referencia sin aceptación/continuidad.

## 5. Referencia, contrarreferencia y navegación

El artículo 16 exige trazabilidad de extremo a extremo y un enlace institucional que reciba, gestione y escale solicitudes de referencia. También exige la contrarreferencia cuando sea clínicamente apropiada.

El contrato de referencia de MEDFLOW incorpora al menos:
- identificador de referencia;
- identidad referenciada bajo el modelo autorizado;
- institución y sede de origen;
- institución y sede destino;
- servicio/procedimiento del catálogo correspondiente;
- indicación/urgencia y ventana temporal;
- disponibilidad verificada y reservación;
- estado de aceptación y responsable receptor;
- resumen clínico y documentos autorizados;
- plan de traslado/transporte;
- contrarreferencia, continuidad y cierre;
- referencia de atención cruzada y compensación cuando proceda.

La negativa de la persona a la contrarreferencia debe explicarse y documentarse; por sí sola no equivale a alta forzosa, suspensión de atención o transferencia automática de responsabilidades.

Debe existir un registro de interrupciones de trayectoria: causa, último propietario, acción pendiente, retraso relevante, escalamiento, resolución y efecto en la continuidad. Se diferencian interrupciones causadas por instituciones/sistemas de decisiones de la persona usuaria.

## 6. Arquitectura digital: intercambio sin base clínica centralizada

Los artículos 27–30 obligan a habilitar progresivamente el intercambio clínico/administrativo con herramientas y protocolos estandarizados que defina la Secretaría.

### 6.1 Source of truth por institución

Cada hospital conserva la responsabilidad sobre integridad, actualización, calidad y disponibilidad de sus registros. El expediente interoperable no sustituye los sistemas institucionales de origen ni establece una base clínica centralizada.

MEDFLOW adopta estos límites:
1. Los registros originales siguen bajo custodia y control de la institución emisora.
2. El receptor consulta información autorizada mediante el mecanismo cifrado y de solo lectura previsto por los lineamientos.
3. El receptor no puede modificar el registro fuente.
4. Cada dato conserva institución, unidad, sistema de origen, identificador, tiempo/contexto, versión y trazabilidad.
5. La corrección se realiza por el flujo autorizado en el sistema de origen; la información derivada conserva referencia al original.
6. Los datos de disponibilidad, citas y capacidad se separan de las afirmaciones de capacidad instalada o de la cartera publicada.

### 6.2 Niveles de interoperabilidad

El marco exige evolución progresiva en cuatro niveles:

| Nivel | Descubrimiento requerido |
|---|---|
| Técnico | Transporte, autenticación, cifrado, disponibilidad, certificados y recuperación |
| Sintáctico | Esquemas, formatos, serialización y validación |
| Semántico | Catálogos, códigos, terminologías, unidades y significado de campos |
| Organizacional | Roles, autoridad, responsabilidad, atención cruzada, aceptación, escalamiento y compensación |

**No se infieren APIs, HL7, FHIR, DICOM, endpoints, certificados o suites criptográficas** hasta obtener los estándares oficiales SUS. MEDFLOW implementa por ahora un límite de adaptador reemplazable y un registro de requisitos, no un conector de producción.

### 6.3 Componentes que el SUS nombra

El marco reconoce cinco componentes que deben tener su propia interfaz/contrato cuando los instrumentos técnicos estén disponibles:

1. Capa de Interoperabilidad del SUS.
2. Capa de Servicios del SUS para consulta de elegibilidad/derechohabiencia, sin crear un padrón centralizado adicional.
3. Referencia estandarizada de procedimientos en salud.
4. Registro individual de prestación de servicios universalizados.
5. Sistema interoperable de soporte a la Cámara de compensación financiera.

La responsabilidad de proponer reglas, validar arquitectura y operar los componentes corresponde a las instancias oficiales descritas en los lineamientos. MEDFLOW no se atribuye esa autoridad.

## 7. Registro de atención cruzada y compensación financiera

Cada atención cruzada debe producir evidencia identificable desde el servicio prestado hasta su validación y eventual compensación. El modelo interno separa:

- evento de atención cruzada;
- institución responsable de la persona;
- institución prestadora;
- servicio y unidad del catálogo;
- evidencia clínica/administrativa necesaria;
- validación de procedencia;
- tarifa oficial y versión;
- objeción/controversia;
- saldo y reconciliación;
- referencia del pago ejecutado por la institución.

La Cámara de compensación no presta servicios, no tiene personalidad/patrimonio propios ni administra los pagos. El pago corresponde a las instituciones participantes. MEDFLOW puede reconciliar registros y exponer borradores de conciliación, pero no fijar tarifas, reconocer obligaciones de manera autónoma ni ejecutar transferencias.

## 8. Instrumentos complementarios que bloquean el conector productivo

Los lineamientos fijan el 31 de diciembre de 2026 como fecha límite para emitir instrumentos complementarios, entre ellos:
- Tabulador de Tarifas;
- Modelo de Regulación del Acceso y la Navegación;
- protocolo de interrupciones y registro asistido;
- estándares mínimos de calidad y seguridad;
- Modelo de Consultorios de Primer Contacto;
- marco de gobernanza de datos y ciberseguridad;
- indicadores de desempeño;
- lineamientos específicos de operación de servicios universalizados.

Al corte de este registro (19-12-2026) la fecha límite aún no ha llegado. El repositorio los registra como pendientes de emisión/revisión, no como documentos inexistentes. Al alcanzarse la fecha, su estado debe actualizarse con búsqueda oficial, versión, publicación y lectura completa.

## 9. Implicaciones específicas para Querétaro

### SESA/SESEQ
- Es necesario verificar convenio estatal de incorporación SUS y fecha efectiva.
- El convenio U013 de recursos con IMSS-Bienestar no equivale a incorporación SUS.
- El convenio de intercambio QRO-01-2021-ES es antecedente pre-SUS, con alcance actual pendiente.
- CRUM, CETS y Unidad Estatal de Hemodiálisis conservan sus propios límites de sitio/propietario; no se convierten automáticamente en servicios internos del HGQ por pertenecer a la red estatal.

### IMSS
- El HGR No. 1 cae dentro de la institución obligatoria, pero la cartera universalizada, etapas, capacidad por servicio y liaisons locales deben confirmarse.
- Los procedimientos IMSS de segundo nivel ya registrados sirven como fuentes de trabajo prescrito; no prueban por sí solos la implementación local del HGR 1.
- Los registros de capacidad y disponibilidad deben corresponder a la unidad y turno, no a un agregado estatal del IMSS.

### ISSSTE
- El Hospital General Querétaro cae dentro de la institución obligatoria.
- La regionalización operativa ISSSTE, el Reglamento de surtimiento/abasto 49.1379.2022 y los comunicados de triage/higiene se mantienen como documentos separados con ámbito y fecha propios.
- El comunicado nacional de Triage Manchester informa 23 salas y avance hacia segundo nivel; no demuestra que el Hospital General Querétaro ya lo utilice.

## 10. Modelo de módulos MEDFLOW

| Módulo conceptual | Responsabilidad |
|---|---|
| SUS Participation Registry | Instituciones, acuerdos, fecha efectiva, catálogo y etapa |
| SUS Access & Navigation | Cuatro vías, elegibilidad, orientación y navegación |
| Referral/Counter-referral Orchestrator | Solicitud, disponibilidad, aceptación, continuidad e interrupciones |
| Capacity & Availability Adapter | Capacidad instalada, dotada, efectiva, turnos y reservas |
| Cross-attention Event Ledger | Registro de prestación interinstitucional y evidencia |
| SUS Interoperability Gateway | Adaptador sustituible para estándares oficiales, cifrado y consulta autorizada |
| Cross-attention Reconciliation | Preparación y conciliación no autoritativa de atenciones/tarifas |
| SUS Performance & Quality | Indicadores, líneas base, fuente, calidad y desagregación |

Todos los módulos permanecen deshabilitados para uso productivo hasta cumplir sus gates. Las instituciones no comparten un tenant ni un rol administrativo global que permita sobrescribir autoridad, expedientes o reglas de origen.

## 11. Gates de aceptación SUS

Los ocho gates en el registro machine-readable son obligatorios:
1. Participación institucional y convenio estatal cuando corresponda.
2. Catálogo SUS y etapa efectiva.
3. Instrumentos complementarios revisados.
4. Referencia, disponibilidad, aceptación y contrarreferencia.
5. Conformidad técnica de interoperabilidad.
6. Gobierno de datos y autoridad de origen.
7. Atención cruzada, tarifas y compensación.
8. Capacitación, baseline, piloto y rollback restringido.

Una sola condición no cumplida mantiene bloqueado el conector productivo. El uso de datos sintéticos y pruebas de contrato puede continuar sin afirmar conformance oficial.

## 12. Estado real de MEDFLOW

Implementado en la rama de investigación:
- registro canónico del marco SUS con los tres estados institucionales;
- registro de evidencias oficiales y del convenio QRO-01-2021-ES;
- registros documentales adicionales ISSSTE (medicación, higiene de manos y Triage Manchester);
- contrato JSON Schema y validador con límites explícitos de participación, interoperabilidad y convenios;
- extensión del plan de campo a 11 workstreams, 33 perfiles de entrevista, 22 paquetes de documentos, 16 entregables y 9 gates.

Pendiente:
- instrumentos complementarios posteriores al 19-12-2026;
- texto íntegro y alcance actual de QRO-01-2021-ES;
- convenio estatal formal de incorporación SUS de SESA/SESEQ, si existe;
- unidad/servicio/capacidad SUS y liaisons del HGR 1 y del Hospital General ISSSTE;
- especificaciones técnicas oficiales, endpoints, esquemas, certificados y pruebas;
- autorización institucional y observación local.

**No existe un conector productivo SUS en MEDFLOW, ni se afirma que las tres sedes estén conectadas o que SESA sea miembro del SUS.**
